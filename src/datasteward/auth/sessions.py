"""Phiên đăng nhập: cookie giữ một chuỗi ngẫu nhiên, database chỉ giữ mã băm của chuỗi đó.

Nhờ vậy ai đọc được database cũng không đăng nhập thay người khác được, và muốn đăng xuất một
thiết bị thì chỉ cần xóa một dòng.
"""

import hashlib
import secrets
from typing import Any

from fastapi import Request, Response

from datasteward.config import get_settings
from datasteward.db import DictConnection

COOKIE = "datasteward_session"
MAX_DAYS = 30
IDLE_DAYS = 7  # không mở trang nào trong từng này ngày thì phải đăng nhập lại


def start_session(
    conn: DictConnection, request: Request, response: Response, account_id: int
) -> None:
    """Luôn tạo chuỗi mới, không bao giờ dùng tiếp cookie có từ trước khi đăng nhập."""
    end_session(conn, request, response)
    token = secrets.token_urlsafe(32)
    device = request.headers.get("user-agent", "")[:300]
    conn.execute(
        """INSERT INTO auth.session (account_id, token_hash, device, expires_at)
           VALUES (%s, %s, %s, now() + make_interval(days => %s))""",
        (account_id, _hash(token), device, MAX_DAYS),
    )
    response.set_cookie(
        COOKIE,
        token,
        max_age=MAX_DAYS * 24 * 60 * 60,
        httponly=True,  # JavaScript trong trang không đọc được
        samesite="lax",
        secure=is_https(),
    )


def end_session(conn: DictConnection, request: Request, response: Response) -> None:
    token = request.cookies.get(COOKIE)
    if token:
        conn.execute("DELETE FROM auth.session WHERE token_hash = %s", (_hash(token),))
        response.delete_cookie(COOKIE)


def find_account(conn: DictConnection, request: Request) -> dict[str, Any] | None:
    """Tài khoản đang đăng nhập, kèm `session_id` của thiết bị này. None nếu chưa đăng nhập."""
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    account = conn.execute(
        """SELECT a.*, password_hash IS NOT NULL AS has_password,
                  google_id IS NOT NULL AS has_google,
                  session_id, last_used_at < now() - interval '5 minutes' AS long_ago
           FROM auth.session JOIN auth.account a USING (account_id)
           WHERE token_hash = %s AND expires_at > now()
             AND last_used_at > now() - make_interval(days => %s)""",
        (_hash(token), IDLE_DAYS),
    ).fetchone()
    if account and account["long_ago"]:  # không ghi ở mọi lần đọc, chỉ cần đúng tới vài phút
        conn.execute(
            "UPDATE auth.session SET last_used_at = now() WHERE session_id = %s",
            (account["session_id"],),
        )
    return account


def is_https() -> bool:
    return get_settings().web_url.startswith("https://")


def _hash(token: str) -> str:
    """SHA-256 là đủ: chuỗi ngẫu nhiên 256 bit không dò được, khác với mật khẩu do người đặt."""
    return hashlib.sha256(token.encode()).hexdigest()
