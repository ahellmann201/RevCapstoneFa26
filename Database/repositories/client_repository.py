from datetime import datetime, timezone

import pyodbc

from ..entities import Client


def database_timestamp(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def entity_timestamp(value) -> datetime | None:
    if value is None:
        return None
    if not isinstance(value, datetime):
        value = datetime.fromisoformat(str(value))
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


class ClientRepository:
    def __init__(self, conn: pyodbc.Connection):
        self.conn = conn

    def create(self, client: Client) -> Client:
        self.conn.cursor().execute(
            """
            INSERT INTO clients (
                device,
                token,
                incorrect_passwords,
                user_id,
                blocked_until
            )
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                client.device,
                client.token,
                client.incorrect_passwords,
                client.user_id,
                database_timestamp(client.blocked_until),
            )
        )

        self.conn.commit()
        return client

    def get(self, user_id: int, device: str) -> Client | None:
        cursor = self.conn.cursor()

        cursor.execute(
            """
            SELECT device, token, incorrect_passwords, user_id, blocked_until
            FROM clients
            WHERE user_id = ? AND device = ?
            """,
            (user_id, device)
        )

        row = cursor.fetchone()

        if row is None:
            return None

        return Client(
            device=row[0],
            token=row[1],
            incorrect_passwords=row[2],
            user_id=row[3],
            blocked_until=entity_timestamp(row[4]),
        )

    def update(self, client: Client) -> None:
        self.conn.cursor().execute(
            """
            UPDATE clients
            SET token = ?,
                incorrect_passwords = ?,
                blocked_until = ?
            WHERE user_id = ? AND device = ?
            """,
            (
                client.token,
                client.incorrect_passwords,
                database_timestamp(client.blocked_until),
                client.user_id,
                client.device
            )
        )

        self.conn.commit()

    def clear_token(self, user_id: int, device: str) -> None:
        self.conn.cursor().execute(
            """
            UPDATE clients
            SET token = NULL
            WHERE user_id = ? AND device = ?
            """,
            (user_id, device)
        )

        self.conn.commit()

    def delete(self, user_id: int, device: str) -> None:
        self.conn.cursor().execute(
            """
            DELETE FROM clients
            WHERE user_id = ? AND device = ?
            """,
            (user_id, device)
        )

        self.conn.commit()
