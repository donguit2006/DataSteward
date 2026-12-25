from datasteward.faults.events import EVENTS
from datasteward.faults.hard import HARD_SCENARIOS
from datasteward.faults.scenarios import SCENARIOS
from datasteward.faults.stories import EVENT_STORIES, story


def tell(scenario) -> str | None:
    return story(scenario.fault_type, scenario.root_cause_table, scenario.params)


def test_every_scenario_has_a_story():
    assert set(EVENT_STORIES) | {"wrong_unit"} == set(EVENTS)
    for scenario in [*SCENARIOS, *HARD_SCENARIOS]:
        text = tell(scenario)
        assert text and text.endswith("."), scenario.scenario_id


def test_story_matches_what_was_injected():
    stories = {scenario.scenario_id: tell(scenario) for scenario in [*SCENARIOS, *HARD_SCENARIOS]}
    assert stories["s01"] == "File đơn hàng bị nạp hai lần."
    assert stories["s04"] == "File đơn hàng bị nạp ba lần."
    assert stories["s08"] == "File đơn hàng bị mất 60% số dòng cuối file."
    assert stories["s14"] == "File thanh toán bị đổi tên cột `amount` thành `paid_amount`."
    assert "phần lớn các đơn nhỏ đi 1.000 lần, ở file đơn hàng và thanh toán." in stories["h03"]
    assert "tiền của vài đơn to lên 1.000 lần, ở file đơn hàng." in stories["h11"]
    # Hai lỗi cùng ngày thì kể đủ cả hai.
    assert stories["h37"] == (
        "File đơn hàng bị nạp hai lần. "
        "File khách hàng bị mất 50% số dòng, nên có đơn trỏ tới khách không tồn tại."
    )


def test_unknown_event_has_no_story():
    assert story("not_an_error", None, {"event": "đã bỏ"}) is None
