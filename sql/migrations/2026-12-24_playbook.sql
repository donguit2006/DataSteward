-- Cho database da tao truoc khi co doi chung "playbook" va cot token doc tu cache.
-- Ket qua cu giu nguyen, so token cache cua chung la 0. Chay lai nhieu lan van an toan.
BEGIN;

ALTER TABLE eval.run DROP CONSTRAINT run_method_check;
ALTER TABLE eval.run ADD CONSTRAINT run_method_check
    CHECK (method IN ('agent','rules','llm_single','playbook'));

ALTER TABLE eval.result ADD COLUMN IF NOT EXISTS cache_read_tokens integer NOT NULL DEFAULT 0;
ALTER TABLE ops.investigation
    ADD COLUMN IF NOT EXISTS cache_read_tokens integer NOT NULL DEFAULT 0;

COMMIT;
