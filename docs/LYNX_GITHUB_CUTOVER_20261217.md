# LYNX source-of-truth cutover: `KaranBarua01/lynx`

**Scope:** Existing Cloudflare Workers `lynx` and `lynx-operations-api`. This is a **Git source and release-governance cutover**, not a database, Worker-name, account, or domain migration.

## Verified baseline (2026-12-17)

| Component | Baseline |
| --- | --- |
| New GitHub source | `KaranBarua01/lynx` (public), main `eb6a38093f2288fa6bbf4367ce80d1de7d4643ae` |
| Old GitHub source | `khalidhumayun99-droid/lynx`, main `53f774842c7db59aeef2127e607018e3854dde5f` |
| Fork main vs upstream main | 13 commits ahead, none behind; SDR TL five-workspace work merged in fork PR #1 |
| Fork main branch protection | Not enabled at audit |
| LYNX Workers Builds source | `khalidhumayun99-droid/lynx@main`, auto-build enabled |
| Operations Workers Builds source | `khalidhumayun99-droid/lynx@main`, auto-build enabled |
| Live `lynx` rollback | `3f1ba00a-0a86-4769-aee4-4b57124e8005` |
| Live `lynx-operations-api` rollback | `59e8d846-148a-45ca-b53a-348c69a6f2e8` |

**Important:** Above version IDs were observed before cutover. Re-read the live versions immediately before any promotion; never assume that they remain current.

## Phase 1: owner-side protection and independent validation

- [ ] Enable GitHub branch protection/ruleset on `main`: require PRs, passing checks, disallow force pushes and deletion, limit administrator bypass.
- [ ] Run `.github/workflows/lynx-cutover-readiness.yml` (read-only) and record **successful exact main SHA** and its GitHub Actions URL.
- [ ] Confirm every required Cloudflare secret/token is present and usable in the **new** authorized build connection. Do not print or commit secret values.
- [ ] Verify the Cloudflare GitHub integration grants read access to the fork.
- [ ] Freeze changes to both old and new production release branches during reconnection.
- [ ] Record current deployed Worker versions, Git settings, environment-variable **names**, service bindings, D1 binding IDs and R2 bucket. Do not clone or alter production data.

**Stop condition:** Do not cut over unless full CI/browser/dry-run passes on the fork's exact `main` SHA and a designated operator has verified source, access, rollback and secret scope.

## Phase 2: change the Git source only

1. Switch the **`lynx-operations-api`** Workers Builds repository connection from the old GitHub owner to `KaranBarua01/lynx`, branch `main`. **Preserve** its separate tests and its `npx wrangler versions upload --config operations/wrangler.jsonc` command.
2. Verify new builds originate from `KaranBarua01/lynx@main`, preserve the correct Cloudflare account and the original live production version.
3. Switch the **`lynx`** Workers Builds repository connection to `KaranBarua01/lynx@main`. Preserve `bash scripts/lynx-cloudflare-validate.sh` and its `npx wrangler versions upload --config wrangler.jsonc` **version-only** command.
4. Verify both Workers Builds Git connections and review exact SHA, logs, successful validation, binding identities and output version IDs. Do not promote any version during reconnection.

**Do not confuse a successful version upload with a production deployment.** Production promotion is a separate authorized step.

## Phase 3: promote carefully and test

- [ ] Promote the approved Operations API version (if its code must change) and smoke-test its authorized private interfaces.
- [ ] Promote the approved LYNX version and smoke-test original OG theme, Slack OTP, role authorization, QBO/PM/meeting workflows, reschedules, campaigns, SDR TL views, allocation and CHUCK service bindings.
- [ ] Verify the live version IDs and exact release source again.
- [ ] If broken, roll back the affected Worker to its *last known good* version through Cloudflare. Code rollback does **not** roll back D1 data.
- [ ] Record a release acceptance sign-off and alert operators of new authoritative repository.

## Phase 4: retire old release permissions

- [ ] Disable old GitHub Actions/deploy triggers and credentials that could overwrite LYNX, including local/automation publishers.
- [ ] Confirm no Cloudflare build configuration references `khalidhumayun99-droid/lynx`.
- [ ] Keep old source as read-only historical reference until external dependencies are verified.
- [ ] Remove obsolete upstream dependency from Cursor/automation *only after* all release workflows are in the new repository.

## Separate, later dependency

`chuck-domain-engine` still builds from Humayun's **private** `Domain-engine` repository. Obtain explicit private-source authorization, create a private destination and conduct a separate controlled migration. Never copy that code into public `KaranBarua01/lynx`.

## Forbidden during this cutover

- No direct `wrangler deploy` or automatic production promotion.
- No D1 migration or R2 data move.
- No new public endpoint or broader role permissions.
- No reassignment of production service bindings.
- No deletion of the source repository before all authorizations and dependencies are accounted for.
