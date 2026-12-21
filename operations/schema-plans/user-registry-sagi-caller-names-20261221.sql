-- Data only; approved by Karan 21 Dec 2026, 5:06 PM IST (matches confirmed).
-- Links eight employees to their exact SuperAGI caller names (sagi_call_logs.sdr_name,
-- byte-for-byte, including the double space in 'Harshvardhan  Jadhav'). Matching stays
-- exact after normalization (case, spacing, punctuation); never fuzzy.
-- Each update fills only an empty value, so re-running changes nothing.
-- Rollback: user-registry-sagi-caller-names-20261221-rollback.sql
UPDATE user_registry SET sagi_caller_name='Sharol Princy' WHERE user_id=1013 AND sagi_caller_name IS NULL;
UPDATE user_registry SET sagi_caller_name='Pratyusha' WHERE user_id=1010 AND sagi_caller_name IS NULL;
UPDATE user_registry SET sagi_caller_name='PUSHKRAJ PUJARI' WHERE user_id=1045 AND sagi_caller_name IS NULL;
UPDATE user_registry SET sagi_caller_name='Saranya Ch' WHERE user_id=1042 AND sagi_caller_name IS NULL;
UPDATE user_registry SET sagi_caller_name='Faizan Shaikh' WHERE user_id=1023 AND sagi_caller_name IS NULL;
UPDATE user_registry SET sagi_caller_name='Harshvardhan  Jadhav' WHERE user_id=1022 AND sagi_caller_name IS NULL;
UPDATE user_registry SET sagi_caller_name='Harsha Reddy' WHERE user_id=1118 AND sagi_caller_name IS NULL;
UPDATE user_registry SET sagi_caller_name='Archana Accamma' WHERE user_id=1036 AND sagi_caller_name IS NULL;
