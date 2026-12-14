-- Cho database da tao truoc khi co ket luan "not_an_error" va bo kich ban kho.
-- Database moi khong can: sql/001_init.sql da co san. Chay lai nhieu lan van an toan.
BEGIN;

ALTER TABLE ops.investigation DROP CONSTRAINT investigation_root_cause_type_check;
ALTER TABLE ops.investigation ADD CONSTRAINT investigation_root_cause_type_check
    CHECK (root_cause_type IN
        ('duplicate_load','missing_data','schema_change','unit_error','orphan_key',
         'not_an_error','inconclusive'));

ALTER TABLE eval.scenario ALTER COLUMN root_cause_table DROP NOT NULL;
ALTER TABLE eval.scenario ADD COLUMN IF NOT EXISTS suite text NOT NULL DEFAULT 'main';
-- Bo "challenge" cu da duoc thay bang bo "hard". Giu lai ket qua nhung bao cao khong tinh nua.
UPDATE eval.scenario SET suite = 'challenge' WHERE params->>'suite' = 'challenge';

COMMIT;
