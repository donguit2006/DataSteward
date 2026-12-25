"""Đăng nhập bằng Google, theo luồng "authorization code" của OpenID Connect.

1. Đưa người dùng sang Google, kèm hai chuỗi ngẫu nhiên `state` và `nonce`.
2. Google đưa họ về /api/auth/google/callback, kèm lại `state` và một mã dùng được một lần.
3. Máy chủ gửi mã đó cùng client secret cho Google, đổi lấy một ID token cho biết đó là ai.
"""

import base64
import json
import re
import secrets
import time
import urllib.request
from dataclasses import dataclass
from typing import Any
from urllib.error import HTTPError
from urllib.parse import urlencode

from datasteward.config import get_settings

SIGN_IN_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
ISSUERS = ("https://accounts.google.com", "accounts.google.com")
TIMEOUT_SECONDS = 10


class GoogleError(Exception):
    """Lý do viết cho người vận hành máy chủ, không bao giờ kèm client secret hay mã."""


@dataclass
class GoogleUser:
    google_id: str
    email: str
    full_name: str
    owns_mailbox: bool  # hộp thư do chính Google cấp, nên Google nói đúng chủ là đúng chủ


def is_configured() -> bool:
    settings = get_settings()
    return bool(
        settings.google_client_id and settings.google_client_secret and not settings.replay_mode
    )


def sign_in_url(redirect_uri: str, state: str, nonce: str) -> str:
    return f"{SIGN_IN_URL}?" + urlencode(
        {
            "client_id": get_settings().google_client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "nonce": nonce,
            "prompt": "select_account",  # máy có nhiều tài khoản Google thì cho chọn
        }
    )


def fetch_user(code: str, redirect_uri: str, nonce: str) -> GoogleUser:
    settings = get_settings()
    form = urlencode(
        {
            "code": code,
            "client_id": settings.google_client_id,
            "client_secret": settings.google_client_secret,
            "redirect_uri": redirect_uri,
            "grant_type": "authorization_code",
        }
    ).encode()
    try:
        with urllib.request.urlopen(TOKEN_URL, form, timeout=TIMEOUT_SECONDS) as reply:
            claims = _read_id_token(json.load(reply)["id_token"])
    except HTTPError as error:
        raise GoogleError(f"Google không đổi mã lấy thông tin: {_reason(error)}") from error
    except (OSError, ValueError, LookupError, AttributeError) as error:
        raise GoogleError(f"không đọc được trả lời của Google ({type(error).__name__})") from error
    _check(claims, nonce)
    email = claims["email"].lower()
    return GoogleUser(
        google_id=claims["sub"],
        email=email,
        full_name=claims.get("name") or email.split("@")[0],
        # `hd` là tên miền của tổ chức dùng Google Workspace. Hộp thư của nơi khác (Yahoo, Outlook)
        # thì Google chỉ biết người này từng xác nhận nó, có thể đã lâu.
        owns_mailbox=email.endswith("@gmail.com") or bool(claims.get("hd")),
    )


def _read_id_token(token: str) -> dict[str, Any]:
    """Đọc phần giữa của `header.payload.signature`, không kiểm tra chữ ký.

    Tài liệu của Google cho phép vậy vì token tới thẳng máy chủ này từ Google qua TLS. Nếu token đi
    vòng qua trình duyệt thì ai cũng sửa được, khi đó bắt buộc phải kiểm tra chữ ký.
    """
    payload = token.split(".")[1]
    return json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))


def _check(claims: dict[str, Any], nonce: str) -> None:
    problems = {
        "nơi phát hành": claims.get("iss") not in ISSUERS,
        "ứng dụng nhận": claims.get("aud") != get_settings().google_client_id,
        "hạn dùng": claims.get("exp", 0) < time.time(),
        "nonce": not secrets.compare_digest(str(claims.get("nonce")).encode(), nonce.encode()),
        "mã người dùng": not claims.get("sub"),
        "email đã xác nhận": not claims.get("email")
        or claims.get("email_verified") not in (True, "true"),
    }
    wrong = [name for name, is_wrong in problems.items() if is_wrong]
    if wrong:
        raise GoogleError(f"ID token không hợp lệ: {', '.join(wrong)}")


def _reason(error: HTTPError) -> str:
    """Google trả về {"error": "invalid_client", ...}. Chỉ lấy tên lỗi."""
    try:
        name = str(json.loads(error.read())["error"])
    except (ValueError, LookupError, TypeError):
        name = ""
    if not re.fullmatch(r"[a-z_]{1,40}", name):
        return f"HTTP {error.code}"
    hints = {
        "invalid_client": "GOOGLE_CLIENT_ID hoặc GOOGLE_CLIENT_SECRET chưa đúng",
        "redirect_uri_mismatch": "địa chỉ quay về chưa khai báo ở Google",
        "invalid_grant": "mã đã dùng rồi hoặc quá hạn",
    }
    return f"{name} ({hints[name]})" if name in hints else name
