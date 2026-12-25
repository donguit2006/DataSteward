"""Lỗi trả về cho web, dạng {"error": {"code": "...", "message": "..."}}."""


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        self.status, self.code, self.message = status, code, message
