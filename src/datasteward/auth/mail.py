"""Soạn và gửi thư qua SMTP.

Chưa khai báo hộp thư gửi thì thư được ghi ra log của API, để vẫn đăng ký thử được.
"""

import html
import logging
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid

from datasteward.config import Settings, get_settings

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 15


class MailError(Exception):
    """Không gửi được. Lý do viết cho người vận hành máy chủ, không bao giờ kèm mật khẩu."""


@dataclass
class Letter:
    subject: str
    before: str
    after: str
    code: str | None = None


def signup_letter(code: str, minutes: int) -> Letter:
    return Letter(
        f"{code} là mã xác nhận DataSteward",
        "Nhập mã này để tạo tài khoản DataSteward:",
        f"Mã dùng được trong {minutes} phút. Đừng đưa mã cho ai, kể cả người tự nhận là"
        " DataSteward. Nếu bạn không đăng ký thì bỏ qua thư này, sẽ không có tài khoản nào cả.",
        code,
    )


def reset_letter(code: str, minutes: int) -> Letter:
    return Letter(
        f"{code} là mã đổi mật khẩu DataSteward",
        "Nhập mã này để đặt mật khẩu mới cho tài khoản DataSteward:",
        f"Mã dùng được trong {minutes} phút. Đừng đưa mã cho ai. Nếu bạn không yêu cầu đổi mật khẩu"
        " thì bỏ qua thư này, mật khẩu cũ vẫn dùng được.",
        code,
    )


ALREADY_REGISTERED = Letter(
    "Email này đã có tài khoản DataSteward",
    "Có người vừa đăng ký DataSteward bằng email này, nhưng email đã có tài khoản từ trước nên"
    " chúng tôi không gửi mã.",
    "Nếu đó là bạn, hãy vào trang đăng nhập. Quên mật khẩu thì bấm “Quên mật khẩu” ở trang đó."
    " Nếu không phải bạn thì bỏ qua thư này, tài khoản của bạn không thay đổi gì.",
)
NO_ACCOUNT = Letter(
    "Email này chưa có tài khoản DataSteward",
    "Có người vừa xin đặt lại mật khẩu DataSteward cho email này, nhưng email chưa có tài khoản.",
    "Nếu đó là bạn, có thể bạn đã đăng ký bằng một email khác. Nếu không phải bạn thì bỏ qua thư"
    " này.",
)
PASSWORD_CHANGED = Letter(
    "Mật khẩu DataSteward của bạn vừa đổi",
    "Mật khẩu của bạn vừa được đổi, và các thiết bị khác đã bị đăng xuất.",
    "Nếu không phải bạn đổi, hãy vào trang đăng nhập và bấm “Quên mật khẩu” để đặt lại ngay.",
)


def alert_letter(subject: str, text: str) -> Letter:
    return Letter(
        subject,
        text,
        "Bạn nhận thư này vì đã bật nhận thư báo sự cố ở trang Tài khoản của DataSteward. Muốn thôi"
        " nhận thì tắt ở đúng chỗ đó.",
    )


TEST_LETTER = Letter(
    "Thư thử từ DataSteward",
    "Nhận được thư này nghĩa là hộp thư gửi đã khai báo đúng.",
    "Từ giờ mã đăng ký, mã đổi mật khẩu và thư báo sự cố sẽ được gửi từ địa chỉ này.",
)


def is_configured() -> bool:
    """Có SMTP_HOST mà chưa có địa chỉ gửi thì vẫn coi là chưa khai báo."""
    settings = get_settings()
    return bool(settings.smtp_host and (settings.mail_from or settings.smtp_user))


def send_letter(to: str, letter: Letter) -> None:
    if not is_configured():
        logger.warning(
            "Chưa khai báo SMTP_HOST và SMTP_USER nên thư gửi %s chỉ ghi ra đây:\n%s",
            to,
            _as_text(letter),
        )
        return
    settings = get_settings()
    try:
        _deliver(settings, _compose(settings, to, letter))
    except MailError as error:
        logger.warning("Không gửi được thư: %s", error)
        raise


def _compose(settings: Settings, to: str, letter: Letter) -> EmailMessage:
    sender = settings.mail_from or settings.smtp_user
    message = EmailMessage()
    message["From"] = formataddr(("DataSteward", sender))
    message["To"] = to
    message["Subject"] = letter.subject
    message["Date"] = formatdate(localtime=True)
    message["Message-ID"] = make_msgid(domain=sender.rpartition("@")[2] or None)
    message["Auto-Submitted"] = "auto-generated"  # để hộp thư khác không tự trả lời
    message.set_content(_as_text(letter))
    message.add_alternative(_as_html(letter), subtype="html")
    return message


def _deliver(settings: Settings, message: EmailMessage) -> None:
    context = ssl.create_default_context()
    implicit_tls = settings.smtp_port == 465
    try:
        if implicit_tls:
            server = smtplib.SMTP_SSL(
                settings.smtp_host, 465, timeout=TIMEOUT_SECONDS, context=context
            )
        else:
            server = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=TIMEOUT_SECONDS)
        with server:
            encrypted = implicit_tls
            server.ehlo()
            if not encrypted and server.has_extn("starttls"):
                server.starttls(context=context)
                encrypted = True
            if settings.smtp_user:
                if not encrypted:
                    raise MailError(
                        "đường truyền tới máy chủ mail không mã hóa nên không đăng nhập"
                    )
                server.login(settings.smtp_user, _password(settings))
            server.send_message(message)
    except smtplib.SMTPAuthenticationError as error:
        raise MailError("máy chủ mail từ chối SMTP_USER hoặc SMTP_PASSWORD") from error
    except smtplib.SMTPSenderRefused as error:
        if error.smtp_code == 530:
            raise MailError("máy chủ mail đòi SMTP_USER và SMTP_PASSWORD") from error
        raise MailError(f"máy chủ mail không nhận địa chỉ gửi (mã {error.smtp_code})") from error
    except smtplib.SMTPRecipientsRefused as error:
        raise MailError("máy chủ mail không nhận địa chỉ này") from error
    except (OSError, smtplib.SMTPException) as error:
        raise MailError(
            f"không nói chuyện được với máy chủ mail ({type(error).__name__})"
        ) from error


def _password(settings: Settings) -> str:
    """Google hiện mật khẩu ứng dụng thành bốn nhóm cách nhau, dán nguyên như vậy cũng được."""
    if settings.smtp_host == "smtp.gmail.com":
        return settings.smtp_password.replace(" ", "")
    return settings.smtp_password


def _as_text(letter: Letter) -> str:
    return "\n\n".join(part for part in (letter.before, letter.code, letter.after) if part) + "\n"


def _as_html(letter: Letter) -> str:
    """CSS nằm thẳng trong từng thẻ vì nhiều hộp thư bỏ phần <style>."""
    code = (
        '<p style="margin:0 0 20px;padding:18px 0;border-radius:16px;background:#e3e9fd;'
        'font-size:36px;font-weight:700;letter-spacing:10px;text-indent:10px;text-align:center">'
        f"{letter.code}</p>"
        if letter.code
        else ""
    )
    return f"""<!doctype html>
<html lang="vi">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:32px 16px;background:#f5f4fd">
<div style="max-width:440px;margin:0 auto;padding:32px;border-radius:24px;background:#ffffff;\
color:#1c174a;font:16px/1.55 'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<p style="margin:0 0 24px;font-size:20px;font-weight:700">DataSteward</p>
<p style="margin:0 0 20px">{html.escape(letter.before).replace(chr(10), "<br>")}</p>
{code}
<p style="margin:0;color:#4b4878;font-size:15px">{html.escape(letter.after)}</p>
</div></body></html>
"""
