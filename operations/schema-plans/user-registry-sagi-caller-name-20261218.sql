-- Additive schema only; approved by Karan 18 Dec 2026, 7:24 PM IST.
-- One nullable column: the employee's SAGI caller name, as SuperAGI sends it
-- in sagi_call_logs.sdr_name. Used only for exact normalized matching (case,
-- spacing and punctuation); never fuzzy. Older calls carry no SAGI user ID,
-- so the name is the key that covers all history. No new tables.
-- Rollback: user-registry-sagi-caller-name-20261218-rollback.sql, after the
-- LYNX code that reads this column is rolled back.
ALTER TABLE user_registry ADD COLUMN sagi_caller_name TEXT
 CHECK(sagi_caller_name IS NULL OR (length(sagi_caller_name) BETWEEN 1 AND 120 AND sagi_caller_name=trim(sagi_caller_name)));
UPDATE user_registry SET sagi_caller_name='MUKSIDUL ISLAM' WHERE user_id=1043 AND sagi_caller_name IS NULL;
UPDATE user_registry SET sagi_caller_name='Jeet Kumar' WHERE user_id=1031 AND sagi_caller_name IS NULL;
UPDATE user_registry SET sagi_caller_name='Prarthana S' WHERE user_id=1182 AND sagi_caller_name IS NULL;
UPDATE user_registry SET sagi_caller_name='Tanishqa C' WHERE user_id=1006 AND sagi_caller_name IS NULL;
UPDATE user_registry SET sagi_caller_name='Somnath Patil' WHERE user_id=1028 AND sagi_caller_name IS NULL;
