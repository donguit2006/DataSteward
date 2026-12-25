-- Tai khoan, phien dang nhap va ma gui qua email.
-- Database moi: PostgreSQL chay ngay sau 001_init.sql.
-- Database dang co: chay file nay mot lan. Chi them bang va cot, khong sua dong nao dang co.
BEGIN;

-- Khong cap quyen cho datasteward_agent_ro: agent khong doc duoc gi trong day.
CREATE SCHEMA auth;

CREATE TABLE auth.account (
    account_id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email         text        NOT NULL UNIQUE CHECK (email = lower(email)),
    full_name     text        NOT NULL,
    phone         text,
    workplace     text,
    job           text CHECK (job IN ('data_engineer','data_analyst','shop_owner','student','other')),
    password_hash text,         -- NULL: chi vao bang Google
    google_id     text UNIQUE,  -- truong "sub" cua Google, khong doi ke ca khi nguoi do doi email
    created_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT account_can_sign_in CHECK (password_hash IS NOT NULL OR google_id IS NOT NULL)
);

CREATE TABLE auth.session (
    session_id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id   bigint      NOT NULL REFERENCES auth.account ON DELETE CASCADE,
    token_hash   text        NOT NULL UNIQUE,  -- cookie giu token, o day chi co ma bam
    device       text,                         -- User-Agent, de nguoi dung nhan ra thiet bi
    created_at   timestamptz NOT NULL DEFAULT now(),
    last_used_at timestamptz NOT NULL DEFAULT now(),
    expires_at   timestamptz NOT NULL
);
CREATE INDEX session_account ON auth.session (account_id);

-- Moi dong la mot lan xin ma. Trinh duyet giu ticket, ma so nam trong email, phai co ca hai.
CREATE TABLE auth.email_code (
    ticket      text PRIMARY KEY,
    purpose     text        NOT NULL CHECK (purpose IN
        ('signup','reset',
         'already_registered','no_account')),  -- hai loai nay khong bao gio xac nhan duoc
    email       text        NOT NULL,
    code_hash   text        NOT NULL,
    signup      jsonb,       -- thong tin cho xac nhan, mat khau trong do da bam san
    wrong_tries integer     NOT NULL DEFAULT 0,
    expires_at  timestamptz NOT NULL,
    CONSTRAINT email_code_signup CHECK ((purpose = 'signup') = (signup IS NOT NULL))
);

-- Nhat ky ngan han de dem: ai go sai mat khau, dia chi nao vua nhan ma.
CREATE TABLE auth.attempt (
    kind  text        NOT NULL CHECK (kind IN ('wrong_password','mail_sent')),
    email text        NOT NULL,
    at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attempt_lookup ON auth.attempt (kind, email, at);

-- Ai da lam. NULL: chay bang lenh, hoac nguoi do da xoa tai khoan.
ALTER TABLE ops.investigation ADD COLUMN started_by  bigint REFERENCES auth.account ON DELETE SET NULL;
ALTER TABLE ops.review        ADD COLUMN reviewed_by bigint REFERENCES auth.account ON DELETE SET NULL;
ALTER TABLE ops.incident      ADD COLUMN resolved_by bigint REFERENCES auth.account ON DELETE SET NULL;

COMMIT;
