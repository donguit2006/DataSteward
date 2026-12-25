"""Mã 6 số gửi qua email, để biết người đang gõ có thật sự đọc được hộp thư đó."""

import secrets
from typing import Any, Literal

from psycopg.types.json import Jsonb

from datasteward.api.errors import ApiError
from datasteward.auth.mail import (
    ALREADY_REGISTERED,
    NO_ACCOUNT,
    MailError,
    reset_letter,
    send_letter,
    signup_letter,
)
from datasteward.auth.passwords import hash_secret, matches
from datasteward.db import DictConnection

CODE_MINUTES = 10
MAX_WRONG_TRIES = 5
MAX_MAILS_PER_HOUR = 5  # cho một địa chỉ
MAX_MAILS_PER_DAY = 300  # cho cả hệ thống. Gmail cá nhân gửi được khoảng 500 thư mỗi ngày

# Hai loại sau: vẫn trả về một ticket như bình thường nhưng mã không bao giờ được gửi đi, thư chỉ
# nói cho chủ email biết. Nhờ vậy người lạ gõ email của ai cũng thấy cùng một câu trả lời.
Purpose = Literal["signup", "reset", "already_registered", "no_account"]


def send_code(
    conn: DictConnection, purpose: Purpose, email: str, signup: dict[str, Any] | None = None
) -> str:
    """Tạo mã, gửi thư rồi trả về ticket. Gửi hỏng thì cả giao dịch bị hủy, coi như chưa xin mã."""
    ticket, code = secrets.token_urlsafe(24), _new_code()
    conn.execute(
        """INSERT INTO auth.email_code (ticket, purpose, email, code_hash, signup, expires_at)
           VALUES (%s, %s, %s, %s, %s, now() + make_interval(mins => %s))""",
        (ticket, purpose, email, hash_secret(code), signup and Jsonb(signup), CODE_MINUTES),
    )
    _send(conn, purpose, email, code)
    return ticket


def resend_code(conn: DictConnection, ticket: str) -> str:
    """Gửi mã mới cho lần xin mã cũ. Mã trước đó hết dùng được. Trả về địa chỉ đã gửi."""
    code = _new_code()
    row = conn.execute(
        """UPDATE auth.email_code
           SET code_hash = %s, wrong_tries = 0, expires_at = now() + make_interval(mins => %s)
           WHERE ticket = %s RETURNING purpose, email""",
        (hash_secret(code), CODE_MINUTES, ticket),
    ).fetchone()
    if row is None:
        raise ApiError(410, "code_expired", "Yêu cầu này đã quá lâu. Hãy làm lại từ đầu.")
    _send(conn, row["purpose"], row["email"], code)
    return row["email"]


def use_code(
    conn: DictConnection, ticket: str, code: str, purpose: Literal["signup", "reset"]
) -> dict[str, Any]:
    """Mã đúng thì xóa ngay, nên mỗi mã dùng được một lần. Sai hoặc hết hạn thì ném lỗi."""
    # FOR UPDATE: các lần thử phải xếp hàng, nếu không thì gửi cùng lúc 1.000 mã sẽ được thử cả.
    row = conn.execute(
        """SELECT purpose, email, code_hash, signup, wrong_tries, expires_at < now() AS expired
           FROM auth.email_code WHERE ticket = %s FOR UPDATE""",
        (ticket,),
    ).fetchone()
    if row is None or row["expired"] or row["wrong_tries"] >= MAX_WRONG_TRIES:
        raise ApiError(410, "code_expired", "Mã này không dùng được nữa. Hãy bấm gửi lại mã.")
    if not matches(code, row["code_hash"]) or row["purpose"] != purpose:
        conn.execute(
            "UPDATE auth.email_code SET wrong_tries = wrong_tries + 1 WHERE ticket = %s", (ticket,)
        )
        conn.commit()  # phải lưu lần thử sai trước khi ném lỗi, vì lỗi làm giao dịch bị hủy
        left = MAX_WRONG_TRIES - row["wrong_tries"] - 1
        hint = f"Còn {left} lần thử." if left else "Hãy bấm gửi lại mã."
        raise ApiError(422, "wrong_code", f"Mã chưa đúng. {hint}")
    conn.execute("DELETE FROM auth.email_code WHERE ticket = %s", (ticket,))
    return row


def _new_code() -> str:
    return f"{secrets.randbelow(1_000_000):06}"


def _send(conn: DictConnection, purpose: Purpose, email: str, code: str) -> None:
    lock_email(conn, email)
    sent = conn.execute(
        """SELECT count(*) AS today, count(*) FILTER
                  (WHERE email = %s AND at > now() - interval '1 hour') AS to_this_email
           FROM auth.attempt WHERE kind = 'mail_sent' AND at > now() - interval '1 day'""",
        (email,),
    ).fetchone()
    if sent["to_this_email"] >= MAX_MAILS_PER_HOUR:
        raise ApiError(
            429, "too_many_mails", "Đã gửi 5 thư tới email này trong một giờ. Thử lại sau."
        )
    if sent["today"] >= MAX_MAILS_PER_DAY:
        raise ApiError(429, "too_many_mails", "Hôm nay máy chủ đã gửi quá nhiều thư. Mai thử lại.")
    conn.execute("INSERT INTO auth.attempt (kind, email) VALUES ('mail_sent', %s)", (email,))
    letters = {
        "signup": signup_letter(code, CODE_MINUTES),
        "reset": reset_letter(code, CODE_MINUTES),
        "already_registered": ALREADY_REGISTERED,
        "no_account": NO_ACCOUNT,
    }
    try:
        send_letter(email, letters[purpose])
    except MailError as error:
        raise ApiError(502, "mail_failed", f"Chưa gửi được thư: {error}.") from error


def lock_email(conn: DictConnection, email: str) -> None:
    """Các yêu cầu cho cùng một email xếp hàng tới hết giao dịch, để đếm không bị sót."""
    conn.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (email,))


def forget_old_rows(conn: DictConnection) -> None:
    """Dọn những gì hết tác dụng: lần đăng ký bỏ dở, phiên quá hạn, nhật ký đếm."""
    conn.execute("DELETE FROM auth.email_code WHERE expires_at < now() - interval '1 hour'")
    conn.execute("DELETE FROM auth.session WHERE expires_at < now()")
    conn.execute("DELETE FROM auth.attempt WHERE at < now() - interval '1 day'")
