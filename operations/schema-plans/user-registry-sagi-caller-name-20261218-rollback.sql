-- Rollback for user-registry-sagi-caller-name-20261218.sql.
-- First promote a LYNX version that does not read user_registry.sagi_caller_name
-- (e68540a2-0fe5-4d84-b01d-6eac197532e8 or older); otherwise call insights return 503.
-- Removes only this column; no other employee data changes.
ALTER TABLE user_registry DROP COLUMN sagi_caller_name;
