"""Gửi thư qua SMTP, với một máy chủ mail giả chạy trong test."""

import socketserver
import threading
from email import message_from_bytes, policy

import pytest
from typer.testing import CliRunner

from datasteward.auth.mail import PASSWORD_CHANGED, MailError, send_letter, signup_letter
from datasteward.cli import app
from datasteward.config import get_settings


class SmtpHandler(socketserver.StreamRequestHandler):
    """Nói vừa đủ SMTP để nhận một bức thư."""

    def handle(self):
        self.reply("220 mail.test")
        while line := self.rfile.readline().decode().strip():
            command = line.split()[0].upper()
            self.server.commands.append(line)
            if command == "EHLO":
                self.reply("250-mail.test\r\n250 AUTH LOGIN PLAIN")
            elif command == "DATA":
                self.reply("354 gửi đi".encode().decode("latin-1"))
                self.server.letters.append(self.read_letter())
                self.reply("250 ok")
            elif command == "QUIT":
                return self.reply("221 bye")
            else:
                self.reply(self.server.answers.get(command, "250 ok"))

    def reply(self, text):
        self.wfile.write(f"{text}\r\n".encode("latin-1"))

    def read_letter(self):
        lines = []
        while (line := self.rfile.readline()) != b".\r\n":
            lines.append(line)
        return message_from_bytes(b"".join(lines), policy=policy.default)


@pytest.fixture
def smtp(monkeypatch):
    server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), SmtpHandler)
    server.commands, server.letters, server.answers = [], [], {}
    threading.Thread(target=server.serve_forever, daemon=True).start()
    settings = get_settings()
    monkeypatch.setattr(settings, "smtp_host", "127.0.0.1")
    monkeypatch.setattr(settings, "smtp_port", server.server_address[1])
    monkeypatch.setattr(settings, "mail_from", "web@mail.test")
    yield server
    server.shutdown()
    server.server_close()


def test_letter_reaches_the_mail_server(smtp):
    send_letter("an@mail.test", signup_letter("012345", 10))
    [letter] = smtp.letters
    assert letter["To"] == "an@mail.test" and letter["From"] == "DataSteward <web@mail.test>"
    assert letter["Subject"] == "012345 là mã xác nhận DataSteward"
    plain, html = (letter.get_body((kind,)).get_content() for kind in ("plain", "html"))
    assert "012345" in plain and "012345" in html and "10 phút" in plain
    assert "http" not in plain and "href" not in html  # thư không có link nào để bấm nhầm


def test_password_is_never_sent_without_encryption(smtp, monkeypatch):
    monkeypatch.setattr(get_settings(), "smtp_user", "web@mail.test")
    monkeypatch.setattr(get_settings(), "smtp_password", "mat-khau-ung-dung")
    with pytest.raises(MailError, match="không mã hóa"):
        send_letter("an@mail.test", PASSWORD_CHANGED)
    assert smtp.letters == [] and not any("AUTH" in command for command in smtp.commands)


@pytest.mark.parametrize(
    "answers, reason",
    [
        ({"RCPT": "550 no such user"}, "không nhận địa chỉ này"),
        ({"MAIL": "530 authentication required"}, "đòi SMTP_USER"),
        ({"MAIL": "553 not your address"}, "địa chỉ gửi .mã 553"),
        ({"MAIL": "421 busy"}, "địa chỉ gửi .mã 421"),
    ],
)
def test_refusals_say_what_to_fix(smtp, answers, reason):
    smtp.answers = answers
    with pytest.raises(MailError, match=reason):
        send_letter("an@mail.test", PASSWORD_CHANGED)


def test_unreachable_server(smtp, monkeypatch, caplog):
    smtp.shutdown()
    smtp.server_close()
    with pytest.raises(MailError, match="ConnectionRefusedError"):
        send_letter("an@mail.test", PASSWORD_CHANGED)
    assert "Không gửi được thư" in caplog.text


def test_without_a_server_the_letter_goes_to_the_log(caplog):
    """Người vừa tải dự án về vẫn đăng ký thử được, không cần có hộp thư nào."""
    send_letter("an@mail.test", signup_letter("012345", 10))
    assert "SMTP_HOST" in caplog.text and "012345" in caplog.text


def test_host_without_a_sender_counts_as_not_configured(smtp, monkeypatch, caplog):
    monkeypatch.setattr(get_settings(), "mail_from", "")
    send_letter("an@mail.test", signup_letter("012345", 10))
    assert smtp.commands == [] and "012345" in caplog.text


def test_test_mail_command(smtp, monkeypatch):
    result = CliRunner().invoke(app, ["test-mail", "an@mail.test"])
    assert result.exit_code == 0 and "Đã gửi" in result.output
    assert smtp.letters[0]["To"] == "an@mail.test"

    smtp.answers = {"RCPT": "550 no such user"}
    result = CliRunner().invoke(app, ["test-mail", "an@mail.test"])
    assert result.exit_code == 1 and "không nhận địa chỉ này" in result.output

    monkeypatch.setattr(get_settings(), "smtp_host", "")
    result = CliRunner().invoke(app, ["test-mail", "an@mail.test"])
    assert result.exit_code == 1 and "SMTP_HOST" in result.output
