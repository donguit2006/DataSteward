"""Tài khoản: đăng ký bằng mã gửi qua email, đăng nhập, quên mật khẩu, đăng nhập bằng Google."""

import contextlib
import logging
import re
import secrets
from typing import Annotated, Any
from urllib.parse import quote, unquote, urlencode

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, Response
from fastapi.responses import RedirectResponse

from datasteward.api import models
from datasteward.api.errors import ApiError
from datasteward.auth import google, mail
from datasteward.auth.codes import CODE_MINUTES, forget_old_rows, lock_email, send_code, use_code
from datasteward.auth.codes import resend_code as send_code_again
from datasteward.auth.mail import PASSWORD_CHANGED, MailError, send_letter
from datasteward.auth.passwords import hash_secret, is_easy_to_guess, matches
from datasteward.auth.sessions import end_session, find_account, is_https, start_session
from datasteward.config import get_settings
from datasteward.db import DictConnection, connect

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/auth", tags=["auth"])

MAX_WRONG_PASSWORDS = 5
WRONG_PASSWORD_MINUTES = 15
GOOGLE_COOKIE = "datasteward_google"
GOOGLE_PATH = "/api/auth/google"


def current_account(request: Request) -> dict[str, Any] | None:
    if get_settings().replay_mode:
        return None  # bản chỉ xem không có tài khoản nào
    with connect() as conn:
        return find_account(conn, request)


def signed_in(account: Annotated[dict[str, Any] | None, Depends(current_account)]) -> dict:
    if account is None:
        raise ApiError(401, "sign_in_required", "Hãy đăng nhập để làm việc này.")
    return account


# Handler nào có tham số kiểu này thì chỉ chạy khi đã đăng nhập.
SignedIn = Annotated[dict[str, Any], Depends(signed_in)]


@router.get("/session", response_model=models.Session)
def get_session(account: Annotated[dict | None, Depends(current_account)]) -> Any:
    return {
        "account": account,
        "google": google.is_configured(),
        "mail": mail.is_configured(),
    }


# --- Đăng ký ---


@router.post("/signup", response_model=models.CodeSent)
def sign_up(body: models.SignupRequest) -> Any:
    """Chưa tạo tài khoản. Thông tin nằm chờ tới khi người đăng ký gõ đúng mã trong thư.

    Email đã có tài khoản thì trả lời y như vậy, chỉ có nội dung thư là khác. Nếu báo ngay trên web
    thì ai cũng dò được email nào đang dùng DataSteward.
    """
    _refuse_easy_password(body.password, body.email)
    signup = body.model_dump(include={"full_name", "phone", "workplace", "job"})
    signup["password_hash"] = hash_secret(body.password)
    with connect() as conn:
        forget_old_rows(conn)
        if _has_account(conn, body.email):
            ticket = send_code(conn, "already_registered", body.email)
        else:
            ticket = send_code(conn, "signup", body.email, signup)
    return {"ticket": ticket, "email": body.email, "minutes": CODE_MINUTES}


@router.post("/signup/confirm", status_code=204)
def confirm_sign_up(body: models.CodeRequest, request: Request, response: Response) -> None:
    """Mã đúng thì tạo tài khoản và đăng nhập luôn."""
    with connect() as conn:
        waiting = use_code(conn, body.ticket, body.code, "signup")
        account = conn.execute(
            """INSERT INTO auth.account (email, full_name, phone, workplace, job, password_hash)
               VALUES (%(email)s, %(full_name)s, %(phone)s, %(workplace)s, %(job)s,
                       %(password_hash)s)
               ON CONFLICT (email) DO NOTHING RETURNING account_id""",
            waiting["signup"] | {"email": waiting["email"]},
        ).fetchone()
        if account is None:
            raise ApiError(409, "already_registered", "Email này vừa có tài khoản. Hãy đăng nhập.")
        start_session(conn, request, response, account["account_id"])


@router.post("/resend", response_model=models.CodeSent)
def resend_code(body: models.TicketRequest) -> Any:
    with connect() as conn:
        email = send_code_again(conn, body.ticket)
    return {"ticket": body.ticket, "email": email, "minutes": CODE_MINUTES}


# --- Đăng nhập, đăng xuất ---


@router.post("/login", status_code=204)
def log_in(body: models.LoginRequest, request: Request, response: Response) -> None:
    with connect() as conn:
        account_id = _check_password(conn, body.email, body.password)
        if account_id is None:
            # Một câu cho cả hai trường hợp, để không lộ email nào có tài khoản.
            raise ApiError(401, "wrong_login", "Email hoặc mật khẩu chưa đúng.")
        start_session(conn, request, response, account_id)


@router.post("/logout", status_code=204)
def log_out(request: Request, response: Response) -> None:
    with connect() as conn:
        end_session(conn, request, response)


@router.post("/password/forgot", response_model=models.CodeSent)
def forgot_password(body: models.EmailRequest) -> Any:
    with connect() as conn:
        forget_old_rows(conn)
        ticket = send_code(
            conn, "reset" if _has_account(conn, body.email) else "no_account", body.email
        )
    return {"ticket": ticket, "email": body.email, "minutes": CODE_MINUTES}


@router.post("/password/reset", status_code=204)
def reset_password(body: models.ResetRequest, background: BackgroundTasks) -> None:
    """Đổi xong phải đăng nhập lại, và mọi thiết bị đang vào bằng mật khẩu cũ đều bị đăng xuất."""
    with connect() as conn:
        email = use_code(conn, body.ticket, body.code, "reset")["email"]
        # Lỗi ở đây làm giao dịch bị hủy, nên mã chưa mất: chọn mật khẩu khác rồi gửi lại là được.
        _refuse_easy_password(body.password, email)
        _set_password(conn, email, body.password)
    background.add_task(_tell_password_changed, email)


# --- Trang tài khoản ---


@router.patch("/me", status_code=204)
def update_profile(body: models.ProfileRequest, account: SignedIn) -> None:
    with connect() as conn:
        conn.execute(
            """UPDATE auth.account SET full_name = %(full_name)s, phone = %(phone)s,
                      workplace = %(workplace)s, job = %(job)s
               WHERE account_id = %(account_id)s""",
            body.model_dump() | {"account_id": account["account_id"]},
        )


@router.put("/me/alert-email", status_code=204)
def set_alert_email(body: models.AlertEmailRequest, account: SignedIn) -> None:
    """Bật hoặc tắt thư báo sự cố của chính mình."""
    with connect() as conn:
        conn.execute(
            "UPDATE auth.account SET alert_email = %s WHERE account_id = %s",
            (body.enabled, account["account_id"]),
        )


@router.put("/me/password", status_code=204)
def change_password(
    body: models.PasswordRequest, account: SignedIn, background: BackgroundTasks
) -> None:
    _refuse_easy_password(body.new, account["email"])
    with connect() as conn:
        _require_password(conn, account, body.current)
        _set_password(conn, account["email"], body.new, keep_session=account["session_id"])
    background.add_task(_tell_password_changed, account["email"])


@router.post("/me/delete", status_code=204)
def delete_account(
    body: models.DeleteAccountRequest, account: SignedIn, request: Request, response: Response
) -> None:
    """Xóa hẳn. Việc người đó đã điều tra, duyệt hay đóng vẫn còn, chỉ không còn tên."""
    with connect() as conn:
        if account["has_password"]:
            _require_password(conn, account, body.confirm)
        elif body.confirm.strip().lower() != account["email"]:
            raise ApiError(422, "wrong_email", "Email gõ vào chưa khớp với tài khoản này.")
        end_session(conn, request, response)
        conn.execute("DELETE FROM auth.account WHERE account_id = %s", (account["account_id"],))
        conn.execute("DELETE FROM auth.email_code WHERE email = %s", (account["email"],))
        # Vẫn đếm số thư đã gửi hôm nay, để không vượt hạn mức, nhưng quên là đã gửi cho ai.
        conn.execute("UPDATE auth.attempt SET email = '' WHERE email = %s", (account["email"],))


@router.get("/sessions", response_model=list[models.Device])
def list_devices(account: SignedIn) -> Any:
    with connect() as conn:
        return conn.execute(
            """SELECT session_id, device, session_id = %s AS is_current, created_at, last_used_at
               FROM auth.session WHERE account_id = %s AND expires_at > now()
               ORDER BY is_current DESC, last_used_at DESC""",
            (account["session_id"], account["account_id"]),
        ).fetchall()


@router.delete("/sessions/{session_id}", status_code=204)
def sign_out_device(session_id: int, account: SignedIn) -> None:
    with connect() as conn:
        conn.execute(
            "DELETE FROM auth.session WHERE session_id = %s AND account_id = %s",
            (session_id, account["account_id"]),
        )


# --- Đăng nhập bằng Google ---
# Trình duyệt tự đi tới hai địa chỉ này, nên gặp lỗi cũng phải đưa người dùng về một trang web.


@router.get("/google/start", include_in_schema=False)
def go_to_google(
    request: Request, next_path: Annotated[str, Query(alias="next")] = ""
) -> RedirectResponse:
    next_path = _local_path(next_path)
    if not google.is_configured():
        return _back_to_login("google_off", next_path)
    state, nonce = secrets.token_urlsafe(24), secrets.token_urlsafe(24)
    reply = RedirectResponse(google.sign_in_url(_callback_url(request), state, nonce), 303)
    reply.set_cookie(
        GOOGLE_COOKIE,
        f"{state}.{nonce}.{quote(next_path, safe='')}",
        max_age=10 * 60,
        path=GOOGLE_PATH,
        httponly=True,
        samesite="lax",
        secure=is_https(),
    )
    return reply


@router.get("/google/callback", include_in_schema=False)
def back_from_google(
    request: Request, state: str = "", code: str = "", error: str = ""
) -> RedirectResponse:
    if not google.is_configured():
        return _back_to_login("google_off")
    # `state` trong đường dẫn phải khớp cookie: đúng trình duyệt này vừa bấm nút, không phải ai đó
    # gửi cho nạn nhân một đường dẫn đăng nhập sẵn vào tài khoản của kẻ gửi.
    saved = request.cookies.get(GOOGLE_COOKIE, "").split(".")
    if len(saved) != 3 or not secrets.compare_digest(saved[0].encode(), state.encode()):
        return _back_to_login("google_expired")
    next_path = _local_path(unquote(saved[2]))
    if error or not code:
        return _back_to_login("google_cancelled", next_path)
    try:
        user = google.fetch_user(code, _callback_url(request), nonce=saved[1])
    except google.GoogleError as problem:
        logger.warning("Đăng nhập bằng Google không xong: %s", problem)
        return _back_to_login("google_failed", next_path)

    with connect() as conn:
        account_id, is_new = _account_of_google_user(conn, user)
        if account_id is None:
            return _back_to_login("google_no_match", next_path)
        if is_new:  # Google chỉ cho tên và email, phần còn lại hỏi thêm một lần
            next_path = f"/welcome?{urlencode({'next': next_path})}"
        reply = RedirectResponse(next_path, 303)
        start_session(conn, request, reply, account_id)
    reply.delete_cookie(GOOGLE_COOKIE, path=GOOGLE_PATH)
    return reply


def _account_of_google_user(
    conn: DictConnection, user: google.GoogleUser
) -> tuple[int | None, bool]:
    """Trả về (tài khoản, có phải vừa tạo không). Không khớp được với ai thì tài khoản là None."""
    found = conn.execute(
        "SELECT account_id FROM auth.account WHERE google_id = %s", (user.google_id,)
    ).fetchone()
    if found:
        return found["account_id"], False
    if not user.owns_mailbox:
        # Hộp thư của nơi khác: người đang giữ tài khoản Google có thể không còn giữ hộp thư đó.
        return None, False
    linked = conn.execute(
        """UPDATE auth.account SET google_id = %s WHERE email = %s AND google_id IS NULL
           RETURNING account_id""",
        (user.google_id, user.email),
    ).fetchone()
    if linked:
        return linked["account_id"], False
    created = conn.execute(
        """INSERT INTO auth.account (email, full_name, google_id) VALUES (%s, %s, %s)
           ON CONFLICT DO NOTHING RETURNING account_id""",
        (user.email, user.full_name[:80], user.google_id),
    ).fetchone()
    return (created["account_id"], True) if created else (None, False)


def _callback_url(request: Request) -> str:
    """Phải giống từng chữ với địa chỉ đã khai báo ở Google."""
    scheme = "https" if is_https() else "http"
    return f"{scheme}://{request.headers.get('host', '')}{GOOGLE_PATH}/callback"


def _back_to_login(problem: str, next_path: str = "") -> RedirectResponse:
    """Vẫn nhớ người dùng đang định đi đâu, để họ đăng nhập bằng cách khác rồi tới đúng chỗ đó."""
    query = urlencode({"problem": problem} | ({"next": next_path} if next_path else {}))
    reply = RedirectResponse(f"/login?{query}", 303)
    reply.delete_cookie(GOOGLE_COOKIE, path=GOOGLE_PATH)
    return reply


def _local_path(path: str) -> str:
    """Chỉ nhận đường dẫn trong trang này, để link đăng nhập không dẫn được ai sang trang giả."""
    return path if re.fullmatch(r"/(?![/\\])[^\\\s]*", path) else "/overview"


# --- Dùng chung ---


def _has_account(conn: DictConnection, email: str) -> bool:
    row = conn.execute("SELECT FROM auth.account WHERE email = %s", (email,)).fetchone()
    return row is not None


def _check_password(conn: DictConnection, email: str, password: str) -> int | None:
    """Trả về mã tài khoản nếu đúng. Sai 5 lần thì email đó phải nghỉ 15 phút."""
    lock_email(conn, email)
    wrong = conn.execute(
        """SELECT count(*) AS tries FROM auth.attempt WHERE kind = 'wrong_password'
           AND email = %s AND at > now() - make_interval(mins => %s)""",
        (email, WRONG_PASSWORD_MINUTES),
    ).fetchone()
    if wrong["tries"] >= MAX_WRONG_PASSWORDS:
        raise ApiError(
            429,
            "too_many_tries",
            f"Sai mật khẩu {MAX_WRONG_PASSWORDS} lần liền. Hãy đợi {WRONG_PASSWORD_MINUTES} phút,"
            " hoặc đặt lại mật khẩu bằng email.",
        )
    account = conn.execute(
        "SELECT account_id, password_hash FROM auth.account WHERE email = %s", (email,)
    ).fetchone()
    if not matches(password, account and account["password_hash"]):
        conn.execute(
            "INSERT INTO auth.attempt (kind, email) VALUES ('wrong_password', %s)", (email,)
        )
        conn.commit()  # nơi gọi sẽ ném lỗi và hủy giao dịch, nhưng lần sai này phải được đếm
        return None
    _forget_wrong_passwords(conn, email)
    return account["account_id"]


def _require_password(conn: DictConnection, account: dict[str, Any], password: str) -> None:
    """Đã đăng nhập vẫn hỏi lại mật khẩu, phòng khi người khác đang ngồi trước máy đó."""
    if _check_password(conn, account["email"], password) is None:
        raise ApiError(403, "wrong_password", "Mật khẩu hiện tại chưa đúng.")


def _set_password(
    conn: DictConnection, email: str, password: str, keep_session: int | None = None
) -> None:
    account = conn.execute(
        "UPDATE auth.account SET password_hash = %s WHERE email = %s RETURNING account_id",
        (hash_secret(password), email),
    ).fetchone()
    if account is None:
        return  # tài khoản vừa bị xóa
    conn.execute(
        "DELETE FROM auth.session WHERE account_id = %s AND session_id IS DISTINCT FROM %s",
        (account["account_id"], keep_session),
    )
    _forget_wrong_passwords(conn, email)


def _forget_wrong_passwords(conn: DictConnection, email: str) -> None:
    conn.execute("DELETE FROM auth.attempt WHERE kind = 'wrong_password' AND email = %s", (email,))


def _refuse_easy_password(password: str, email: str) -> None:
    if is_easy_to_guess(password, email):
        raise ApiError(422, "easy_password", "Mật khẩu này quá dễ đoán. Hãy chọn mật khẩu khác.")


def _tell_password_changed(email: str) -> None:
    # Mật khẩu đã đổi xong. Thư báo không tới thì chỉ ghi log, `send_letter` đã làm việc đó.
    with contextlib.suppress(MailError):
        send_letter(email, PASSWORD_CHANGED)
