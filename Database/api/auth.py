import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr
from pwdlib import PasswordHash

from Database.database.connection import DB_TYPE, DatabaseError, IntegrityError, get_connection


router = APIRouter(prefix="/auth", tags=["Authentication"])

password_hasher = PasswordHash.recommended()
bearer = HTTPBearer(auto_error=False)

# Used so unknown usernames still perform a password verification.
DUMMY_HASH = password_hasher.hash("not-a-real-account-password")

MAX_LOGIN_ATTEMPTS = 5
LOGIN_BLOCK_MINUTES = 30
DEVICE_ID_MAX_LENGTH = 255
BLOCKED_LOGIN_MESSAGE = "Too many failed attempts. Please try again later."


Language = Literal["en", "es", "fr", "de", "zh-CN"]


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: str = Field(
        min_length=1,
        max_length=100,
        pattern=r"\S",
    )
    username: str = Field(
        min_length=3,
        max_length=100,
        pattern=r"^[A-Za-z0-9_.-]+$",
    )
    email: EmailStr = Field(max_length=255)
    password: SecretStr = Field(min_length=8, max_length=128)
    main_hand: Literal["L", "R"] | None = None
    main_language: Language = "en"


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=1, max_length=100)
    password: SecretStr = Field(min_length=1, max_length=128)
    device_id: str = Field(min_length=1, max_length=DEVICE_ID_MAX_LENGTH)


class PasswordChangeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: SecretStr = Field(min_length=1, max_length=128)
    new_password: SecretStr = Field(min_length=8, max_length=128)


class UserResponse(BaseModel):
    user_id: int
    display_name: str
    username: str
    email: str
    main_hand: Literal["L", "R"] | None
    main_language: Language = "en"


class TokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"


def unauthorized() -> HTTPException:
    return HTTPException(
        status_code=401,
        detail="Invalid credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )


def too_many_login_attempts() -> HTTPException:
    return HTTPException(status_code=429, detail=BLOCKED_LOGIN_MESSAGE)


def is_uuid_token(token: str | None) -> bool:
    if not token:
        return False
    try:
        return str(uuid.UUID(token)) == token
    except (AttributeError, TypeError, ValueError):
        return False


def is_valid_device_id(device_id: str | None) -> bool:
    return bool(device_id) and len(device_id) <= DEVICE_ID_MAX_LENGTH


@contextmanager
def database():
    connection = None

    try:
        connection = get_connection()
        try:
            yield connection
        finally:
            connection.close()

    except (DatabaseError, KeyError):
        # Do not expose raw database errors or configuration values.
        raise HTTPException(
            status_code=503,
            detail="Authentication database unavailable",
        ) from None


def user_response(row) -> UserResponse:
    return UserResponse(
        user_id=row[0],
        display_name=row[1],
        username=row[2],
        email=row[3],
        main_hand=row[4],
        main_language=row[5] if len(row) > 5 else "en",
    )


def inserted_columns() -> str:
    columns = "user_id, display_name, username, email, main_hand, main_language"
    if DB_TYPE == "sqlite":
        return f"RETURNING {columns}"
    return "OUTPUT " + ", ".join(
        f"INSERTED.{column}" for column in columns.split(", ")
    )


def utc_datetime(value) -> datetime | None:
    if value is None:
        return None

    parsed = (
        value
        if isinstance(value, datetime)
        else datetime.fromisoformat(str(value))
    )
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def database_datetime(value: datetime):
    utc_value = value.astimezone(timezone.utc)
    if DB_TYPE == "sqlite":
        return utc_value.isoformat()
    # SQL Server stores this DATETIME2 value as UTC by convention.
    return utc_value.replace(tzinfo=None)


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        return password_hasher.verify(password, stored_hash)
    except Exception:
        # Malformed or unsupported stored hashes must not reveal internals.
        return False


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=201,
)
def register(data: RegisterRequest) -> UserResponse:
    encoded_hash = password_hasher.hash(
        data.password.get_secret_value()
    ).encode("utf-8")

    with database() as connection:
        cursor = connection.cursor()

        try:
            try:
                insert_sql = (
                    """
                    INSERT INTO users (
                        display_name,
                        username,
                        password_hash,
                        email,
                        main_hand,
                        main_language
                    )
                    VALUES (?, ?, ?, ?, ?, ?)
                    RETURNING user_id, display_name, username, email, main_hand, main_language
                    """
                    if DB_TYPE == "sqlite"
                    else f"""
                    INSERT INTO users (
                        display_name,
                        username,
                        password_hash,
                        email,
                        main_hand,
                        main_language
                    )
                    {inserted_columns()}
                    VALUES (?, ?, ?, ?, ?, ?)
                    """
                )
                cursor.execute(
                    insert_sql,
                    (
                        data.display_name.strip(),
                        data.username,
                        encoded_hash,
                        str(data.email),
                        data.main_hand,
                        data.main_language,
                    ),
                )

                result = user_response(cursor.fetchone())
                connection.commit()

            except IntegrityError:
                connection.rollback()

                raise HTTPException(
                    status_code=409,
                    detail="Account could not be created with those details",
                ) from None

        finally:
            cursor.close()

    return result


@router.post("/login", response_model=TokenResponse)
def login(
    data: LoginRequest,
    response: Response,
    device_header: Annotated[str | None, Header(alias="X-Device-ID")] = None,
) -> TokenResponse:
    if not is_valid_device_id(device_header) or device_header != data.device_id:
        verify_password(data.password.get_secret_value(), DUMMY_HASH)
        raise unauthorized()

    login_error = None
    access_token = None

    with database() as connection:
        cursor = connection.cursor()

        try:
            if DB_TYPE == "sqlite":
                # Serialize login attempts so the failure count and block are atomic.
                cursor.execute("BEGIN IMMEDIATE")

            cursor.execute(
                "SELECT user_id, password_hash FROM users WHERE username = ?",
                (data.username,),
            )
            user_row = cursor.fetchone()
            client_row = None

            if user_row is not None:
                lock_hint = (
                    " WITH (UPDLOCK, HOLDLOCK)"
                    if DB_TYPE == "sqlserver"
                    else ""
                )
                cursor.execute(
                    f"""
                    SELECT token, incorrect_passwords, blocked_until
                    FROM clients{lock_hint}
                    WHERE user_id = ? AND device = ?
                    """,
                    (user_row[0], data.device_id),
                )
                client_row = cursor.fetchone()

            stored_hash = DUMMY_HASH
            usable_hash = False
            if user_row is not None:
                try:
                    stored_hash = bytes(user_row[1]).decode("utf-8")
                    usable_hash = stored_hash != DUMMY_HASH
                except (TypeError, UnicodeDecodeError):
                    stored_hash = DUMMY_HASH

            now = datetime.now(timezone.utc)
            failure_count = int(client_row[1]) if client_row is not None else 0
            blocked_until = utc_datetime(client_row[2]) if client_row is not None else None

            if blocked_until is not None and blocked_until > now:
                connection.rollback()
                raise too_many_login_attempts()

            if blocked_until is not None:
                failure_count = 0
                if client_row is not None:
                    cursor.execute(
                        """
                        UPDATE clients
                        SET incorrect_passwords = 0, blocked_until = NULL
                        WHERE user_id = ? AND device = ?
                        """,
                        (user_row[0], data.device_id),
                    )

            valid_password = verify_password(
                data.password.get_secret_value(),
                stored_hash,
            )

            if user_row is None or not valid_password or not usable_hash:
                if user_row is not None:
                    failure_count += 1
                    failed_at = datetime.now(timezone.utc)
                    new_blocked_until = (
                        failed_at + timedelta(minutes=LOGIN_BLOCK_MINUTES)
                        if failure_count >= MAX_LOGIN_ATTEMPTS
                        else None
                    )
                    blocked_value = (
                        database_datetime(new_blocked_until)
                        if new_blocked_until is not None
                        else None
                    )

                    if client_row is None:
                        cursor.execute(
                            """
                            INSERT INTO clients (
                                device, token, incorrect_passwords, user_id, blocked_until
                            ) VALUES (?, NULL, ?, ?, ?)
                            """,
                            (data.device_id, failure_count, user_row[0], blocked_value),
                        )
                    else:
                        cursor.execute(
                            """
                            UPDATE clients
                            SET incorrect_passwords = ?, blocked_until = ?
                            WHERE user_id = ? AND device = ?
                            """,
                            (failure_count, blocked_value, user_row[0], data.device_id),
                        )

                    connection.commit()
                else:
                    connection.rollback()

                login_error = unauthorized()
            else:
                access_token = (
                    client_row[0]
                    if client_row is not None and is_uuid_token(client_row[0])
                    else str(uuid.uuid4())
                )

                if client_row is None:
                    cursor.execute(
                        """
                        INSERT INTO clients (
                            device, token, incorrect_passwords, user_id, blocked_until
                        ) VALUES (?, ?, 0, ?, NULL)
                        """,
                        (data.device_id, access_token, user_row[0]),
                    )
                else:
                    cursor.execute(
                        """
                        UPDATE clients
                        SET token = ?, incorrect_passwords = 0, blocked_until = NULL
                        WHERE user_id = ? AND device = ?
                        """,
                        (access_token, user_row[0], data.device_id),
                    )

                connection.commit()

        finally:
            cursor.close()

    if login_error is not None:
        raise login_error

    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return TokenResponse(access_token=access_token)


def current_user(
    credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Depends(bearer),
    ],
    device_id: Annotated[str | None, Header(alias="X-Device-ID")] = None,
) -> UserResponse:
    if credentials is None or not is_valid_device_id(device_id):
        raise unauthorized()

    if not is_uuid_token(credentials.credentials):
        raise unauthorized() from None

    with database() as connection:
        cursor = connection.cursor()

        try:
            cursor.execute(
                """
                SELECT
                    users.user_id,
                    users.display_name,
                    users.username,
                    users.email,
                    users.main_hand,
                    users.main_language
                FROM clients
                JOIN users ON users.user_id = clients.user_id
                WHERE clients.token = ? AND clients.device = ?
                """,
                (credentials.credentials, device_id),
            )
            row = cursor.fetchone()

        finally:
            cursor.close()

    if row is None:
        raise unauthorized()

    return user_response(row)


@router.post("/logout", status_code=204)
def logout(
    user: Annotated[UserResponse, Depends(current_user)],
    credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Depends(bearer),
    ],
    device_id: Annotated[str | None, Header(alias="X-Device-ID")] = None,
) -> Response:
    if credentials is None or not is_valid_device_id(device_id):
        raise unauthorized()

    with database() as connection:
        cursor = connection.cursor()
        try:
            cursor.execute(
                """
                UPDATE clients
                SET token = NULL
                WHERE user_id = ? AND device = ? AND token = ?
                """,
                (user.user_id, device_id, credentials.credentials),
            )
            if cursor.rowcount == 0:
                raise unauthorized()
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            cursor.close()

    return Response(status_code=204)


@router.get("/me", response_model=UserResponse)
def me(
    user: Annotated[UserResponse, Depends(current_user)],
) -> UserResponse:
    return user


class LanguageRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    main_language: Language


@router.put("/me/language", response_model=UserResponse)
def update_language(
    data: LanguageRequest,
    user: Annotated[UserResponse, Depends(current_user)],
) -> UserResponse:
    with database() as connection:
        cursor = connection.cursor()
        try:
            try:
                cursor.execute(
                    "UPDATE users SET main_language = ? WHERE user_id = ?",
                    (data.main_language, user.user_id),
                )
                cursor.execute(
                    "SELECT user_id, display_name, username, email, main_hand, main_language "
                    "FROM users WHERE user_id = ?",
                    (user.user_id,),
                )
                row = cursor.fetchone()
                if row is None:
                    raise HTTPException(status_code=404, detail="Account not found")
                result = user_response(row)
                connection.commit()
            except Exception:
                connection.rollback()
                raise
        finally:
            cursor.close()
    return result


@router.put("/me/password", response_model=TokenResponse)
def change_password(
    data: PasswordChangeRequest,
    user: Annotated[UserResponse, Depends(current_user)],
    response: Response,
    credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Depends(bearer),
    ],
) -> TokenResponse:
    with database() as connection:
        cursor = connection.cursor()

        try:
            cursor.execute(
                "SELECT password_hash FROM users WHERE user_id = ?",
                (user.user_id,),
            )
            row = cursor.fetchone()
            if row is None:
                raise HTTPException(status_code=404, detail="Account not found")

            current_hash = bytes(row[0])
            try:
                valid_password = password_hasher.verify(
                    data.current_password.get_secret_value(),
                    current_hash.decode("utf-8"),
                )
            except Exception:
                valid_password = False

            if not valid_password:
                raise HTTPException(status_code=400, detail="Current password is incorrect")

            new_hash = password_hasher.hash(
                data.new_password.get_secret_value()
            ).encode("utf-8")
            cursor.execute(
                "UPDATE users SET password_hash = ? "
                "WHERE user_id = ? AND password_hash = ?",
                (new_hash, user.user_id, current_hash),
            )
            if cursor.rowcount == 0:
                raise HTTPException(
                    status_code=409,
                    detail="Password changed recently. Sign in and try again.",
                )

            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            cursor.close()

    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    if credentials is None:
        raise unauthorized()
    return TokenResponse(access_token=credentials.credentials)
