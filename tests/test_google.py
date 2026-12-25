"""Đăng nhập bằng Google, với một máy chủ giả đứng thay Google."""

import base64
import json
import time
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient

from datasteward.api.main import app
from datasteward.config import get_settings

CLIENT_ID, SECRET = "ung-dung.apps.googleusercontent.com", "bi-mat-cua-ung-dung"
CALLBACK = "/api/auth/google/callback"


@pytest.fixture
def client(conn):
    return TestClient(app, follow_redirects=False)


@pytest.fixture
def google(server, monkeypatch):
    """`server.replies` là những gì Google sẽ trả lời khi API đổi mã."""
    monkeypatch.setattr(get_settings(), "google_client_id", CLIENT_ID)
    monkeypatch.setattr(get_settings(), "google_client_secret", SECRET)
    monkeypatch.setattr("datasteward.auth.google.TOKEN_URL", server.url)
    return server


def start(client, next_path="/incidents/4"):
    """Bấm nút Google. Trả về các tham số gửi sang Google."""
    response = client.get("/api/auth/google/start", params={"next": next_path})
    assert response.status_code == 303
    target = urlsplit(response.headers["location"])
    assert target.netloc == "accounts.google.com"
    return {name: values[0] for name, values in parse_qs(target.query).items()}


def id_token(sent, **changes):
    claims = {
        "iss": "https://accounts.google.com",
        "aud": CLIENT_ID,
        "exp": time.time() + 3600,
        "nonce": sent["nonce"],
        "sub": "1088",
        "email": "An.Le@gmail.com",
        "email_verified": True,
        "name": "Lê Thu An",
    } | changes
    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip("=")
    return (200, {"id_token": f"header.{payload}.signature"})


def come_back(client, sent, **changes):
    """Google đưa trình duyệt quay về. Trả về đường dẫn mà API chuyển tới."""
    params = {"state": sent["state"], "code": "ma-cua-google"} | changes
    response = client.get(CALLBACK, params=params)
    assert response.status_code == 303
    return response.headers["location"]


def login_page(problem):
    """Có lỗi thì về trang đăng nhập, và vẫn nhớ trang người dùng định mở lúc bấm nút."""
    return f"/login?problem={problem}&next=%2Fincidents%2F4"


def sign_in(client, google, **claims):
    sent = start(client)
    google.replies.append(id_token(sent, **claims))
    return come_back(client, sent)


def me(client):
    return client.get("/api/auth/session").json()["account"]


def accounts(conn):
    conn.commit()
    return conn.execute("SELECT email, google_id FROM auth.account ORDER BY email").fetchall()


def test_button_needs_both_keys(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "google_client_id", CLIENT_ID)
    assert client.get("/api/auth/session").json()["google"] is False
    response = client.get("/api/auth/google/start", params={"next": "/incidents/4"})
    assert response.headers["location"] == login_page("google_off")


def test_first_visit_creates_an_account(client, conn, google):
    assert client.get("/api/auth/session").json()["google"] is True
    sent = start(client)
    assert sent["client_id"] == CLIENT_ID and sent["scope"] == "openid email profile"
    assert sent["redirect_uri"] == f"http://testserver{CALLBACK}"

    google.replies.append(id_token(sent))
    assert come_back(client, sent) == "/welcome?next=%2Fincidents%2F4"
    assert google.requests == [
        {
            "code": "ma-cua-google",
            "client_id": CLIENT_ID,
            "client_secret": SECRET,
            "redirect_uri": f"http://testserver{CALLBACK}",
            "grant_type": "authorization_code",
        }
    ]
    account = me(client)
    assert (account["email"], account["full_name"]) == ("an.le@gmail.com", "Lê Thu An")
    assert account["has_google"] and not account["has_password"] and account["phone"] is None


def test_next_visits_recognise_the_same_person(client, conn, google):
    sign_in(client, google)
    client.cookies.clear()
    # Người đó đã đổi email ở Google. `sub` vẫn vậy nên vẫn là tài khoản cũ.
    assert sign_in(client, google, email="ten.moi@gmail.com") == "/incidents/4"
    assert accounts(conn) == [{"email": "an.le@gmail.com", "google_id": "1088"}]


def test_google_joins_the_account_with_the_same_mailbox(client, conn, google, signed_in_as):
    client.cookies.clear()
    conn.execute("UPDATE auth.account SET email = 'an.le@gmail.com'")
    conn.commit()
    assert sign_in(client, google) == "/incidents/4"
    account = me(client)
    assert account["has_google"] and account["has_password"]
    assert accounts(conn) == [{"email": "an.le@gmail.com", "google_id": "1088"}]


def test_google_is_not_trusted_about_mailboxes_of_others(client, conn, google, signed_in_as):
    """Tài khoản Google dùng email của Yahoo: Google không biết ai đang giữ hộp thư đó."""
    client.cookies.clear()
    assert sign_in(client, google, email="an@mail.test") == login_page("google_no_match")
    assert me(client) is None
    assert accounts(conn) == [{"email": "an@mail.test", "google_id": None}]
    # Công ty dùng Google Workspace thì hộp thư đúng là do Google giữ.
    assert sign_in(client, google, email="an@mail.test", hd="mail.test") == "/incidents/4"


def test_another_google_account_cannot_take_over(client, conn, google):
    sign_in(client, google)
    client.cookies.clear()
    assert sign_in(client, google, sub="khac") == login_page("google_no_match")
    assert accounts(conn) == [{"email": "an.le@gmail.com", "google_id": "1088"}]


@pytest.mark.parametrize(
    "claims",
    [
        {"iss": "https://trang-gia.test"},
        {"aud": "ung-dung-khac"},
        {"exp": time.time() - 1},
        {"nonce": "cua-lan-khac"},
        {"nonce": None},
        {"sub": ""},
        {"email": None},
        {"email_verified": False},
        {"email_verified": "false"},
    ],
)
def test_wrong_token_is_refused(client, conn, google, claims):
    assert sign_in(client, google, **claims) == login_page("google_failed")
    assert accounts(conn) == [] and me(client) is None


def test_coming_back_without_having_left(client, conn, google):
    """Kẻ xấu gửi đường dẫn callback của họ cho nạn nhân thì cookie không khớp."""
    assert come_back(client, {"state": "cua-nguoi-khac"}) == "/login?problem=google_expired"
    sent = start(client)
    assert come_back(client, sent, state="khác") == "/login?problem=google_expired"
    # Lần sau cũng không quay lại được bằng `state` cũ, vì cookie đã bị xóa.
    assert come_back(client, sent) == "/login?problem=google_expired"
    assert google.requests == []


def test_cancelled_at_google(client, conn, google):
    sent = start(client)
    location = come_back(client, sent, code="", error="access_denied")
    assert location == login_page("google_cancelled")


@pytest.mark.parametrize(
    "reply, reason",
    [
        ((401, {"error": "invalid_client"}), "GOOGLE_CLIENT_SECRET chưa đúng"),
        ((400, {"error": "Lỗi lạ <script>"}), "HTTP 400"),
        ((200, {}), "KeyError"),
        ((200, {"id_token": "hong"}), "IndexError"),
    ],
)
def test_google_errors_go_to_the_log_without_secrets(client, conn, google, caplog, reply, reason):
    sent = start(client)
    google.replies.append(reply)
    assert come_back(client, sent) == login_page("google_failed")
    assert reason in caplog.text
    assert SECRET not in caplog.text and "ma-cua-google" not in caplog.text


@pytest.mark.parametrize(
    "next_path, expected",
    [
        ("/incidents/4?tab=1", "/incidents/4?tab=1"),
        ("", "/overview"),
        ("incidents", "/overview"),
        ("https://trang-gia.test", "/overview"),
        ("//trang-gia.test", "/overview"),
        ("/\\trang-gia.test", "/overview"),
        ("/\t/trang-gia.test", "/overview"),
    ],
)
def test_next_stays_on_this_site(client, conn, google, next_path, expected):
    sign_in(client, google)
    sent = start(client, next_path)
    google.replies.append(id_token(sent))
    assert come_back(client, sent) == expected
