"""Kể lại chuyện đã xảy ra trong một kịch bản, để người xem trang đánh giá hiểu đáp án.

Chỉ dùng khi hiện kết quả. Agent không bao giờ thấy các câu này.
"""

from typing import Any

FILES = {
    "orders": "đơn hàng",
    "order_items": "món hàng",
    "payments": "thanh toán",
    "customers": "khách hàng",
    "products": "sản phẩm",
}

# Tên sự kiện trong events.py. `wrong_unit` phụ thuộc tham số nên viết riêng ở dưới.
EVENT_STORIES = {
    "flash_sale": "Cửa hàng khuyến mãi lớn nên số đơn tăng gấp hơn hai lần.",
    "clearance": "Cửa hàng xả kho, mọi món đều giảm giá rất sâu.",
    "wholesale": "Có vài đơn mua buôn rất lớn, đã trả đủ tiền.",
    "cancelled_bulk": "Vài đơn mua buôn rất lớn bị hủy, nên có đơn mà không có thanh toán.",
    "quiet_day": "Ngày vắng khách, số đơn ít hẳn so với mọi ngày.",
    "mass_cancellation": "Rất nhiều đơn bị hủy cùng lúc, mà đơn hủy thì không có thanh toán.",
    "small_baskets": "Khách chỉ mua lẻ, gần như đơn nào cũng chỉ có một món.",
    "combo_deal": "Cửa hàng bán theo combo nên mỗi đơn có thêm vài món.",
    "installments": "Khách trả góp nên một đơn có nhiều lần thanh toán.",
    "lost_orders": "Hệ thống bán hàng xuất thiếu đơn, cả ba file giao dịch cùng bị hụt.",
}


def story(fault_type: str, root_cause_table: str | None, params: dict[str, Any]) -> str | None:
    """Ba tham số là ba cột cùng tên trong `eval.scenario`. None nếu kịch bản không còn dùng nữa."""
    if event := params.get("event"):
        return _wrong_unit(params) if event == "wrong_unit" else EVENT_STORIES.get(event)
    if "faults" in params:  # bộ khó, có thể có hai lỗi
        return " ".join(_file_fault(**fault) for fault in params["faults"])
    if root_cause_table is None:
        return None
    return _file_fault(fault_type, root_cause_table.removeprefix("raw."), **params)


def _file_fault(fault_type: str, table: str, **params: Any) -> str:
    file = f"File {FILES[table]}"
    if fault_type == "duplicate_load":
        return f"{file} bị nạp {'hai' if params['extra_loads'] == 1 else 'ba'} lần."
    if fault_type == "schema_change" and "rename_to" in params:
        return f"{file} bị đổi tên cột `{params['column']}` thành `{params['rename_to']}`."
    if fault_type == "schema_change":
        return f"{file} viết cột `{params['column']}` kiểu “1,234,000 VND” nên không đọc ra số."
    share = "mọi dòng" if params["fraction"] == 1 else f"{params['fraction']:.0%} số dòng"
    if fault_type == "unit_error":
        return f"{file} ghi nhầm đơn vị: {share} có số tiền nhỏ đi 1.000 lần."
    lost = f"{file} bị mất {share}"
    if fault_type == "orphan_key":
        return f"{lost}, nên có đơn trỏ tới khách không tồn tại."
    return f"{lost}{' cuối file' if params.get('where') == 'tail' else ''}."


def _wrong_unit(params: dict[str, Any]) -> str:
    size = "to lên" if params["factor"] > 1 else "nhỏ đi"
    orders = "vài đơn" if params["fraction"] < 0.1 else "phần lớn các đơn"
    files = " và ".join(FILES[table] for table in params["tables"])
    return f"Hệ thống bán hàng ghi nhầm đơn vị: tiền của {orders} {size} 1.000 lần, ở file {files}."
