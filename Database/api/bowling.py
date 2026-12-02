from datetime import datetime, time, timezone
from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field, field_validator

from Database.database.connection import DB_TYPE
from Database.api.resource_routes import NO_PARENT_ID, Resource, add_resource_routes
from Database.api.resource_routes import UserDependency, ResourceId, database_cursor, require_record



router = APIRouter()

Id = Annotated[int, Field(ge=1, le=2147483647, strict=True)]
Number = Annotated[
    int,
    Field(ge=-2147483648, le=2147483647, strict=True),
]
PositiveNumber = Annotated[
    int,
    Field(ge=1, le=2147483647, strict=True),
]
Pin = Annotated[int, Field(ge=1, le=10, strict=True)]
ParentId = Annotated[
    int,
    Field(ge=NO_PARENT_ID, le=2147483647, strict=True),
]


class InputModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )


class LocationInput(InputModel):
    location_name: str = Field(min_length=1, max_length=255)
    lane_count: PositiveNumber | None = None
    address: str | None = Field(default=None, max_length=500)


class EstablishmentInput(InputModel):
    establishment_name: str = Field(min_length=1, max_length=255)
    lane_count: PositiveNumber | None = None
    address: str | None = Field(default=None, max_length=500)
    location_id: Id | None = None
    nickname: str | None = Field(default=None, max_length=100)
    type: str | None = Field(default=None, max_length=100)
    phone: str | None = Field(default=None, max_length=50)
    home_house: bool = False
    enabled: bool = True


class EventInput(InputModel):
    event_name: str = Field(min_length=1, max_length=255)
    event_type: str | None = Field(default=None, max_length=100)
    location_id: ParentId | None = None
    nickname: str | None = Field(default=None, max_length=100)
    week_day: Literal["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] | None = None
    start_time: str | None = None
    games_per_session: PositiveNumber = 3
    enabled: bool = True

    @field_validator("event_type")
    @classmethod
    def reserve_system_type(cls, value):
        if value and value.strip().lower() == "systemunassigned":
            raise ValueError("This event type is reserved")
        return value

    @field_validator("start_time")
    @classmethod
    def validate_start_time(cls, value):
        if value is not None:
            time.fromisoformat(value)
            if len(value) != 5 or value[2] != ":":
                raise ValueError("Use HH:MM for start time")
        return value


class SessionInput(InputModel):
    event_id: ParentId
    establishment_id: ParentId | None = None
    date_time: datetime | None = None
    opponent: str | None = Field(default=None, max_length=255)
    score: Number | None = None
    record: Number | None = None

    @field_validator("date_time")
    @classmethod
    def normalize_datetime(cls, value):
        # DATETIME2 has no timezone. Store UTC without an offset.
        # A supplied time without an offset is treated as UTC.
        if value is not None and value.tzinfo is not None:
            return value.astimezone(timezone.utc).replace(tzinfo=None)

        return value


class GameInput(InputModel):
    nickname: str | None = Field(default=None, max_length=100)
    session_id: ParentId
    game_number: PositiveNumber
    lane_number: PositiveNumber | None = None
    game_score: int | None = Field(
        default=None,
        ge=0,
        le=300,
        strict=True,
    )
    game_result: Number | None = None


class FrameInput(InputModel):
    game_id: Id
    frame_number: int = Field(ge=1, le=10, strict=True)
    frame_result: Number | None = None


class ShotInput(InputModel):
    frame_id: Id
    shot_number: int = Field(ge=1, le=3, strict=True)
    throw_type: Literal["strike", "spare", "backup"] | None = None
    foul: bool = Field(default=False, strict=True)
    pin_leave: list[Pin] = Field(default_factory=list, max_length=10)
    side: str | None = Field(default=None, max_length=50)
    position: str | None = Field(default=None, max_length=50)
    comment: str | None = Field(default=None, max_length=1000)
    ball_id: Id | None = None

    @field_validator("pin_leave")
    @classmethod
    def unique_pins(cls, value):
        if len(value) != len(set(value)):
            raise ValueError("Pin numbers must not be repeated")

        return value


# Shared reference data: authenticated reads only.
locations = Resource(
    table="master_locations",
    key="location_id",
    path="/locations",
    model=LocationInput,
    scope="1 = 1",
    read_only=True,
)

establishments = Resource(
    table="user_establishments",
    key="establishment_id",
    path="/establishments",
    model=EstablishmentInput,
    scope="r.user_id = ?",
    direct_owner=True,
    references=(("location_id", locations),),
)


@router.post("/establishments/{item_id}/location")
def establishment_location(item_id: ResourceId, user: UserDependency):
    with database_cursor(write=True) as cursor:
        require_record(cursor, establishments, item_id, user)
        cursor.execute(
            "SELECT location_id, establishment_name, lane_count, address "
            "FROM user_establishments WHERE establishment_id = ? AND user_id = ?",
            (item_id, user.user_id),
        )
        location_id, name, lanes, address = cursor.fetchone()
        if location_id is None:
            sql = (
                "INSERT INTO master_locations (location_name, lane_count, address) VALUES (?, ?, ?) RETURNING location_id"
                if DB_TYPE == "sqlite" else
                "INSERT INTO master_locations (location_name, lane_count, address) OUTPUT INSERTED.location_id VALUES (?, ?, ?)"
            )
            cursor.execute(sql, (name, lanes, address))
            location_id = cursor.fetchone()[0]
            cursor.execute(
                "UPDATE user_establishments SET location_id = ? WHERE establishment_id = ? AND user_id = ?",
                (location_id, item_id, user.user_id),
            )
    return {"location_id": location_id}

@router.post("/game-setup/unassigned-event")
def unassigned_event(user: UserDependency):
    with database_cursor(write=True) as cursor:
        # Serialize creation per account, including across SQL Server workers.
        lock = "" if DB_TYPE == "sqlite" else " WITH (UPDLOCK, HOLDLOCK)"
        cursor.execute(f"SELECT user_id FROM users{lock} WHERE user_id = ?", (user.user_id,))
        cursor.fetchone()
        cursor.execute(
            "SELECT event_id FROM events WHERE user_id = ? AND event_type = ? ORDER BY event_id",
            (user.user_id, "SystemUnassigned"),
        )
        row = cursor.fetchone()
        if row:
            return {"event_id": row[0]}
        sql = (
            "INSERT INTO events (user_id, event_name, event_type, enabled) VALUES (?, ?, ?, ?) RETURNING event_id"
            if DB_TYPE == "sqlite" else
            "INSERT INTO events (user_id, event_name, event_type, enabled) OUTPUT INSERTED.event_id VALUES (?, ?, ?, ?)"
        )
        cursor.execute(sql, (user.user_id, "Unassigned Games", "SystemUnassigned", False))
        return {"event_id": cursor.fetchone()[0]}


events = Resource(
    table="events",
    key="event_id",
    path="/events",
    model=EventInput,
    scope="r.user_id = ?",
    direct_owner=True,
    no_parent_fields=("location_id",),
    references=(("location_id", locations),),
)

# Direct ownership keeps parentless sessions and games isolated to their user.
sessions = Resource(
    table="sessions",
    key="session_id",
    path="/sessions",
    model=SessionInput,
    scope="r.user_id = ?",
    direct_owner=True,
    no_parent_fields=("event_id", "establishment_id"),
    references=(
        ("event_id", events),
        ("establishment_id", establishments),
    ),
)

games = Resource(
    table="games",
    key="game_id",
    path="/games",
    model=GameInput,
    scope="r.user_id = ?",
    direct_owner=True,
    no_parent_fields=("session_id",),
    references=(("session_id", sessions),),
)

frames = Resource(
    table="frames",
    key="frame_id",
    path="/frames",
    model=FrameInput,
    scope="""
        EXISTS (
            SELECT 1
            FROM games AS g
            WHERE g.game_id = r.game_id
              AND g.user_id = ?
        )
    """,
    references=(("game_id", games),),
)

# Used only to validate shot references.
# Your existing balls router continues handling ball endpoints.
balls_reference = Resource(
    table="balls",
    key="ball_id",
    path="/balls",
    model=InputModel,
    scope="r.user_id = ?",
    direct_owner=True,
)

shots = Resource(
    table="shots",
    key="shot_id",
    path="/shots",
    model=ShotInput,
    scope="""
        EXISTS (
            SELECT 1
            FROM frames AS f
            JOIN games AS g
              ON g.game_id = f.game_id
            WHERE f.frame_id = r.frame_id
              AND g.user_id = ?
        )
    """,
    references=(
        ("frame_id", frames),
        ("ball_id", balls_reference),
    ),
)

for resource in (
    locations,
    establishments,
    events,
    sessions,
    games,
    frames,
    shots,
):
    add_resource_routes(router, resource)


class GameNicknameInput(InputModel):
    nickname: str | None = Field(default=None, max_length=100)

@router.put("/games/{item_id}/nickname", tags=["Games"])
def rename_game(item_id: ResourceId, data: GameNicknameInput, user: UserDependency):
    nickname = data.nickname.strip() or None if data.nickname is not None else None
    with database_cursor(write=True) as cursor:
        require_record(cursor, games, item_id, user)
        cursor.execute("UPDATE games SET nickname = ? WHERE game_id = ?", (nickname, item_id))
    return {"game_id": item_id, "nickname": nickname}
