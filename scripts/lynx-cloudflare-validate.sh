#!/usr/bin/env bash
# Consolidated LYNX CI for Cloudflare Workers Builds. Check only, never deploy.
# GitHub Actions remains a fallback. Its shared-shell checks stay canonical.
set -euo pipefail
cd "$(dirname "$0")/.."
export CI=true
export GITHUB_HEAD_REF="${WORKERS_CI_BRANCH:-${GITHUB_HEAD_REF:-}}"
if [[ "${WORKERS_CI:-}" == 1 ]]; then
  : "${WORKERS_CI_COMMIT_SHA:?Missing Cloudflare commit SHA}"
  : "${WORKERS_CI_BRANCH:?Missing Cloudflare branch}"
  test "$(git rev-parse HEAD)" = "$WORKERS_CI_COMMIT_SHA"
fi
printf 'LYNX validation | commit=%s | branch=%s\n' "$(git rev-parse HEAD)" "$GITHUB_HEAD_REF"
node --version
npm --version
python3 --version

# Run explicitly named existing workflow shell blocks, not arbitrary new YAML steps.
# Fail closed if the block disappears or its format changes.
shared_step() {
  local name="$1" tmp
  tmp="$(mktemp)"
  if ! awk -v wanted="$name" '
    $0 == "      - name: " wanted {found++; step=1; next}
    step && $0 == "        run: |" {block=1; next}
    block && /^          / {print substr($0,11); next}
    block && /^[[:space:]]*$/ {print ""; next}
    block {block=0; step=0}
    step && /^      - / {step=0}
    END {if(found!=1) exit 1}
  ' .github/workflows/lynx-shared-shell-validate.yml > "$tmp" || [[ ! -s "$tmp" ]]; then
    rm -f "$tmp"
    echo "Missing canonical CI step: $name" >&2
    return 1
  fi
  printf '\n[gate] %s\n' "$name"
  if bash "$tmp"; then rm -f "$tmp"; else rm -f "$tmp"; return 1; fi
}

if [[ -n "$GITHUB_HEAD_REF" && "$GITHUB_HEAD_REF" != main ]]; then
  # Workers Builds checks out a shallow detached commit. The canonical GitHub
  # scope check requires the true common ancestor, not just the main tip.
  git check-ref-format "refs/heads/$GITHUB_HEAD_REF"
  main_ref='+refs/heads/main:refs/remotes/origin/main'
  feature_ref="+refs/heads/$GITHUB_HEAD_REF:refs/remotes/origin/$GITHUB_HEAD_REF"
  if [[ "$(git rev-parse --is-shallow-repository)" == true ]]; then
    git fetch --no-tags --unshallow origin "$main_ref" "$feature_ref"
  else
    git fetch --no-tags origin "$main_ref" "$feature_ref"
  fi
  git merge-base refs/remotes/origin/main HEAD >/dev/null
  if [[ -n "${WORKERS_CI_COMMIT_SHA:-}" ]]; then
    test "$(git rev-parse HEAD)" = "$WORKERS_CI_COMMIT_SHA"
  fi
  shared_step 'Enforce unified integration file allowlist'
fi
npm ci
shared_step 'Verify routes and OG navigation integration'
shared_step 'Verify original placeholder is retired and COEOps mounts Operations Hub'

# Preserve the three existing workflows' tests. npm run build already includes
# release-contract, OG, PM, admin and Operations suites; run these only once.
python3 -m unittest discover -s operations/tests -p '*_test.py' -v
node --experimental-strip-types --test src/features/sagi/*.test.mjs src/integrations/sagi/*.test.mjs src/features/sdr-insights/*.test.mjs src/integrations/chuck-insights/*.test.mjs src/integrations/admin-control/*.test.mjs src/components/sdr-workspace-navigation.test.mjs
node --experimental-strip-types --test src/features/operations/pm-drawer-overlay.test.mjs
npm run test:championship
npm run test:championship:performance
npm run test:championship:clients
npm run test:championship:ops
npm run test:championship:race
node --experimental-strip-types --test src/integrations/cqi/*.test.mjs
node --experimental-strip-types --test src/integrations/market-intelligence/*.test.mjs
node --experimental-strip-types --test src/features/karan/market-analytics/lib/*.test.mjs
node --experimental-strip-types --test src/features/karan/domain-engine/*.test.mjs
npm run build
npm run verify:release-assets
shared_step 'Prove private Worker credential names never entered the public Vite bundle'

# Same pinned Playwright version and all browser tests as the Operations workflow.
# Missing OS dependencies are a hard failure, not grounds to skip browser checks.
# Cloudflare's build user has no sudo/root. Install the locked browser
# in a separate tool directory; do not mutate the app's locked dependencies.
tooling="$(mktemp -d)"
npm install --prefix "$tooling" --no-save --package-lock=false --ignore-scripts playwright@1.55.0
test ! -e node_modules/playwright
ln -s "$tooling/node_modules/playwright" node_modules/playwright
# Ubuntu 24.04 Workers Builds lacks these Chromium runtime libraries.
# Use authenticated distro packages, extracted in a user-owned directory.
# This avoids sudo, global installation and any change to production resources.
if [[ "${WORKERS_CI:-}" == 1 ]]; then
  packages=(libatk1.0-0t64 libatk-bridge2.0-0t64 libatspi2.0-0t64 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libxkbcommon0 libasound2t64 libxi6 libxtst6)
  mkdir -p "$tooling/debs" "$tooling/host-libs" "$tooling/apt/lists/partial" "$tooling/apt/cache/archives/partial"
  (
    cd "$tooling/debs"
    if ! apt-get download "${packages[@]}"; then
      apt_options=(-o "Dir::State::lists=$tooling/apt/lists" -o "Dir::Cache=$tooling/apt/cache" -o Debug::NoLocking=true -o "APT::Sandbox::User=$(id -un)")
      apt-get "${apt_options[@]}" update
      apt-get "${apt_options[@]}" download "${packages[@]}"
    fi
    for deb in ./*.deb; do dpkg-deb -x "$deb" "$tooling/host-libs"; done
  )
  multiarch="$(dpkg-architecture -qDEB_HOST_MULTIARCH 2>/dev/null || printf '%s-linux-gnu' "$(uname -m)")"
  export LD_LIBRARY_PATH="$tooling/host-libs/usr/lib/$multiarch:$tooling/host-libs/lib/$multiarch:$tooling/host-libs/usr/lib:$tooling/host-libs/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
fi
node "$tooling/node_modules/playwright/cli.js" install chromium
# Verify the browser actually launches; missing host libraries fail the gate.
node --input-type=module -e 'import { chromium } from "playwright"; const browser=await chromium.launch({headless:true}); await browser.close(); console.log("Pinned Chromium launch verified")'
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort > /tmp/operations-preview.log 2>&1 &
preview_pid=$!
trap 'kill "$preview_pid" 2>/dev/null || true; rm -f node_modules/playwright; rm -rf "$tooling"' EXIT
ready=0
for attempt in $(seq 1 50); do
  if curl --fail --silent http://127.0.0.1:4173/ >/dev/null; then ready=1; break; fi
  sleep 1
done
[[ "$ready" == 1 ]]
node operations/tests/browser-smoke.mjs
node operations/tests/prototype-roles-browser.mjs
node operations/tests/atl-followup-drawer-browser.mjs
node operations/tests/coe-v2-acceptance-browser.mjs
node --experimental-strip-types tests/market-signals-browser.mjs
npm run verify:release-assets
npx --yes wrangler@latest deploy --config wrangler.jsonc --dry-run
npx --yes wrangler@latest deploy --config operations/wrangler.jsonc --dry-run
printf '\nLYNX_CLOUDFLARE_VALIDATION_PASSED commit=%s branch=%s\n' "$(git rev-parse HEAD)" "$GITHUB_HEAD_REF"
