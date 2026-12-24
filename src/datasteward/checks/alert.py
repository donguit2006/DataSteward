"""Báo ra ngoài khi có sự cố mới, qua một webhook nhận tin kiểu Slack: {"text": "..."}.

Chỉ pipeline thật gọi tới đây (Dagster, lệnh `check` và `backfill`). `demo`, `inject` và phần đánh
giá cố ý cấy lỗi nên không báo.
"""

import html
import json
import time
import urllib.error
import urllib.request
from http.client import HTTPException

from datasteward.checks.runner import CheckRun
from datasteward.config import get_settings

ATTEMPTS = 3
TIMEOUT_SECONDS = 10
# Discord chỉ nhận tối đa 2.000 ký tự. Tin chỉ cần đủ để biết nên mở trang nào.
MAX_INCIDENTS = 4
MAX_FAILURES = 3


class AlertError(Exception):
    """Không gửi được. Nội dung lỗi không chứa địa chỉ webhook, vì địa chỉ đó là bí mật."""


def send_alerts(check_runs: list[CheckRun]) -> int:
    """Gửi một tin cho mọi sự cố mới trong lần chạy. Trả về số sự cố đã báo.

    Gọi sau khi đã commit, để không báo một sự cố chưa có trong database.
    """
    new = [run for run in check_runs if run.alerts_changed]
    if not new or not get_settings().alert_webhook_url:
        return 0
    post_message(format_message(new))
    return len(new)


def format_message(check_runs: list[CheckRun]) -> str:
    blocks = []
    for run in check_runs[:MAX_INCIDENTS]:
        lines = [
            f"Sự cố #{run.incident_id} ngày {run.business_date:%d/%m/%Y}:"
            f" {len(run.failures)} cảnh báo"
        ]
        for failure in run.failures[:MAX_FAILURES]:
            observed = "không có" if failure.observed_value is None else failure.observed_value
            lines.append(
                f"- {failure.check_name} {failure.table_name}: {observed} (cần {failure.expected})"
            )
        if len(run.failures) > MAX_FAILURES:
            lines.append(f"- và {len(run.failures) - MAX_FAILURES} cảnh báo khác")
        lines.append(f"{get_settings().web_url.rstrip('/')}/incidents/{run.incident_id}")
        blocks.append("\n".join(lines))
    if len(check_runs) > MAX_INCIDENTS:
        blocks.append(f"Và {len(check_runs) - MAX_INCIDENTS} sự cố khác.")
    return "\n\n".join(blocks)


def post_message(text: str) -> None:
    url = get_settings().alert_webhook_url
    if not url.startswith(("https://", "http://")):
        raise AlertError("ALERT_WEBHOOK_URL phải bắt đầu bằng https://")
    # Slack coi <, > và & là ký tự điều khiển nên phải đổi sang dạng &lt;
    body = json.dumps({"text": html.escape(text, quote=False)}).encode()
    reason = ""
    for attempt in range(ATTEMPTS):
        if attempt:
            time.sleep(2 * attempt)
        try:
            request = urllib.request.Request(
                url, body, {"Content-Type": "application/json", "User-Agent": "datasteward"}
            )
            with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS):
                return
        except urllib.error.HTTPError as error:
            reason = f"máy chủ trả mã {error.code}"
            if error.code < 500 and error.code != 429:
                break  # sai địa chỉ hoặc sai nội dung, thử lại cũng vậy
        except (OSError, HTTPException, ValueError) as error:
            # Chỉ lấy tên loại lỗi: nội dung của vài loại có kèm nguyên địa chỉ.
            cause = getattr(error, "reason", None)
            reason = type(cause if isinstance(cause, Exception) else error).__name__
    raise AlertError(reason)
