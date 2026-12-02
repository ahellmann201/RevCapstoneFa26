-- Run against the intended SQL Server database before deploying parentless
-- sessions and games. Back up the database first; this migration is repeatable.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID('dbo.users', 'U') IS NULL
   OR OBJECT_ID('dbo.events', 'U') IS NULL
   OR OBJECT_ID('dbo.sessions', 'U') IS NULL
   OR OBJECT_ID('dbo.games', 'U') IS NULL
    THROW 50000, 'The sessions and games tables must exist first.', 1;

DECLARE @games_session_fk sysname;
DECLARE @drop_games_session_fk_sql NVARCHAR(MAX);

IF COL_LENGTH('dbo.sessions', 'user_id') IS NULL
    ALTER TABLE dbo.sessions ADD user_id INT NULL;

UPDATE session_row
SET user_id = event_row.user_id
FROM dbo.sessions AS session_row
JOIN dbo.events AS event_row ON event_row.event_id = session_row.event_id
WHERE session_row.user_id IS NULL
  AND (
      session_row.establishment_id IS NULL
      OR EXISTS (
          SELECT 1
          FROM dbo.user_establishments AS establishment_row
          WHERE establishment_row.establishment_id = session_row.establishment_id
            AND establishment_row.user_id = event_row.user_id
      )
  );

UPDATE session_row
SET user_id = establishment_row.user_id
FROM dbo.sessions AS session_row
JOIN dbo.user_establishments AS establishment_row
  ON establishment_row.establishment_id = session_row.establishment_id
WHERE session_row.user_id IS NULL
  AND session_row.event_id IS NULL;

IF COL_LENGTH('dbo.games', 'user_id') IS NULL
    ALTER TABLE dbo.games ADD user_id INT NULL;

UPDATE game_row
SET user_id = session_row.user_id
FROM dbo.games AS game_row
JOIN dbo.sessions AS session_row ON session_row.session_id = game_row.session_id
WHERE game_row.user_id IS NULL;

IF EXISTS (
    SELECT 1
    FROM sys.columns
    WHERE object_id = OBJECT_ID('dbo.games')
      AND name = 'session_id'
      AND is_nullable = 0
)
BEGIN
    SELECT TOP (1) @games_session_fk = foreign_key.name
    FROM sys.foreign_keys AS foreign_key
    JOIN sys.foreign_key_columns AS foreign_key_column
      ON foreign_key_column.constraint_object_id = foreign_key.object_id
    JOIN sys.columns AS parent_column
      ON parent_column.object_id = foreign_key_column.parent_object_id
     AND parent_column.column_id = foreign_key_column.parent_column_id
    WHERE foreign_key.parent_object_id = OBJECT_ID('dbo.games')
      AND parent_column.name = 'session_id';

    IF @games_session_fk IS NOT NULL
    BEGIN
        SET @drop_games_session_fk_sql =
            N'ALTER TABLE dbo.games DROP CONSTRAINT ' + QUOTENAME(@games_session_fk);
        EXEC(@drop_games_session_fk_sql);
    END;

    ALTER TABLE dbo.games ALTER COLUMN session_id INT NULL;
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.foreign_keys AS foreign_key
    JOIN sys.foreign_key_columns AS foreign_key_column
      ON foreign_key_column.constraint_object_id = foreign_key.object_id
    JOIN sys.columns AS parent_column
      ON parent_column.object_id = foreign_key_column.parent_object_id
     AND parent_column.column_id = foreign_key_column.parent_column_id
    WHERE foreign_key.parent_object_id = OBJECT_ID('dbo.games')
      AND foreign_key.referenced_object_id = OBJECT_ID('dbo.sessions')
      AND parent_column.name = 'session_id'
)
    ALTER TABLE dbo.games
        ADD CONSTRAINT FK_games_session FOREIGN KEY (session_id)
        REFERENCES dbo.sessions(session_id)
        ON DELETE CASCADE;

IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
    WHERE parent_object_id = OBJECT_ID('dbo.sessions')
      AND name = 'FK_sessions_user'
)
    ALTER TABLE dbo.sessions
        ADD CONSTRAINT FK_sessions_user FOREIGN KEY (user_id)
        REFERENCES dbo.users(user_id);

IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
    WHERE parent_object_id = OBJECT_ID('dbo.games')
      AND name = 'FK_games_user'
)
    ALTER TABLE dbo.games
        ADD CONSTRAINT FK_games_user FOREIGN KEY (user_id)
        REFERENCES dbo.users(user_id);

COMMIT TRANSACTION;
