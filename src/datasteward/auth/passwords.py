"""Băm mật khẩu và mã OTP, và từ chối mật khẩu quá dễ đoán."""

import secrets
import unicodedata

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

# Mức tối thiểu OWASP khuyên cho Argon2id: 19 MiB, 2 vòng. Mỗi lần băm mất vài chục mili giây.
# Người dùng không thấy chậm, còn ai lấy được database thì dò mỗi mật khẩu đều tốn chừng ấy.
_hasher = PasswordHasher(time_cost=2, memory_cost=19 * 1024, parallelism=1)
_NOBODY = _hasher.hash(secrets.token_hex())

# Những mật khẩu bị thử đầu tiên, chỉ kể loại từ 8 ký tự vì ngắn hơn đã bị từ chối từ trước.
COMMON = frozenset(
    """
    12345678 123456789 1234567890 0123456789 87654321 987654321 11223344 1234abcd
    password password1 password12 password123 passw0rd p@ssw0rd qwertyuiop qwerty123 1q2w3e4r
    1qaz2wsx asdfghjkl abcd1234 abc12345 a1b2c3d4 abcdefgh admin123 admin1234 administrator
    welcome1 welcome123 letmein1 letmein123 changeme iloveyou iloveyou1 sunshine princess
    football baseball superman trustno1 whatever
    matkhau1 matkhau123 matkhau1234 matkhau12345 matkhaucuatoi anhyeuem emyeuanh yeuemnhieu
    yeuanhnhieu khongbiet khongnho khongcogi vietnam1 vietnam123 hanoi123 saigon123 sinhvien
    datasteward datasteward1 datasteward123
    """.split()
)


def hash_secret(secret: str) -> str:
    return _hasher.hash(_normalize(secret))


def matches(secret: str, hashed: str | None) -> bool:
    """`hashed` là None khi không có tài khoản hoặc tài khoản không đặt mật khẩu.

    Khi đó vẫn băm rồi mới trả lời, để đo thời gian cũng không biết email có tài khoản hay không.
    """
    try:
        _hasher.verify(hashed or _NOBODY, _normalize(secret))
    except VerifyMismatchError:
        return False
    return hashed is not None


def is_easy_to_guess(password: str, email: str) -> bool:
    lowered = _normalize(password).lower()
    name = email.split("@")[0]
    only_name = len(name) >= 4 and name in lowered and len(lowered) - len(name) < 5  # vd: an.le2026
    return lowered in COMMON or len(set(lowered)) < 4 or only_name


def _normalize(secret: str) -> str:
    """Bộ gõ mỗi máy ghi chữ có dấu một kiểu: "ế" là một ký tự, hoặc "ê" kèm dấu sắc rời."""
    return unicodedata.normalize("NFKC", secret)
