"""Đăng ký bằng mã gửi qua email, đăng nhập, quên mật khẩu, trang tài khoản, và ai được ghi."""

import re
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from psycopg import errors

from datasteward.api.errors import ApiError
from datasteward.api.main import app
from datasteward.auth.codes import use_code
from datasteward.auth.mail import MailError
from datasteward.auth.passwords import hash_secret, is_easy_to_guess, matches
from datasteward.config import get_settings
from datasteward.db import connect
from datasteward.faults.inject import reset_operational_data

EMAIL, PASSWORD = "an.le@mail.test", "hai-con-meo-map"
PERSON = {
    "full_name": "Lê Thu An",
    "phone": "0901 234 567",
    "workplace": "Đại học Bách khoa",
    "job": "student",
}
SIGNUP = PERSON | {"email": EMAIL, "password": PASSWORD, "agreed": True}


@pytest.fixture
def client(conn):
    return TestClient(app)


@pytest.fixture
def mailbox(monkeypatch):
    """Thư soạn xong thì nằm lại đây, không đi tới máy chủ mail nào."""
    letters = []
    monkeypatch.setattr(get_settings(), "smtp_host", "smtp.mail.test")
    monkeypatch.setattr(get_settings(), "mail_from", "web@mail.test")
    monkeypatch.setattr(
        "datasteward.auth.mail._deliver", lambda settings, message: letters.append(message)
    )
    return letters


@pytest.fixture
def account(conn):
    """Tài khoản có sẵn, không phải đi qua các bước đăng ký."""
    conn.execute(
        "INSERT INTO auth.account (email, full_name, password_hash) VALUES (%s, 'Lê Thu An', %s)",
        (EMAIL, hash_secret(PASSWORD)),
    )
    conn.commit()


def text_of(letter):
    return letter.get_body(("plain",)).get_content()


def code_in(letter):
    return re.search(r"^\d{6}$", text_of(letter), re.MULTILINE).group()


def another(code):
    """Một mã chắc chắn khác mã đã gửi."""
    return f"{(int(code) + 1) % 1_000_000:06}"


def error_code(response):
    return response.json()["error"]["code"]


def count(conn, table):
    conn.commit()
    return conn.execute(f"SELECT count(*) AS n FROM {table}").fetchone()["n"]


def log_in(client, password=PASSWORD, email=EMAIL):
    return client.post("/api/auth/login", json={"email": email, "password": password})


def who(client):
    account = client.get("/api/auth/session").json()["account"]
    return account and account["email"]


# --- Đăng ký ---


def test_account_exists_only_after_the_right_code(client, conn, mailbox):
    sent = client.post("/api/auth/signup", json=SIGNUP | {"email": " An.Le@Mail.test "})
    assert sent.status_code == 200
    assert sent.json()["email"] == EMAIL and sent.json()["minutes"] == 10
    assert count(conn, "auth.account") == 0 and who(client) is None
    [letter] = mailbox
    code = code_in(letter)
    assert letter["To"] == EMAIL and code in letter["Subject"]
    assert code in letter.get_body(("html",)).get_content()

    wrong = {"ticket": sent.json()["ticket"], "code": another(code)}
    response = client.post("/api/auth/signup/confirm", json=wrong)
    assert response.status_code == 422 and error_code(response) == "wrong_code"
    assert "Còn 4 lần" in response.json()["error"]["message"]
    assert count(conn, "auth.account") == 0

    right = wrong | {"code": code}
    assert client.post("/api/auth/signup/confirm", json=right).status_code == 204
    account = client.get("/api/auth/session").json()["account"]
    assert {name: account[name] for name in PERSON} == PERSON | {"phone": "0901234567"}
    assert account["email"] == EMAIL and account["has_password"] and not account["has_google"]

    again = TestClient(app).post("/api/auth/signup/confirm", json=right)
    assert again.status_code == 410  # mỗi mã dùng được một lần


def test_nothing_secret_is_stored_or_returned(client, conn, mailbox):
    ticket = client.post("/api/auth/signup", json=SIGNUP).json()["ticket"]
    code = code_in(mailbox[0])
    waiting = str(conn.execute("SELECT * FROM auth.email_code").fetchone())
    assert PASSWORD not in waiting and code not in waiting

    client.post("/api/auth/signup/confirm", json={"ticket": ticket, "code": code})
    cookie = client.cookies["datasteward_session"]
    conn.commit()
    stored = str(conn.execute("SELECT * FROM auth.account, auth.session").fetchone())
    assert PASSWORD not in stored and cookie not in stored and "$argon2id$" in stored
    assert "argon2" not in client.get("/api/auth/session").text


def test_code_dies_after_five_wrong_tries(client, conn, mailbox):
    ticket = client.post("/api/auth/signup", json=SIGNUP).json()["ticket"]
    code = code_in(mailbox[0])
    for _ in range(5):
        body = {"ticket": ticket, "code": another(code)}
        assert client.post("/api/auth/signup/confirm", json=body).status_code == 422
    right = {"ticket": ticket, "code": code}
    response = client.post("/api/auth/signup/confirm", json=right)
    assert response.status_code == 410 and error_code(response) == "code_expired"

    # Xin mã mới thì làm tiếp được, không phải điền lại từ đầu.
    assert client.post("/api/auth/resend", json={"ticket": ticket}).json()["email"] == EMAIL
    assert client.post("/api/auth/signup/confirm", json=right).status_code == 422
    right["code"] = code_in(mailbox[1])
    assert client.post("/api/auth/signup/confirm", json=right).status_code == 204


def test_wrong_tries_are_counted_even_when_sent_together(client, conn, mailbox):
    """Gửi 20 mã sai cùng một lúc cũng chỉ được thử 5 lần."""
    ticket = client.post("/api/auth/signup", json=SIGNUP).json()["ticket"]
    wrong = another(code_in(mailbox[0]))

    def one_try(_):
        with connect() as conn, pytest.raises(ApiError) as caught:
            use_code(conn, ticket, wrong, "signup")
        return caught.value.code

    with ThreadPoolExecutor(10) as pool:
        answers = list(pool.map(one_try, range(20)))
    assert (answers.count("wrong_code"), answers.count("code_expired")) == (5, 15)


def test_code_expires(client, conn, mailbox):
    ticket = client.post("/api/auth/signup", json=SIGNUP).json()["ticket"]
    conn.execute("UPDATE auth.email_code SET expires_at = now() - interval '1 second'")
    conn.commit()
    body = {"ticket": ticket, "code": code_in(mailbox[0])}
    assert client.post("/api/auth/signup/confirm", json=body).status_code == 410
    assert client.post("/api/auth/resend", json={"ticket": "khong-co"}).status_code == 410


def test_signup_does_not_tell_who_has_an_account(client, conn, mailbox, account):
    """Người lạ gõ email của ai cũng thấy cùng một câu trả lời. Chỉ chủ hộp thư biết."""
    taken = client.post("/api/auth/signup", json=SIGNUP)
    free = client.post("/api/auth/signup", json=SIGNUP | {"email": "moi@mail.test"})
    assert taken.status_code == free.status_code == 200
    assert taken.json().keys() == free.json().keys()
    first, second = mailbox
    assert "đã có tài khoản" in text_of(first) and not re.search(r"\d{6}", text_of(first))
    assert code_in(second)

    body = {"ticket": taken.json()["ticket"], "code": "123456"}
    response = client.post("/api/auth/signup/confirm", json=body)
    assert error_code(response) == "wrong_code"  # y như gõ sai mã của một email mới
    assert count(conn, "auth.account") == 1


def test_two_signups_for_one_email(client, conn, mailbox):
    tickets = [client.post("/api/auth/signup", json=SIGNUP).json()["ticket"] for _ in range(2)]
    first, second = (
        client.post("/api/auth/signup/confirm", json={"ticket": ticket, "code": code_in(letter)})
        for ticket, letter in zip(tickets, mailbox, strict=True)
    )
    assert first.status_code == 204
    assert second.status_code == 409 and error_code(second) == "already_registered"
    assert count(conn, "auth.account") == 1


def test_code_for_one_purpose_does_not_work_for_another(client, conn, mailbox, account):
    ticket = client.post("/api/auth/password/forgot", json={"email": EMAIL}).json()["ticket"]
    body = {"ticket": ticket, "code": code_in(mailbox[0])}
    assert client.post("/api/auth/signup/confirm", json=body).status_code == 422


def test_one_address_gets_at_most_five_mails_an_hour(client, conn, mailbox):
    for _ in range(5):
        assert client.post("/api/auth/signup", json=SIGNUP).status_code == 200
    response = client.post("/api/auth/signup", json=SIGNUP)
    assert response.status_code == 429 and error_code(response) == "too_many_mails"
    assert len(mailbox) == 5
    assert client.post("/api/auth/password/forgot", json={"email": EMAIL}).status_code == 429
    other = client.post("/api/auth/signup", json=SIGNUP | {"email": "khac@mail.test"})
    assert other.status_code == 200


def test_whole_server_has_a_daily_mail_limit(client, conn, mailbox):
    conn.execute(
        "INSERT INTO auth.attempt (kind, email)"
        " SELECT 'mail_sent', n || '@mail.test' FROM generate_series(1, 300) AS n"
    )
    conn.commit()
    assert client.post("/api/auth/signup", json=SIGNUP).status_code == 429
    assert mailbox == []


def test_failed_mail_leaves_nothing_behind(client, conn, mailbox, monkeypatch):
    def refuse(settings, message):
        raise MailError("máy chủ mail từ chối SMTP_USER hoặc SMTP_PASSWORD")

    monkeypatch.setattr("datasteward.auth.mail._deliver", refuse)
    response = client.post("/api/auth/signup", json=SIGNUP)
    assert response.status_code == 502 and error_code(response) == "mail_failed"
    assert "SMTP_PASSWORD" in response.json()["error"]["message"]
    assert count(conn, "auth.email_code") == count(conn, "auth.attempt") == 0


def test_abandoned_signups_are_deleted(client, conn, mailbox):
    client.post("/api/auth/signup", json=SIGNUP)
    conn.execute("UPDATE auth.email_code SET expires_at = now() - interval '61 minutes'")
    conn.commit()
    client.post("/api/auth/password/forgot", json={"email": "khac@mail.test"})
    rows = conn.execute("SELECT email FROM auth.email_code").fetchall()
    assert rows == [{"email": "khac@mail.test"}]


@pytest.mark.parametrize(
    "change",
    [
        {"email": "khong-phai-email"},
        {"email": "a,nguoi-khac@mail.test"},
        {"email": "a@mail.test\nBcc: b@mail.test"},
        {"email": f"{'a' * 250}@mail.test"},
        {"full_name": " A "},
        {"phone": "không có"},
        {"phone": "0901"},
        {"workplace": "   "},
        {"job": "boss"},
        {"password": "ngan"},
        {"password": "a" * 129},
        {"agreed": False},
    ],
)
def test_bad_signup_is_refused(client, mailbox, change):
    assert client.post("/api/auth/signup", json=SIGNUP | change).status_code == 422
    assert mailbox == []


@pytest.mark.parametrize(
    "password, easy",
    [
        ("12345678", True),
        ("MatKhau123", True),
        ("aaaaaaaaaa", True),
        ("an.le2026", True),  # email kèm vài số
        (PASSWORD, False),
        ("Tháng Chín trời mưa", False),
    ],
)
def test_easy_passwords(client, mailbox, password, easy):
    assert is_easy_to_guess(password, EMAIL) is easy
    response = client.post("/api/auth/signup", json=SIGNUP | {"password": password})
    assert response.status_code == (422 if easy else 200)
    assert not easy or error_code(response) == "easy_password"


def test_password_typed_on_another_keyboard_still_matches():
    """Máy Mac có thể ghi "ế" thành hai ký tự: "ê" rồi tới dấu sắc."""
    assert matches("ti\u00ea\u0301ng Vi\u1ec7t", hash_secret("ti\u1ebfng Vi\u1ec7t"))


# --- Đăng nhập, đăng xuất ---


def test_log_in_then_out(client, conn, account):
    assert who(client) is None
    response = log_in(client, email="AN.LE@mail.test")
    assert response.status_code == 204 and who(client) == EMAIL
    cookie = response.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=lax" in cookie and "Secure" not in cookie

    stolen = dict(client.cookies)
    assert client.post("/api/auth/logout").status_code == 204
    assert who(client) is None
    assert who(TestClient(app, cookies=stolen)) is None  # máy chủ cũng quên, không chỉ xóa cookie


def test_cookie_needs_https_when_the_site_uses_it(client, account, monkeypatch):
    monkeypatch.setattr(get_settings(), "web_url", "https://datasteward.example")
    assert "Secure" in log_in(client).headers["set-cookie"]


def test_each_login_gets_a_new_session(client, conn, account):
    log_in(client)
    first = client.cookies["datasteward_session"]
    log_in(client)
    assert client.cookies["datasteward_session"] != first
    assert count(conn, "auth.session") == 1  # phiên cũ của trình duyệt này không còn dùng được


def test_wrong_email_and_wrong_password_look_the_same(client, account):
    wrong_password = log_in(client, password="khong-dung")
    wrong_email = log_in(client, email="ai-do@mail.test")
    assert wrong_password.status_code == wrong_email.status_code == 401
    assert wrong_password.json() == wrong_email.json()


def test_five_wrong_passwords_lock_that_email(client, conn, mailbox, account):
    for _ in range(5):
        assert log_in(client, password="khong-dung").status_code == 401
    response = log_in(client)
    assert response.status_code == 429 and error_code(response) == "too_many_tries"
    assert log_in(client, email="khac@mail.test").status_code == 401  # email khác không bị khóa

    # Chủ hộp thư không phải ngồi đợi: đặt lại mật khẩu là vào được.
    ticket = client.post("/api/auth/password/forgot", json={"email": EMAIL}).json()["ticket"]
    body = {"ticket": ticket, "code": code_in(mailbox[0]), "password": "ba-con-vit-troi"}
    assert client.post("/api/auth/password/reset", json=body).status_code == 204
    assert log_in(client, password="ba-con-vit-troi").status_code == 204


def test_lock_ends_after_fifteen_minutes(client, conn, account):
    for _ in range(5):
        log_in(client, password="khong-dung")
    conn.execute("UPDATE auth.attempt SET at = at - interval '15 minutes'")
    conn.commit()
    assert log_in(client).status_code == 204
    assert count(conn, "auth.attempt") == 0  # vào được rồi thì đếm lại từ đầu


@pytest.mark.parametrize(
    "change", ["expires_at = now()", "last_used_at = now() - interval '7 days'"]
)
def test_old_session_stops_working(client, conn, account, change):
    log_in(client)
    conn.execute(f"UPDATE auth.session SET {change}")
    conn.commit()
    assert who(client) is None


def test_using_the_site_keeps_the_session_alive(client, conn, account):
    log_in(client)
    conn.execute("UPDATE auth.session SET last_used_at = now() - interval '6 days'")
    conn.commit()
    assert who(client) == EMAIL
    conn.commit()
    row = conn.execute("SELECT now() - last_used_at < '1 minute' AS ok FROM auth.session")
    assert row.fetchone()["ok"]


# --- Quên mật khẩu ---


def test_reset_password(client, conn, mailbox, account):
    log_in(client)
    other = TestClient(app)
    ticket = other.post("/api/auth/password/forgot", json={"email": EMAIL}).json()["ticket"]
    body = {"ticket": ticket, "code": code_in(mailbox[0]), "password": "12345678"}
    response = other.post("/api/auth/password/reset", json=body)
    assert response.status_code == 422 and error_code(response) == "easy_password"

    body["password"] = "ba-con-vit-troi"  # chọn lại mật khẩu, vẫn dùng mã đó
    assert other.post("/api/auth/password/reset", json=body).status_code == 204
    assert who(other) is None  # đổi xong phải tự đăng nhập
    assert who(client) is None  # máy đang vào bằng mật khẩu cũ bị đăng xuất
    assert log_in(other).status_code == 401
    assert log_in(other, password="ba-con-vit-troi").status_code == 204
    assert "vừa được đổi" in text_of(mailbox[1])


def test_forgot_does_not_tell_who_has_an_account(client, conn, mailbox, account):
    known = client.post("/api/auth/password/forgot", json={"email": EMAIL})
    unknown = client.post("/api/auth/password/forgot", json={"email": "la@mail.test"})
    assert known.status_code == unknown.status_code == 200
    assert known.json().keys() == unknown.json().keys()
    assert "chưa có tài khoản" in text_of(mailbox[1])
    body = {"ticket": unknown.json()["ticket"], "code": "123456", "password": "ba-con-vit-troi"}
    assert error_code(client.post("/api/auth/password/reset", json=body)) == "wrong_code"


# --- Trang tài khoản ---


def test_change_password_signs_out_other_devices(client, conn, mailbox, account):
    other = TestClient(app)
    log_in(client)
    log_in(other)
    body = {"current": "khong-dung", "new": "ba-con-vit-troi"}
    response = client.put("/api/auth/me/password", json=body)
    assert response.status_code == 403 and error_code(response) == "wrong_password"
    assert who(other) == EMAIL

    body["current"] = PASSWORD
    assert client.put("/api/auth/me/password", json=body).status_code == 204
    assert who(client) == EMAIL and who(other) is None
    assert log_in(other).status_code == 401
    assert "vừa được đổi" in text_of(mailbox[0])


def test_failed_notice_does_not_undo_the_new_password(client, mailbox, account, monkeypatch):
    def refuse(settings, message):
        raise MailError("mất mạng")

    log_in(client)
    monkeypatch.setattr("datasteward.auth.mail._deliver", refuse)
    body = {"current": PASSWORD, "new": "ba-con-vit-troi"}
    assert client.put("/api/auth/me/password", json=body).status_code == 204
    assert log_in(TestClient(app), password="ba-con-vit-troi").status_code == 204


def test_update_profile(client, account):
    log_in(client)
    assert client.patch("/api/auth/me", json=PERSON | {"full_name": "  "}).status_code == 422
    assert client.patch("/api/auth/me", json=PERSON | {"full_name": "An Lê"}).status_code == 204
    account = client.get("/api/auth/session").json()["account"]
    assert (account["full_name"], account["job"]) == ("An Lê", "student")


def test_incident_mails_are_off_until_asked_for(client, conn, signed_in_as):
    client.cookies.set("datasteward_session", "token")
    assert client.get("/api/auth/session").json()["account"]["alert_email"] is False
    for enabled in (True, False):
        assert client.put("/api/auth/me/alert-email", json={"enabled": enabled}).status_code == 204
        assert client.get("/api/auth/session").json()["account"]["alert_email"] is enabled
    client.cookies.clear()
    response = client.put("/api/auth/me/alert-email", json={"enabled": True})
    assert response.status_code == 401


def test_devices(client, conn, account):
    other = TestClient(app, headers={"User-Agent": "Điện thoại".encode()})
    log_in(client)
    log_in(other)
    mine, theirs = client.get("/api/auth/sessions").json()
    assert mine["is_current"] and not theirs["is_current"]
    assert client.delete(f"/api/auth/sessions/{theirs['session_id']}").status_code == 204
    assert who(other) is None and who(client) == EMAIL


def test_nobody_signs_out_someone_else(client, conn, signed_in_as, account):
    victim = TestClient(app)
    log_in(victim)
    [session] = victim.get("/api/auth/sessions").json()
    client.delete(f"/api/auth/sessions/{session['session_id']}")
    assert who(victim) == EMAIL


def test_delete_account_keeps_the_work_without_the_name(client, conn, account):
    log_in(client)
    conn.execute(
        """INSERT INTO ops.incident
               (business_date, title, status, resolved_at, resolved_by, resolution_note)
           SELECT '2026-10-01', 'x', 'resolved', now(), account_id, 'xả kho' FROM auth.account"""
    )
    conn.commit()
    assert client.get("/api/incidents/1").json()["resolved_by"] == "Lê Thu An"

    response = client.post("/api/auth/me/delete", json={"confirm": "khong-dung"})
    assert response.status_code == 403 and who(client) == EMAIL
    assert client.post("/api/auth/me/delete", json={"confirm": PASSWORD}).status_code == 204
    assert who(client) is None and count(conn, "auth.account") == count(conn, "auth.session") == 0
    incident = client.get("/api/incidents/1").json()
    assert (incident["resolved_by"], incident["resolution_note"]) == (None, "xả kho")
    assert log_in(client).status_code == 401


def test_delete_account_leaves_the_email_nowhere(client, conn, mailbox, account):
    client.post("/api/auth/password/forgot", json={"email": EMAIL})
    log_in(client, "khong-dung-dau")
    log_in(client)
    assert client.post("/api/auth/me/delete", json={"confirm": PASSWORD}).status_code == 204
    # Quét cả schema, để sau này thêm bảng có email mà quên xóa thì test này báo.
    tables = conn.execute("SELECT tablename FROM pg_tables WHERE schemaname = 'auth'").fetchall()
    left = [conn.execute(f"SELECT * FROM auth.{table['tablename']}").fetchall() for table in tables]
    assert len(tables) == 4 and EMAIL not in str(left)
    assert count(conn, "auth.attempt WHERE kind = 'mail_sent'") == 1  # vẫn tính vào số thư hôm nay


def test_account_without_password_confirms_with_its_email(client, conn, signed_in_as):
    conn.execute("UPDATE auth.account SET password_hash = NULL, google_id = '1'")
    conn.commit()
    assert client.post("/api/auth/me/delete", json={"confirm": "khac@x.vn"}).status_code == 422
    assert client.post("/api/auth/me/delete", json={"confirm": "AN@mail.test"}).status_code == 204
    assert count(conn, "auth.account") == 0


def test_database_refuses_an_account_nobody_can_open(conn):
    with pytest.raises(errors.CheckViolation):
        conn.execute("INSERT INTO auth.account (email, full_name) VALUES ('a@b.vn', 'x')")


def test_accounts_survive_a_new_demo(conn, account):
    """`demo` và `inject` xóa dữ liệu bán hàng để dựng lại, không được xóa tài khoản."""
    reset_operational_data(conn)
    assert count(conn, "auth.account") == 1


# --- Ai được làm gì ---


WRITES = [
    ("POST", "/api/incidents/1/investigations", None),
    ("PUT", "/api/investigations/1/review", {"verdict": "confirmed"}),
    ("PUT", "/api/incidents/1/resolution", {"note": "x"}),
    ("PATCH", "/api/auth/me", PERSON),
    ("PUT", "/api/auth/me/password", {"current": "x", "new": "ba-con-vit-troi"}),
    ("POST", "/api/auth/me/delete", {"confirm": "x"}),
    ("DELETE", "/api/auth/sessions/1", None),
]


@pytest.fixture
def finished_investigation(conn):
    conn.execute(
        "INSERT INTO ops.incident (business_date, title, status)"
        " VALUES ('2026-10-01', 'x', 'awaiting_review')"
    )
    conn.execute(
        "INSERT INTO ops.investigation (incident_id, status, model, prompt_version)"
        " VALUES (1, 'done', 'm', 'v')"
    )
    conn.commit()


@pytest.mark.parametrize("method, url, body", WRITES)
def test_writing_needs_an_account(client, conn, finished_investigation, method, url, body):
    response = client.request(method, url, json=body)
    assert response.status_code == 401 and error_code(response) == "sign_in_required"
    assert client.get("/api/incidents/1").json()["status"] == "awaiting_review"  # xem thì tự do


def test_who_did_it_is_recorded(client, conn, finished_investigation, signed_in_as):
    assert client.get("/api/investigations/1").json()["started_by"] is None  # chạy bằng lệnh
    review = client.put("/api/investigations/1/review", json={"verdict": "rejected"}).json()
    assert review["reviewed_by"] == "Lê Thu An"

    started = client.post("/api/incidents/1/investigations").json()["investigation_id"]
    assert client.get(f"/api/investigations/{started}").json()["started_by"] == "Lê Thu An"
    assert client.get("/api/investigations/1").json()["review"]["reviewed_by"] == "Lê Thu An"
    assert client.put("/api/incidents/1/resolution", json={"note": "x"}).status_code == 200
    assert client.get("/api/incidents/1").json()["resolved_by"] == "Lê Thu An"


@pytest.mark.parametrize(
    "headers, allowed",
    [
        ({}, True),  # không phải trình duyệt, ví dụ curl
        ({"Sec-Fetch-Site": "same-origin"}, True),
        ({"Sec-Fetch-Site": "same-site"}, False),  # một cổng khác của localhost
        ({"Sec-Fetch-Site": "cross-site"}, False),
        ({"Origin": "http://testserver"}, True),
        ({"Origin": "http://testserver:9999"}, False),
        ({"Origin": "http://trang-la.test"}, False),
        ({"Origin": "null"}, False),
    ],
)
def test_other_sites_cannot_write_with_my_cookie(client, conn, signed_in_as, headers, allowed):
    response = client.patch("/api/auth/me", json=PERSON, headers=headers)
    assert response.status_code == (204 if allowed else 403)
    assert allowed or error_code(response) == "other_site"
    assert client.get("/api/auth/session", headers=headers).status_code == 200


def test_replay_mode_has_no_accounts(client, conn, mailbox, signed_in_as, monkeypatch):
    monkeypatch.setattr(get_settings(), "google_client_id", "x")
    monkeypatch.setattr(get_settings(), "google_client_secret", "x")
    monkeypatch.setattr(get_settings(), "replay_mode", True)
    session = client.get("/api/auth/session").json()
    assert session["account"] is None and session["google"] is False
    assert error_code(client.post("/api/auth/signup", json=SIGNUP)) == "replay_mode"
    assert client.get("/api/auth/sessions").status_code == 401
    assert mailbox == []
