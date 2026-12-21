-- Rollback for user-registry-sagi-caller-names-20261221.sql.
-- Clears only the eight names that plan set; the column and every other employee stay unchanged.
UPDATE user_registry SET sagi_caller_name=NULL WHERE user_id=1013 AND sagi_caller_name='Sharol Princy';
UPDATE user_registry SET sagi_caller_name=NULL WHERE user_id=1010 AND sagi_caller_name='Pratyusha';
UPDATE user_registry SET sagi_caller_name=NULL WHERE user_id=1045 AND sagi_caller_name='PUSHKRAJ PUJARI';
UPDATE user_registry SET sagi_caller_name=NULL WHERE user_id=1042 AND sagi_caller_name='Saranya Ch';
UPDATE user_registry SET sagi_caller_name=NULL WHERE user_id=1023 AND sagi_caller_name='Faizan Shaikh';
UPDATE user_registry SET sagi_caller_name=NULL WHERE user_id=1022 AND sagi_caller_name='Harshvardhan  Jadhav';
UPDATE user_registry SET sagi_caller_name=NULL WHERE user_id=1118 AND sagi_caller_name='Harsha Reddy';
UPDATE user_registry SET sagi_caller_name=NULL WHERE user_id=1036 AND sagi_caller_name='Archana Accamma';
