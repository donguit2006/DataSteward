"""Hai client thật, nói chuyện với một máy chủ HTTP giả chạy trong test."""

import pytest

from datasteward.agent.llm import (
    AnthropicClient,
    LLMError,
    OpenAIClient,
    ToolResultMessage,
    ToolSpec,
    UserMessage,
    create_llm_client,
)
from datasteward.config import get_settings

TOOLS = [
    ToolSpec("run_sql", "chạy SQL", {"type": "object", "properties": {}, "required": []}),
]


def anthropic_reply(stop_reason="tool_use"):
    return {
        "id": "msg_1",
        "type": "message",
        "role": "assistant",
        "model": "m",
        "stop_reason": stop_reason,
        "stop_sequence": None,
        "content": [
            {"type": "thinking", "thinking": "", "signature": "ky-hieu"},
            {"type": "tool_use", "id": "t1", "name": "run_sql", "input": {"query": "SELECT 1"}},
        ],
        "usage": {
            "input_tokens": 5,
            "cache_read_input_tokens": 100,
            "cache_creation_input_tokens": 20,
            "output_tokens": 7,
        },
    }


def test_anthropic_round_trip(server):
    server.replies = [(200, anthropic_reply()), (200, anthropic_reply())]
    client = AnthropicClient("m", "khoa-gia", server.url)

    response = client.complete("hệ thống", [UserMessage("chào")], TOOLS)
    assert response.tool_calls[0].arguments == {"query": "SELECT 1"}
    assert (response.input_tokens, response.output_tokens) == (125, 7)
    assert response.cache_read_tokens == 100

    history = [UserMessage("chào"), response, ToolResultMessage("t1", "kết quả")]
    client.complete("hệ thống", history, TOOLS)
    first, second = server.requests
    assert first["tool_choice"] == {"type": "auto", "disable_parallel_tool_use": True}
    assert first["tools"][0]["strict"] is True
    # Khối suy luận phải được gửi lại nguyên vẹn.
    assert second["messages"][1]["content"][0] == {
        "type": "thinking",
        "thinking": "",
        "signature": "ky-hieu",
    }
    assert second["messages"][2]["content"][0]["tool_use_id"] == "t1"


@pytest.mark.parametrize("stop_reason", ["max_tokens", "refusal"])
def test_anthropic_incomplete_answer_is_an_error(server, stop_reason):
    server.replies = [(200, anthropic_reply(stop_reason))]
    with pytest.raises(LLMError, match=stop_reason):
        AnthropicClient("m", "khoa-gia", server.url).complete("s", [UserMessage("x")], TOOLS)


def test_anthropic_api_error(server):
    server.replies = [(401, {"type": "error", "error": {"type": "auth", "message": "sai khóa"}})]
    with pytest.raises(LLMError, match="sai khóa"):
        AnthropicClient("m", "khoa-gia", server.url).complete("s", [UserMessage("x")], TOOLS)


def openai_reply(arguments):
    call = {
        "id": "t1",
        "type": "function",
        "function": {"name": "run_sql", "arguments": arguments},
    }
    return {
        "id": "x",
        "object": "chat.completion",
        "created": 1,
        "model": "m",
        "choices": [
            {
                "index": 0,
                "finish_reason": "tool_calls",
                "message": {"role": "assistant", "content": None, "tool_calls": [call]},
            }
        ],
        "usage": {"prompt_tokens": 11, "completion_tokens": 3, "total_tokens": 14},
    }


def test_openai_round_trip(server):
    server.replies = [(200, openai_reply('{"query": "SELECT 1"}')), (200, openai_reply("{hỏng"))]
    client = OpenAIClient("m", "khoa-gia", server.url)

    response = client.complete("hệ thống", [UserMessage("chào")], TOOLS)
    assert response.tool_calls[0].arguments == {"query": "SELECT 1"}
    assert (response.input_tokens, response.output_tokens) == (11, 3)
    assert response.cache_read_tokens == 0  # máy chủ không báo số token đọc từ cache

    history = [UserMessage("chào"), response, ToolResultMessage("t1", "kết quả")]
    broken = client.complete("hệ thống", history, TOOLS)
    assert broken.tool_calls[0].arguments == {"invalid_json": "{hỏng"}
    roles = [message["role"] for message in server.requests[1]["messages"]]
    assert roles == ["system", "user", "assistant", "tool"]


def test_openai_empty_answer_can_be_sent_back(server):
    reply = openai_reply("{}")
    reply["choices"][0] |= {
        "finish_reason": "stop",
        "message": {"role": "assistant", "content": None, "reasoning": "nghĩ"},
    }
    server.replies = [(200, reply), (200, openai_reply("{}"))]
    client = OpenAIClient("m", "khoa-gia", server.url)
    response = client.complete("s", [UserMessage("x")], TOOLS)
    assert (response.text, response.tool_calls) == ("", [])

    client.complete("s", [UserMessage("x"), response, UserMessage("gọi công cụ đi")], TOOLS)
    assert server.requests[1]["messages"][2]["content"] == ""


def test_openai_must_call_the_only_tool_offered(server):
    server.replies = [(200, openai_reply("{}")), (200, openai_reply("{}"))]
    client = OpenAIClient("m", "khoa-gia", server.url)
    other = ToolSpec("get_lineage", "xem lineage", {"type": "object", "properties": {}})
    client.complete("s", [UserMessage("x")], TOOLS)
    client.complete("s", [UserMessage("x")], [*TOOLS, other])
    only, several = server.requests
    assert only["tool_choice"] == {"type": "function", "function": {"name": "run_sql"}}
    assert "tool_choice" not in several


def test_openai_reports_cached_tokens(server):
    reply = openai_reply("{}")
    reply["usage"]["prompt_tokens_details"] = {"cached_tokens": 8}
    server.replies = [(200, reply)]
    response = OpenAIClient("m", "khoa-gia", server.url).complete("s", [UserMessage("x")], TOOLS)
    assert (response.input_tokens, response.cache_read_tokens) == (11, 8)


def test_openai_reasoning_effort_is_sent_and_recorded(server):
    reply = openai_reply("{}")
    reply["choices"][0]["message"]["reasoning"] = "nghĩ"
    server.replies = [(200, reply), (200, reply), (200, reply)]
    client = OpenAIClient("m", "khoa-gia", server.url, "medium")
    response = client.complete("s", [UserMessage("x")], TOOLS)
    client.complete("s", [UserMessage("x"), response, ToolResultMessage("t1", "kq")], TOOLS)
    OpenAIClient("m", "khoa-gia", server.url).complete("s", [UserMessage("x")], TOOLS)

    first, second, default = server.requests
    assert (first["model"], first["reasoning_effort"]) == ("m", "medium")
    assert second["messages"][2]["reasoning"] == "nghĩ"
    assert "reasoning_effort" not in default
    # Tên lưu cùng kết quả phải phân biệt được hai cấu hình.
    assert client.model == "m (suy luận: medium)"


def test_reasoning_effort_is_rejected_for_anthropic(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "llm_provider", "anthropic")
    monkeypatch.setattr(settings, "llm_api_key", "khoa-gia")
    monkeypatch.setattr(settings, "llm_reasoning_effort", "medium")
    with pytest.raises(LLMError, match="LLM_REASONING_EFFORT"):
        create_llm_client(settings)


def test_create_client_requires_key(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "llm_provider", "anthropic")
    with pytest.raises(LLMError, match="LLM_API_KEY"):
        create_llm_client(settings)
    monkeypatch.setattr(settings, "llm_provider", "khong-co")
    with pytest.raises(LLMError, match="không hợp lệ"):
        create_llm_client(settings)
