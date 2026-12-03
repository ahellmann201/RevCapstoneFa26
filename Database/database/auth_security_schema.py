"""Shared, persistent login throttling and hashed token revocation."""
SQLITE_AUTH_SECURITY_SCHEMA = """
CREATE TABLE IF NOT EXISTS auth_login_limits (
    bucket CHAR(64) PRIMARY KEY,
    failures INTEGER NOT NULL,
    reset_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_revoked_tokens (
    token_hash CHAR(64) PRIMARY KEY,
    expires_at BIGINT NOT NULL
);
"""
SQLSERVER_AUTH_SECURITY_SCHEMA = """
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
"""
