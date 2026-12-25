-- Nhat ky chay pipeline: moi lan chay mot dong, moi buoc mot dong.
-- Database moi: PostgreSQL chay ngay sau 002_auth.sql.
-- Database dang co: chay file nay mot lan. Chi them bang va cot, khong sua dong nao dang co.
BEGIN;

CREATE TABLE ops.pipeline_run (
    run_id      text PRIMARY KEY,       -- ma cua Dagster, hoac chuoi ngau nhien khi chay tu lenh va web
    source      text        NOT NULL CHECK (source IN ('schedule','dagster','command','web')),
    start_date  date        NOT NULL,
    end_date    date        NOT NULL CHECK (end_date >= start_date),
    steps       text[]      NOT NULL CHECK (cardinality(steps) > 0),  -- cac buoc se chay, theo thu tu
    status      text        NOT NULL DEFAULT 'running' CHECK (status IN ('running','done','failed')),
    started_by  bigint REFERENCES auth.account ON DELETE SET NULL,    -- chi co khi chay tu web
    started_at  timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    CONSTRAINT pipeline_run_finished CHECK ((status = 'running') = (finished_at IS NULL))
);
CREATE INDEX pipeline_run_latest ON ops.pipeline_run (started_at DESC);

-- ops.load_history.dagster_run_id giu ma lan chay da nap file do, ke ca khi khong chay tu Dagster.
CREATE TABLE ops.pipeline_step (
    run_id      text        NOT NULL REFERENCES ops.pipeline_run ON DELETE CASCADE,
    step        text        NOT NULL CHECK (step IN ('ingest','transform','check')),
    status      text        NOT NULL DEFAULT 'running' CHECK (status IN ('running','done','failed')),
    started_at  timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    details     jsonb       NOT NULL DEFAULT '{}',  -- so file, so dong, so luat...
    error       text,
    PRIMARY KEY (run_id, step)
);

-- Tai khoan nao muon nhan thu khi co su co moi thi tu bat o trang Tai khoan.
ALTER TABLE auth.account ADD COLUMN alert_email boolean NOT NULL DEFAULT false;

COMMIT;
