import pyodbc

from Database.database.password_reset_schema import SQLSERVER_RESET_SCHEMA


SCHEMA = """
-- ---------- Users & clients ----------

IF OBJECT_ID('users', 'U') IS NULL
BEGIN
    CREATE TABLE users (
        user_id       INT IDENTITY(1,1) PRIMARY KEY,
        display_name  NVARCHAR(100) NOT NULL,
        username      NVARCHAR(100) NOT NULL UNIQUE,
        password_hash VARBINARY(255) NOT NULL,
        email         NVARCHAR(255) NOT NULL UNIQUE,
        main_hand     CHAR(1),
        main_language NVARCHAR(10) NOT NULL DEFAULT 'en',
        CONSTRAINT CK_users_main_language
            CHECK (main_language IN ('en', 'es', 'fr', 'de', 'zh-CN')),

        CONSTRAINT CK_users_main_hand
            CHECK (main_hand IN ('L', 'R'))
    );
END;


IF OBJECT_ID('clients', 'U') IS NULL
BEGIN
    CREATE TABLE clients (
        device              NVARCHAR(255) NOT NULL,
        token               NVARCHAR(500) NULL,
        incorrect_passwords INT NOT NULL DEFAULT 0,
        blocked_until       DATETIME2(7) NULL,
        user_id             INT NOT NULL,

        PRIMARY KEY (user_id, device),

        FOREIGN KEY (user_id)
            REFERENCES users(user_id)
            ON DELETE CASCADE
    );
END;

IF COL_LENGTH('clients', 'blocked_until') IS NULL
BEGIN
    ALTER TABLE clients ADD blocked_until DATETIME2(7) NULL;
END;

IF EXISTS (
    SELECT 1
    FROM sys.columns
    WHERE object_id = OBJECT_ID('clients', 'U')
      AND name = 'token'
      AND is_nullable = 0
)
BEGIN
    ALTER TABLE clients ALTER COLUMN token NVARCHAR(500) NULL;
END;


-- ---------- Locations & establishments ----------

IF OBJECT_ID('master_locations', 'U') IS NULL
BEGIN
    CREATE TABLE master_locations (
        location_id   INT IDENTITY(1,1) PRIMARY KEY,
        location_name NVARCHAR(255) NOT NULL,
        lane_count    INT,
        address       NVARCHAR(500)
    );
END;


IF OBJECT_ID('user_establishments', 'U') IS NULL
BEGIN
    CREATE TABLE user_establishments (
        establishment_id   INT IDENTITY(1,1) PRIMARY KEY,
        establishment_name NVARCHAR(255) NOT NULL,
        lane_count         INT,
        address            NVARCHAR(500),
        user_id            INT NOT NULL,
        location_id        INT,
        nickname           NVARCHAR(100),
        type               NVARCHAR(100),
        phone              NVARCHAR(50),
        home_house         BIT NOT NULL DEFAULT 0,
        enabled            BIT NOT NULL DEFAULT 1,

        FOREIGN KEY (user_id)
            REFERENCES users(user_id)
            ON DELETE CASCADE,

        FOREIGN KEY (location_id)
            REFERENCES master_locations(location_id)
    );
END;


-- ---------- Balls ----------

IF OBJECT_ID('balls', 'U') IS NULL
BEGIN
    CREATE TABLE balls (
        ball_id   INT IDENTITY(1,1) PRIMARY KEY,
        user_id   INT NOT NULL,
        ball_name NVARCHAR(255) NOT NULL,
        weight    INT,
        color     NVARCHAR(100),
        core_type NVARCHAR(100),

        FOREIGN KEY (user_id)
            REFERENCES users(user_id)
            ON DELETE CASCADE
    );
END;


-- ---------- Events ----------

IF OBJECT_ID('events', 'U') IS NULL
BEGIN
    CREATE TABLE events (
        nickname NVARCHAR(100) NULL,
        week_day NVARCHAR(9) NULL,
        start_time CHAR(5) NULL,
        games_per_session INT NOT NULL DEFAULT 3,
        enabled BIT NOT NULL DEFAULT 1,
        event_id    INT IDENTITY(1,1) PRIMARY KEY,
        user_id     INT NOT NULL,
        event_name  NVARCHAR(255) NOT NULL,
        event_type  NVARCHAR(100),
        location_id INT,

        FOREIGN KEY (user_id)
            REFERENCES users(user_id)
            ON DELETE CASCADE,

        FOREIGN KEY (location_id)
            REFERENCES master_locations(location_id)
    );
END;


-- ---------- Sessions ----------

IF OBJECT_ID('sessions', 'U') IS NULL
BEGIN
    CREATE TABLE sessions (
        session_id       INT IDENTITY(1,1) PRIMARY KEY,
        user_id          INT,
        event_id         INT,
        establishment_id INT,
        date_time        DATETIME2,
        opponent         NVARCHAR(255),
        score            INT,
        record           INT,

        CONSTRAINT FK_sessions_user
            FOREIGN KEY (user_id)
            REFERENCES users(user_id),

        FOREIGN KEY (event_id)
            REFERENCES events(event_id),

        FOREIGN KEY (establishment_id)
            REFERENCES user_establishments(establishment_id)
    );
END;


IF OBJECT_ID('dbo.user_home_layouts', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.user_home_layouts (
        user_id INT PRIMARY KEY REFERENCES dbo.users(user_id) ON DELETE CASCADE,
        layout_version INT NOT NULL DEFAULT 1 CHECK (layout_version = 1),
        layout_json NVARCHAR(MAX) NOT NULL CHECK (ISJSON(layout_json) = 1),
        updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
    );
END;

-- ---------- Games ----------

IF OBJECT_ID('games', 'U') IS NULL
BEGIN
    CREATE TABLE games (
        game_id     INT IDENTITY(1,1) PRIMARY KEY,
        user_id     INT,
        session_id  INT,
        game_number INT NOT NULL,
        nickname NVARCHAR(100) NULL,
        lane_number INT,
        game_score  INT,
        game_result INT,

        CONSTRAINT FK_games_user
            FOREIGN KEY (user_id)
            REFERENCES users(user_id),

        FOREIGN KEY (session_id)
            REFERENCES sessions(session_id)
            ON DELETE CASCADE
    );
END;


-- ---------- Frames ----------

IF OBJECT_ID('frames', 'U') IS NULL
BEGIN
    CREATE TABLE frames (
        frame_id     INT IDENTITY(1,1) PRIMARY KEY,
        game_id      INT NOT NULL,
        frame_number INT NOT NULL,
        frame_result INT,

        FOREIGN KEY (game_id)
            REFERENCES games(game_id)
            ON DELETE CASCADE,

        CONSTRAINT CK_frames_number
            CHECK (frame_number BETWEEN 1 AND 10)
    );
END;


-- ---------- Shots ----------

IF OBJECT_ID('shots', 'U') IS NULL
BEGIN
    CREATE TABLE shots (
        shot_id     INT IDENTITY(1,1) PRIMARY KEY,
        frame_id    INT NOT NULL,
        shot_number INT NOT NULL,
        throw_type  NVARCHAR(50),
        foul        BIT NOT NULL DEFAULT 0,
        pin_leave   SMALLINT NOT NULL DEFAULT 0,
        side        NVARCHAR(50),
        position    NVARCHAR(50),
        comment     NVARCHAR(1000),
        ball_id     INT,

        FOREIGN KEY (frame_id)
            REFERENCES frames(frame_id)
            ON DELETE CASCADE,

        FOREIGN KEY (ball_id)
            REFERENCES balls(ball_id),

        CONSTRAINT CK_shots_pin_leave
            CHECK (pin_leave BETWEEN 0 AND 1023)
    );
END;
"""


SCHEMA += SQLSERVER_RESET_SCHEMA


def create_database(connection_string: str) -> pyodbc.Connection:
    conn = pyodbc.connect(connection_string)

    cursor = conn.cursor()
    cursor.execute(SCHEMA)

    conn.commit()

    return conn


if __name__ == "__main__":
    connection_string = (
        "DRIVER={ODBC Driver 18 for SQL Server};"
        "SERVER=YOUR_SERVER;"
        "DATABASE=revmetrix;"
        "UID=YOUR_USERNAME;"
        "PWD=YOUR_PASSWORD;"
        "Encrypt=yes;"
        "TrustServerCertificate=yes;"
    )

    conn = create_database(connection_string)

    tables = conn.cursor().execute(
        """
        SELECT TABLE_NAME
        FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_TYPE = 'BASE TABLE'
        ORDER BY TABLE_NAME
        """
    ).fetchall()

    print(
        "Created tables:",
        ", ".join(row[0] for row in tables)
    )

    conn.close()
