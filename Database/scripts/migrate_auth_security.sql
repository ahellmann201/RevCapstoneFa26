-- Run before deploying the updated API. Additive and repeatable.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID('dbo.auth_login_limits', 'U') IS NULL
    CREATE TABLE dbo.auth_login_limits (
        bucket CHAR(64) NOT NULL PRIMARY KEY,
        failures INT NOT NULL,
        reset_at BIGINT NOT NULL
    );
IF OBJECT_ID('dbo.auth_revoked_tokens', 'U') IS NULL
    CREATE TABLE dbo.auth_revoked_tokens (
        token_hash CHAR(64) NOT NULL PRIMARY KEY,
        expires_at BIGINT NOT NULL
    );

COMMIT TRANSACTION;
