"""Giao tiếp với LLM qua một interface duy nhất.

Vòng lặp agent chỉ biết các class trung lập ở đây. Đổi nhà cung cấp bằng `LLM_PROVIDER`.
Mỗi nhà cung cấp đánh dấu nội dung trả lời theo cách riêng, nên câu trả lời của trợ lý được
giữ nguyên bản ở `raw` và gửi lại y hệt: có model yêu cầu các khối suy luận không bị sửa.
"""

import json
from dataclasses import dataclass, field
from typing import Any, Protocol

from datasteward.config import Settings

MAX_OUTPUT_TOKENS = 16_000
DEFAULT_ANTHROPIC_MODEL = "claude-opus-5-5"


class LLMError(Exception):
    """Gọi LLM thất bại hoặc câu trả lời không dùng được. Lần điều tra sẽ là `failed`."""


@dataclass
class ToolSpec:
    name: str
    description: str
    schema: dict[str, Any]


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: dict[str, Any]


@dataclass
class UserMessage:
    text: str


@dataclass
class ToolResultMessage:
    call_id: str
    content: str
    is_error: bool = False


@dataclass
class LLMResponse:
    """Câu trả lời của LLM, cũng là tin nhắn của trợ lý khi gửi lại lịch sử."""

    text: str
    tool_calls: list[ToolCall]
    input_tokens: int  # gồm cả phần đọc từ cache
    output_tokens: int
    cache_read_tokens: int = 0  # phần lịch sử được đọc lại từ cache, giá rẻ hơn nhiều
    raw: Any = field(default=None, repr=False)


Message = UserMessage | ToolResultMessage | LLMResponse


class LLMClient(Protocol):
    model: str  # tên lưu cùng kết quả, gồm cả mức suy luận nếu có

    def complete(
        self, system: str, messages: list[Message], tools: list[ToolSpec]
    ) -> LLMResponse: ...


class AnthropicClient:
    def __init__(self, model: str, api_key: str, base_url: str) -> None:
        import anthropic

        self.model = model or DEFAULT_ANTHROPIC_MODEL
        # Chỉ định rõ base_url để biến ANTHROPIC_BASE_URL của máy không đổi hướng request.
        self._client = anthropic.Anthropic(
            api_key=api_key, base_url=base_url or "https://api.anthropic.com"
        )

    def complete(self, system: str, messages: list[Message], tools: list[ToolSpec]) -> LLMResponse:
        import anthropic

        options: dict[str, Any] = {}
        if tools:
            options["tools"] = [
                {
                    "name": tool.name,
                    "description": tool.description,
                    "input_schema": tool.schema,
                    "strict": True,
                }
                for tool in tools
            ]
            # Không ép gọi công cụ (any/tool): các model mới trả lỗi 400. Vòng lặp tự nhắc
            # khi LLM trả lời mà không gọi công cụ.
            options["tool_choice"] = {"type": "auto", "disable_parallel_tool_use": True}
        try:
            response = self._client.messages.create(
                model=self.model,
                max_tokens=MAX_OUTPUT_TOKENS,
                system=system,
                messages=[self._to_api(message) for message in messages],
                cache_control={"type": "ephemeral"},  # các bước sau đọc lại lịch sử từ cache
                **options,
            )
        except anthropic.APIError as error:
            raise LLMError(f"Anthropic API: {error}") from error
        if response.stop_reason in ("max_tokens", "refusal"):
            raise LLMError(f"LLM dừng giữa chừng: {response.stop_reason}")

        usage = response.usage
        return LLMResponse(
            text="".join(b.text for b in response.content if b.type == "text"),
            tool_calls=[
                ToolCall(b.id, b.name, dict(b.input))
                for b in response.content
                if b.type == "tool_use"
            ],
            input_tokens=usage.input_tokens
            + (usage.cache_creation_input_tokens or 0)
            + (usage.cache_read_input_tokens or 0),
            output_tokens=usage.output_tokens,
            cache_read_tokens=usage.cache_read_input_tokens or 0,
            raw=response.content,
        )

    @staticmethod
    def _to_api(message: Message) -> dict[str, Any]:
        if isinstance(message, UserMessage):
            return {"role": "user", "content": message.text}
        if isinstance(message, ToolResultMessage):
            block = {
                "type": "tool_result",
                "tool_use_id": message.call_id,
                "content": message.content,
                "is_error": message.is_error,
            }
            return {"role": "user", "content": [block]}
        return {"role": "assistant", "content": message.raw}


class OpenAIClient:
    """Mọi API tương thích Chat Completions của OpenAI, chọn máy chủ bằng LLM_BASE_URL."""

    def __init__(self, model: str, api_key: str, base_url: str, reasoning_effort: str = "") -> None:
        import openai

        if not model:
            raise LLMError("LLM_PROVIDER=openai cần khai báo LLM_MODEL")
        # Cùng model nhưng khác mức suy luận là hai cấu hình khác nhau, không được gộp kết quả.
        self.model = f"{model} (suy luận: {reasoning_effort})" if reasoning_effort else model
        self._options: dict[str, Any] = {"model": model}
        if reasoning_effort:
            self._options["reasoning_effort"] = reasoning_effort
        self._client = openai.OpenAI(
            api_key=api_key, base_url=base_url or "https://api.openai.com/v1"
        )

    def complete(self, system: str, messages: list[Message], tools: list[ToolSpec]) -> LLMResponse:
        import openai

        options = dict(self._options)
        if tools:
            options["tools"] = [
                {
                    "type": "function",
                    "function": {
                        "name": tool.name,
                        "description": tool.description,
                        "parameters": tool.schema,
                    },
                }
                for tool in tools
            ]
        if len(tools) == 1:
            # Chỉ rút gọn danh sách thì có model vẫn gọi lại công cụ đã dùng ở các lượt trước.
            options["tool_choice"] = {"type": "function", "function": {"name": tools[0].name}}
        try:
            response = self._client.chat.completions.create(
                messages=[{"role": "system", "content": system}]
                + [self._to_api(message) for message in messages],
                **options,
            )
        except openai.OpenAIError as error:
            raise LLMError(f"OpenAI API: {error}") from error
        if not response.choices or response.choices[0].finish_reason in (
            "length",
            "content_filter",
        ):
            raise LLMError("LLM dừng giữa chừng hoặc không trả lời")

        message = response.choices[0].message
        calls = [c for c in message.tool_calls or [] if c.type == "function"]
        raw = message.model_dump(exclude_none=True)
        if not calls:
            # Model có lúc chỉ suy luận rồi trả lời rỗng. Gửi lại thiếu `content` thì API từ chối.
            raw.setdefault("content", "")
        # Không phải máy chủ tương thích nào cũng báo phần đọc từ cache.
        details = response.usage.prompt_tokens_details if response.usage else None
        return LLMResponse(
            text=message.content or "",
            tool_calls=[
                ToolCall(c.id, c.function.name, _parse_arguments(c.function.arguments))
                for c in calls
            ],
            input_tokens=response.usage.prompt_tokens if response.usage else 0,
            output_tokens=response.usage.completion_tokens if response.usage else 0,
            cache_read_tokens=(details.cached_tokens or 0) if details else 0,
            raw=raw,
        )

    @staticmethod
    def _to_api(message: Message) -> dict[str, Any]:
        if isinstance(message, UserMessage):
            return {"role": "user", "content": message.text}
        if isinstance(message, ToolResultMessage):
            return {"role": "tool", "tool_call_id": message.call_id, "content": message.content}
        return message.raw


def _parse_arguments(text: str) -> dict[str, Any]:
    try:
        arguments = json.loads(text)
    except json.JSONDecodeError:
        arguments = None
    # Không phải object thì để phần kiểm tra tham số từ chối và cho LLM thử lại.
    return arguments if isinstance(arguments, dict) else {"invalid_json": text}


def create_llm_client(settings: Settings) -> LLMClient:
    if settings.llm_provider == "scripted":
        from datasteward.agent.scripted import ScriptedClient

        return ScriptedClient(settings.scripted_delay_seconds)
    if settings.llm_provider not in ("anthropic", "openai"):
        raise LLMError(f"LLM_PROVIDER không hợp lệ: {settings.llm_provider}")
    if not settings.llm_api_key:
        raise LLMError("Chưa khai báo LLM_API_KEY")
    connection = (settings.llm_model, settings.llm_api_key, settings.llm_base_url)
    if settings.llm_provider == "openai":
        return OpenAIClient(*connection, settings.llm_reasoning_effort)
    if settings.llm_reasoning_effort:
        # Báo lỗi thay vì lặng lẽ bỏ qua, kẻo tưởng đã bật suy luận.
        raise LLMError("LLM_REASONING_EFFORT chỉ dùng với LLM_PROVIDER=openai")
    return AnthropicClient(*connection)
