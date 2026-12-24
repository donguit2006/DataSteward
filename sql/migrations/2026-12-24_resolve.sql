-- Cho database da tao truoc khi co nap thay the va trang thai "resolved".
-- Khong sua hay xoa dong nao dang co. Chay lai nhieu lan van an toan.
BEGIN;

ALTER TABLE ops.load_history DROP CONSTRAINT load_history_status_check;
ALTER TABLE ops.load_history ADD CONSTRAINT load_history_status_check
    CHECK (status IN ('success','skipped','failed','replaced'));

ALTER TABLE ops.incident ADD COLUMN IF NOT EXISTS resolved_at timestamptz;
ALTER TABLE ops.incident ADD COLUMN IF NOT EXISTS resolution_note text;
ALTER TABLE ops.incident DROP CONSTRAINT incident_status_check;
ALTER TABLE ops.incident ADD CONSTRAINT incident_status_check
    CHECK (status IN ('open','investigating','awaiting_review','confirmed','rejected','resolved'));
ALTER TABLE ops.incident DROP CONSTRAINT IF EXISTS incident_resolved_check;
ALTER TABLE ops.incident ADD CONSTRAINT incident_resolved_check
    CHECK ((status = 'resolved') = (resolved_at IS NOT NULL));

COMMIT;
