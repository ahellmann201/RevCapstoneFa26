from dataclasses import dataclass
from datetime import datetime


@dataclass
class Client:
    device: str
    token: str | None
    user_id: int
    incorrect_passwords: int = 0
    blocked_until: datetime | None = None
