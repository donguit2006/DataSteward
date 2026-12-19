-- Cho database da tao truoc khi danh gia ho tro chay lap moi kich ban nhieu lan.
-- Ket qua cu thanh lan chay thu 1. Chay lai nhieu lan van an toan.
BEGIN;

ALTER TABLE eval.result ADD COLUMN IF NOT EXISTS attempt integer NOT NULL DEFAULT 1;
ALTER TABLE eval.result DROP CONSTRAINT result_pkey;
ALTER TABLE eval.result ADD CONSTRAINT result_pkey PRIMARY KEY (run_id, scenario_id, attempt);

COMMIT;
