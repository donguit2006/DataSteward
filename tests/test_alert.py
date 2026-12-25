"""Cảnh báo ra ngoài khi có sự cố mới, gửi tới một máy chủ HTTP giả chạy trong test."""

from datetime import date, timedelta

import pytest
from dagster._core.storage.tags import (
    ASSET_PARTITION_RANGE_END_TAG,
    ASSET_PARTITION_RANGE_START_TAG,
)
from typer.testing import CliRunner

from datasteward.auth.mail import MailError
from datasteward.checks.alert import AlertError, format_message, post_message
from datasteward.checks.rules import CheckOutcome
from datasteward.checks.runner import CheckRun
from datasteward.cli import app
from datasteward.config import get_settings
from datasteward.db import connect
from datasteward.dbt_runner import BuildResult, build
from datasteward.faults.inject import prepare_scenario
from datasteward.faults.scenarios import get_scenario
from datasteward.generator.sales import COLUMNS, generate_days, write_csv, write_day
from datasteward.ingestion.loader import load_day, load_file
from datasteward.orchestration.definitions import defs
from datasteward.pipeline import record_step, start_run

START = date(2026, 10, 1)
OK = (200, {})


@pytest.fixture(scope="module", autouse=True)
def staging_views(test_database):
    build()


@pytest.fixture
def webhook(server, monkeypatch):
    monkeypatch.setattr(get_settings(), "alert_webhook_url", f"{server.url}/bi-mat")
    monkeypatch.setattr("datasteward.checks.alert.time.sleep", lambda seconds: None)
    return server


@pytest.fixture
def one_day(conn, tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "incoming_dir", tmp_path)
    write_day(next(generate_days(42, START, 1)), tmp_path)
    load_day(conn, tmp_path, START)
    conn.commit()


def check(days=1):
    return CliRunner().invoke(app, ["check", "--start", str(START), "--days", str(days)])


def load_again(conn, tmp_path, table):
    load_file(conn, tmp_path, table, START, force=True)
    conn.commit()


def test_only_new_or_changed_alerts_are_sent(conn, tmp_path, webhook, one_day):
    webhook.replies = [OK, OK]
    assert "cảnh báo" not in check().output  # dữ liệu sạch thì im lặng
    assert webhook.requests == []

    load_again(conn, tmp_path, "orders")
    assert "Đã gửi cảnh báo cho 1 sự cố mới" in check().output
    [message] = webhook.requests
    incident_id = conn.execute("SELECT incident_id FROM ops.incident").fetchone()["incident_id"]
    conn.commit()
    assert f"Sự cố #{incident_id} ngày 01/10/2026: 1 cảnh báo" in message["text"]
    assert "- unique_order_id staging.stg_orders: " in message["text"]
    assert message["text"].endswith(f"http://localhost:18080/incidents/{incident_id}")

    check()
    assert len(webhook.requests) == 1  # chạy lại, cảnh báo như cũ thì không gửi lần nữa

    day = next(generate_days(42, START, 1))
    payments = [row | {"amount": ""} for row in day.tables["payments"]]
    write_csv(tmp_path / str(START) / "payments.csv", COLUMNS["payments"], payments)
    load_again(conn, tmp_path, "payments")
    check()
    assert len(webhook.requests) == 2  # thêm một loại lỗi thì báo lại
    assert "2 cảnh báo" in webhook.requests[1]["text"]


def test_alert_is_sent_after_commit(conn, tmp_path, webhook, one_day, monkeypatch):
    seen = []

    def count_incidents(text):
        with connect() as other:
            seen.append(other.execute("SELECT count(*) AS n FROM ops.incident").fetchone()["n"])

    monkeypatch.setattr("datasteward.checks.alert.post_message", count_incidents)
    load_again(conn, tmp_path, "orders")
    check()
    assert seen == [1]


def test_broken_webhook_does_not_hide_the_incident(conn, tmp_path, webhook, one_day):
    webhook.replies = [(404, {})]
    load_again(conn, tmp_path, "orders")
    result = check()
    assert result.exit_code == 0
    assert "Không gửi được cảnh báo: máy chủ trả mã 404" in result.output
    assert "bi-mat" not in result.output
    assert conn.execute("SELECT status FROM ops.incident").fetchall() == [{"status": "open"}]


@pytest.fixture
def mailbox(conn, monkeypatch):
    """Hai người bật nhận thư, một người không. Thư soạn xong thì nằm lại đây."""
    letters = []
    monkeypatch.setattr(get_settings(), "smtp_host", "smtp.mail.test")
    monkeypatch.setattr(get_settings(), "mail_from", "web@mail.test")
    monkeypatch.setattr(
        "datasteward.auth.mail._deliver", lambda settings, message: letters.append(message)
    )
    for name, wants_mail in [("an", True), ("binh", False), ("chi", True)]:
        conn.execute(
            """INSERT INTO auth.account (email, full_name, password_hash, alert_email)
               VALUES (%s, 'x', 'x', %s)""",
            (f"{name}@mail.test", wants_mail),
        )
    conn.commit()
    return letters


def test_accounts_that_asked_get_a_mail(conn, tmp_path, one_day, mailbox):
    load_again(conn, tmp_path, "orders")
    assert "Đã gửi cảnh báo cho 1 sự cố mới" in check().output  # không cần có webhook
    assert [letter["To"] for letter in mailbox] == ["an@mail.test", "chi@mail.test"]
    assert mailbox[0]["Subject"] == "Dữ liệu ngày 01/10/2026 có 1 cảnh báo"
    text = mailbox[0].get_body(("plain",)).get_content()
    assert "unique_order_id" in text and "http://localhost:18080/incidents/" in text
    assert "Tài khoản" in text  # nói rõ tắt ở đâu
    check()
    assert len(mailbox) == 2  # cảnh báo như cũ thì không gửi lại


def test_one_broken_address_does_not_stop_the_others(
    conn, tmp_path, webhook, one_day, mailbox, monkeypatch
):
    def deliver(settings, message):
        if message["To"] == "an@mail.test":
            raise MailError("máy chủ mail không nhận địa chỉ này")
        mailbox.append(message)

    monkeypatch.setattr("datasteward.auth.mail._deliver", deliver)
    webhook.replies = [(404, {})]
    load_again(conn, tmp_path, "orders")
    output = check().output
    assert [letter["To"] for letter in mailbox] == ["chi@mail.test"]
    assert "máy chủ trả mã 404; máy chủ mail không nhận địa chỉ này" in output


@pytest.mark.parametrize(("source", "told"), [("schedule", 1), ("dagster", 1), ("web", 0)])
def test_broken_pipeline_is_reported_when_nobody_is_watching(conn, webhook, source, told):
    """Dữ liệu sai thì có sự cố để báo. Chính pipeline hỏng thì trước đây không ai biết."""
    webhook.replies = [OK]
    run_id = start_run(conn, source, START, START)
    conn.commit()
    with pytest.raises(RuntimeError), record_step(run_id, "transform"):
        raise RuntimeError("dbt hết bộ nhớ")
    assert len(webhook.requests) == told
    if told:
        text = webhook.requests[0]["text"]
        assert text.startswith("Pipeline hỏng ở bước dựng bảng, ngày 01/10/2026")
        assert "dbt hết bộ nhớ" in text and text.endswith(f"http://localhost:18080/runs/{run_id}")


def test_failing_to_report_keeps_the_real_error(conn, webhook, caplog):
    webhook.replies = [(404, {})]
    run_id = start_run(conn, "schedule", START, START)
    conn.commit()
    with pytest.raises(RuntimeError, match="lỗi thật"), record_step(run_id, "ingest"):
        raise RuntimeError("lỗi thật")
    assert "Không báo được là pipeline hỏng: máy chủ trả mã 404" in caplog.text


def test_simulated_faults_are_not_sent(conn, tmp_path, webhook):
    assert prepare_scenario(conn, get_scenario("s01"), tmp_path, build_models=False)
    conn.commit()
    assert webhook.requests == []


@pytest.mark.parametrize("webhook_works", [True, False])
def test_dagster_backfill_sends_one_message(conn, tmp_path, webhook, monkeypatch, webhook_works):
    monkeypatch.setattr(get_settings(), "incoming_dir", tmp_path)
    monkeypatch.setattr(
        "datasteward.orchestration.definitions.build", lambda *days: BuildResult("", 0, 0)
    )
    webhook.replies = [OK if webhook_works else (404, {})]
    write_day(next(generate_days(42, START, 1)), tmp_path)  # ngày 02 và 03 không có file
    result = defs.resolve_job_def("daily_pipeline").execute_in_process(
        tags={
            ASSET_PARTITION_RANGE_START_TAG: "2026-10-01",
            ASSET_PARTITION_RANGE_END_TAG: "2026-10-03",
        }
    )
    assert result.success  # không gửi được tin cũng không làm hỏng run
    [message] = webhook.requests
    assert message["text"].count("Sự cố #") == 2
    assert "01/10/2026" not in message["text"]
    # Dagster ghi một sự kiện cho mỗi ngày, cùng metadata của cả lần chạy.
    alerted = {
        event.materialization.metadata["alerted_incidents"].value
        for event in result.get_asset_materialization_events()
        if event.asset_key.path[-1] == "quality_checks"
    }
    assert alerted == {2 if webhook_works else 0}


@pytest.mark.parametrize(
    ("statuses", "error"),
    [
        ([500, 429, 200], None),
        ([500, 500, 503], "máy chủ trả mã 503"),
        ([403], "máy chủ trả mã 403"),  # thử lại vô ích nên chỉ gửi một lần
    ],
)
def test_retry_only_when_it_can_help(webhook, statuses, error):
    webhook.replies = [(status, {}) for status in statuses]
    if error:
        with pytest.raises(AlertError, match=error):
            post_message("tin")
    else:
        post_message("tin")
    assert len(webhook.requests) == len(statuses)


@pytest.mark.parametrize(
    "url",
    [
        "hooks.example.test/bi-mat",
        "file:///bi-mat",
        "http://127.0.0.1:1/bi-mat",
        "http://127.0.0.1:1/bi-mat co khoang trang",
        "http://[bi-mat",
    ],
)
def test_error_never_contains_the_webhook_address(monkeypatch, url):
    monkeypatch.setattr(get_settings(), "alert_webhook_url", url)
    monkeypatch.setattr("datasteward.checks.alert.time.sleep", lambda seconds: None)
    with pytest.raises(AlertError) as caught:
        post_message("tin")
    assert "bi-mat" not in str(caught.value)
    assert caught.value.__context__ is None  # traceback cũng không kéo theo lỗi gốc


def test_long_message_is_shortened(webhook):
    failure = CheckOutcome(
        "avg_amount_daily", "staging.stg_order_items", False, 123456.78, "x" * 60
    )
    runs = [
        CheckRun("run", START + timedelta(days=n), [failure] * 17, 1000 + n, None, True)
        for n in range(30)
    ]
    text = format_message(runs)
    assert len(text) < 2000  # giới hạn của Discord
    assert "- và 14 cảnh báo khác" in text and text.endswith("Và 26 sự cố khác.")


def test_control_characters_are_escaped(webhook):
    webhook.replies = [OK]
    post_message("<!channel> a & b")
    assert webhook.requests == [{"text": "&lt;!channel&gt; a &amp; b"}]


def test_test_alert_command(webhook, monkeypatch):
    webhook.replies = [OK, (404, {})]
    runner = CliRunner()
    assert runner.invoke(app, ["test-alert"]).exit_code == 0
    assert "Tin thử từ DataSteward" in webhook.requests[0]["text"]
    assert runner.invoke(app, ["test-alert"]).exit_code == 1
    monkeypatch.setattr(get_settings(), "alert_webhook_url", "")
    result = runner.invoke(app, ["test-alert"])
    assert result.exit_code == 1 and "chưa khai báo ALERT_WEBHOOK_URL" in result.output
