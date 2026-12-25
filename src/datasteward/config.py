"""Cấu hình đọc từ biến môi trường hoặc file .env."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    # extra="ignore": .env còn chứa biến dành riêng cho docker compose
    model_config = SettingsConfigDict(env_file=PROJECT_ROOT / ".env", extra="ignore")

    database_url: str
    agent_database_url: str

    llm_provider: str = "anthropic"
    llm_model: str = ""
    llm_api_key: str = ""
    llm_base_url: str = ""
    llm_reasoning_effort: str = ""  # chỉ dùng khi llm_provider = openai
    scripted_delay_seconds: float = 1.0  # chỉ dùng khi llm_provider = scripted

    agent_max_steps: int = 15
    agent_max_tokens: int = 100_000

    replay_mode: bool = False

    alert_webhook_url: str = ""  # để trống thì không gửi cảnh báo
    web_url: str = "http://localhost:18080"  # để đặt đường dẫn vào tin cảnh báo

    smtp_host: str = ""  # để trống thì thư chỉ ghi ra log của API
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    mail_from: str = ""  # để trống thì gửi từ smtp_user

    google_client_id: str = ""  # để trống thì không có nút đăng nhập bằng Google
    google_client_secret: str = ""

    source_dir: Path = PROJECT_ROOT / "data" / "source"  # hệ thống bán hàng để file ở đây
    incoming_dir: Path = PROJECT_ROOT / "data" / "incoming"  # bản pipeline đã nhận về
    archive_dir: Path = PROJECT_ROOT / "data" / "archive"  # các bản đã nhận rồi bị thay
    dbt_dir: Path = PROJECT_ROOT / "dbt"


@lru_cache
def get_settings() -> Settings:
    return Settings()
