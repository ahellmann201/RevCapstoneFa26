"""SQLite equivalent of the SQL Server schema used by the current API."""

from Database.database.password_reset_schema import SQLITE_RESET_SCHEMA


SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    user_id INTEGER PRIMARY KEY AUTOINCREMENT,
    display_name TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE,
    password_hash BLOB NOT NULL,
    email TEXT NOT NULL UNIQUE,
    main_hand TEXT CHECK (main_hand IN ('L', 'R')),
    main_language TEXT NOT NULL DEFAULT 'en'
        CHECK (main_language IN ('en', 'es', 'fr', 'de', 'zh-CN'))
);

CREATE TABLE IF NOT EXISTS user_home_layouts (
    user_id INTEGER PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    layout_version INTEGER NOT NULL DEFAULT 1 CHECK (layout_version = 1),
    layout_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clients (
    device TEXT NOT NULL,
    token TEXT,
    incorrect_passwords INTEGER NOT NULL DEFAULT 0,
    blocked_until TEXT,
    user_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, device),
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS master_locations (
    location_id INTEGER PRIMARY KEY AUTOINCREMENT,
    location_name TEXT NOT NULL,
    lane_count INTEGER,
    address TEXT
);

CREATE TABLE IF NOT EXISTS user_establishments (
    establishment_id INTEGER PRIMARY KEY AUTOINCREMENT,
    establishment_name TEXT NOT NULL,
    lane_count INTEGER,
    address TEXT,
    user_id INTEGER NOT NULL,
    location_id INTEGER,
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
    FOREIGN KEY (location_id) REFERENCES master_locations(location_id)
);

CREATE TABLE IF NOT EXISTS balls (
    ball_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    ball_name TEXT NOT NULL,
    weight INTEGER,
    color TEXT,
    core_type TEXT,
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS events (
    event_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    event_name TEXT NOT NULL,
    event_type TEXT,
    location_id INTEGER,
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
    FOREIGN KEY (location_id) REFERENCES master_locations(location_id)
);

CREATE TABLE IF NOT EXISTS sessions (
    session_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    event_id INTEGER,
    establishment_id INTEGER,
    date_time TEXT,
    opponent TEXT,
    score INTEGER,
    record INTEGER,
    FOREIGN KEY (user_id) REFERENCES users(user_id),
    FOREIGN KEY (event_id) REFERENCES events(event_id),
    FOREIGN KEY (establishment_id) REFERENCES user_establishments(establishment_id)
);

CREATE TABLE IF NOT EXISTS games (
    game_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    session_id INTEGER,
    game_number INTEGER NOT NULL,
    nickname TEXT,
    lane_number INTEGER,
    game_score INTEGER,
    game_result INTEGER,
    FOREIGN KEY (user_id) REFERENCES users(user_id),
    FOREIGN KEY (session_id) REFERENCES sessions(session_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS frames (
    frame_id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    frame_number INTEGER NOT NULL CHECK (frame_number BETWEEN 1 AND 10),
    frame_result INTEGER,
    FOREIGN KEY (game_id) REFERENCES games(game_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS shots (
    shot_id INTEGER PRIMARY KEY AUTOINCREMENT,
    frame_id INTEGER NOT NULL,
    shot_number INTEGER NOT NULL,
    throw_type TEXT,
    foul INTEGER NOT NULL DEFAULT 0 CHECK (foul IN (0, 1)),
    pin_leave INTEGER NOT NULL DEFAULT 0 CHECK (pin_leave BETWEEN 0 AND 1023),
    side TEXT,
    position TEXT,
    comment TEXT,
    ball_id INTEGER,
    FOREIGN KEY (frame_id) REFERENCES frames(frame_id) ON DELETE CASCADE,
    FOREIGN KEY (ball_id) REFERENCES balls(ball_id)
);
"""


def initialize_schema(connection):
    connection.executescript(SCHEMA + SQLITE_RESET_SCHEMA)
    if not any(row[1] == "nickname" for row in connection.execute("PRAGMA table_info(games)")):
        connection.execute("ALTER TABLE games ADD COLUMN nickname TEXT")
    migrate_user_language(connection)
    migrate_establishments(connection)
    migrate_events(connection)
    migrate_parentless_record_ownership(connection)
    migrate_clients(connection)
    if not any(row[1] == "foul" for row in connection.execute("PRAGMA table_info(shots)")):
        connection.execute("ALTER TABLE shots ADD COLUMN foul INTEGER NOT NULL DEFAULT 0 CHECK (foul IN (0, 1))")
    connection.commit()


def migrate_clients(connection):
    columns = {
        row[1]: row
        for row in connection.execute("PRAGMA table_info(clients)")
    }
    token_is_required = bool(columns["token"][3])
    has_blocked_until = "blocked_until" in columns

    if not token_is_required and has_blocked_until:
        return

    blocked_until_expression = "blocked_until" if has_blocked_until else "NULL"
    if connection.in_transaction:
        connection.commit()
    connection.execute("BEGIN")
    try:
        connection.execute("DROP TABLE IF EXISTS clients_new")
        connection.execute(
            """
            CREATE TABLE clients_new (
                device TEXT NOT NULL,
                token TEXT,
                incorrect_passwords INTEGER NOT NULL DEFAULT 0,
                blocked_until TEXT,
                user_id INTEGER NOT NULL,
                PRIMARY KEY (user_id, device),
                FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
            )
            """
        )
        connection.execute(
            f"""
            INSERT INTO clients_new (
                device, token, incorrect_passwords, blocked_until, user_id
            )
            SELECT device, token, incorrect_passwords, {blocked_until_expression}, user_id
            FROM clients
            """
        )
        connection.execute("DROP TABLE clients")
        connection.execute("ALTER TABLE clients_new RENAME TO clients")
    except Exception:
        connection.rollback()
        raise


def migrate_establishments(connection):
    columns = {row[1] for row in connection.execute("PRAGMA table_info(user_establishments)")}
    for name, definition in {
        "nickname": "TEXT",
        "type": "TEXT",
        "phone": "TEXT",
        "home_house": "INTEGER NOT NULL DEFAULT 0",
        "enabled": "INTEGER NOT NULL DEFAULT 1",
    }.items():
        if name not in columns:
            connection.execute(f"ALTER TABLE user_establishments ADD COLUMN {name} {definition}")


def migrate_events(connection):
    columns = {row[1] for row in connection.execute("PRAGMA table_info(events)")}
    for name, definition in {
        "nickname": "TEXT",
        "week_day": "TEXT",
        "start_time": "TEXT",
        "games_per_session": "INTEGER NOT NULL DEFAULT 3",
        "enabled": "INTEGER NOT NULL DEFAULT 1",
    }.items():
        if name not in columns:
            connection.execute(f"ALTER TABLE events ADD COLUMN {name} {definition}")


def migrate_parentless_record_ownership(connection):
    session_columns = {
        row[1]
        for row in connection.execute("PRAGMA table_info(sessions)")
    }
    if "user_id" not in session_columns:
        connection.execute(
            "ALTER TABLE sessions ADD COLUMN user_id INTEGER REFERENCES users(user_id)"
        )
    connection.execute(
        """
        UPDATE sessions
        SET user_id = (
            SELECT events.user_id
            FROM events
            WHERE events.event_id = sessions.event_id
              AND (
                  sessions.establishment_id IS NULL
                  OR EXISTS (
                      SELECT 1
                      FROM user_establishments
                      WHERE user_establishments.establishment_id = sessions.establishment_id
                        AND user_establishments.user_id = events.user_id
                  )
              )
        )
        WHERE user_id IS NULL AND event_id IS NOT NULL
        """
    )
    connection.execute(
        """
        UPDATE sessions
        SET user_id = (
            SELECT user_id
            FROM user_establishments
            WHERE user_establishments.establishment_id = sessions.establishment_id
        )
        WHERE user_id IS NULL
          AND event_id IS NULL
          AND establishment_id IS NOT NULL
        """
    )

    game_columns = {
        row[1]: row
        for row in connection.execute("PRAGMA table_info(games)")
    }
    session_id_is_required = bool(game_columns["session_id"][3])

    if "user_id" in game_columns:
        connection.execute(
            """
            UPDATE games
            SET user_id = (
                SELECT user_id
                FROM sessions
                WHERE sessions.session_id = games.session_id
            )
            WHERE user_id IS NULL AND session_id IS NOT NULL
            """
        )

    if "user_id" in game_columns and not session_id_is_required:
        return

    # SQLite cannot drop NOT NULL from an existing column, so preserve game IDs
    # and child references while rebuilding the table with nullable parents.
    connection.commit()
    foreign_keys_enabled = connection.execute("PRAGMA foreign_keys").fetchone()[0]
    legacy_rename_enabled = connection.execute(
        "PRAGMA legacy_alter_table"
    ).fetchone()[0]
    connection.execute("PRAGMA foreign_keys = OFF")
    connection.execute("PRAGMA legacy_alter_table = ON")

    try:
        connection.execute("BEGIN")
        connection.execute(
            """
            CREATE TABLE games_replacement (
                game_id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER REFERENCES users(user_id),
                session_id INTEGER,
                game_number INTEGER NOT NULL,
                nickname TEXT,
                lane_number INTEGER,
                game_score INTEGER,
                game_result INTEGER,
                FOREIGN KEY (session_id) REFERENCES sessions(session_id) ON DELETE CASCADE
            )
            """
        )

        game_user_id = "games.user_id" if "user_id" in game_columns else "NULL"
        # A missing legacy session becomes a valid parentless game after upgrade.
        connection.execute(
            f"""
            INSERT INTO games_replacement (
                game_id,
                user_id,
                session_id,
                game_number,
                nickname,
                lane_number,
                game_score,
                game_result
            )
            SELECT
                games.game_id,
                CASE
                    WHEN users.user_id IS NULL THEN NULL
                    ELSE COALESCE({game_user_id}, sessions.user_id)
                END,
                CASE
                    WHEN sessions.session_id IS NULL THEN NULL
                    ELSE games.session_id
                END,
                games.game_number,
                games.nickname,
                games.lane_number,
                games.game_score,
                games.game_result
            FROM games
            LEFT JOIN sessions ON sessions.session_id = games.session_id
            LEFT JOIN users ON users.user_id = COALESCE({game_user_id}, sessions.user_id)
            """
        )
        connection.execute("DROP TABLE games")
        connection.execute(
            "ALTER TABLE games_replacement RENAME TO games"
        )
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.execute(
            f"PRAGMA legacy_alter_table = {int(legacy_rename_enabled)}"
        )
        connection.execute(f"PRAGMA foreign_keys = {int(foreign_keys_enabled)}")


def migrate_user_language(connection):
    columns = {row[1] for row in connection.execute("PRAGMA table_info(users)")}
    if "main_language" not in columns:
        connection.execute(
            "ALTER TABLE users ADD COLUMN main_language TEXT NOT NULL DEFAULT 'en' "
            "CHECK (main_language IN ('en', 'es', 'fr', 'de', 'zh-CN'))"
        )
