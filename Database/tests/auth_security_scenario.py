"""Exercise real persistent security state without using the hosted database."""
import jwt
from fastapi.testclient import TestClient
from Database.api.main import app
from Database.api.auth import signing_secret, TOKEN_ISSUER, TOKEN_AUDIENCE
from Database.database.connection import get_connection
from Database.database.sqlite_schema import initialize_schema

connection = get_connection()
initialize_schema(connection)
connection.close()
client = TestClient(app)
account = dict(display_name="Security", username="security", email="security@example.com", password="SecurityPass123!")
assert client.post("/auth/register", json=account).status_code == 201

def login(password=account["password"], username="security", device="one"):
    return client.post("/auth/login", json=dict(username=username, password=password), headers={"X-Device-ID": device})
def headers(token):
    return {"Authorization": f"Bearer {token}"}

a = login().json()["access_token"]
b = login().json()["access_token"]
assert a != b, "Each sign-in needs an independently revocable token"
claims = jwt.decode(a, signing_secret(), algorithms=["HS256"], issuer=TOKEN_ISSUER, audience=TOKEN_AUDIENCE)
assert claims["exp"] - claims["iat"] == 1800
assert client.post("/auth/logout", headers=headers(a)).status_code == 204
assert client.get("/auth/me", headers=headers(a)).status_code == 401
assert client.get("/auth/me", headers=headers(b)).status_code == 200
# Revocation is shared by another application client, not an in-process cache.
assert TestClient(app).get("/auth/me", headers=headers(a)).status_code == 401
connection = get_connection()
row = connection.execute("SELECT token_hash FROM auth_revoked_tokens").fetchone()
assert len(row[0]) == 64 and row[0] != a
connection.close()
changed = client.put("/auth/me/password", headers=headers(b), json={"current_password": account["password"], "new_password": "ChangedPass123!"})
assert changed.status_code == 200
assert client.get("/auth/me", headers=headers(b)).status_code == 401
new_token = changed.json()["access_token"]
assert client.get("/auth/me", headers=headers(new_token)).status_code == 200
# A password recovery must invalidate sessions just like a password change.
import hashlib
from time import time
reset_token = "r" * 43
connection = get_connection()
user_id = connection.execute("SELECT user_id FROM users WHERE username = ?", ("security",)).fetchone()[0]
connection.execute("INSERT INTO password_resets (user_id, token_hash, issued_at, expires_at) VALUES (?, ?, ?, ?)",
                   (user_id, hashlib.sha256(reset_token.encode()).hexdigest(), int(time()), int(time()) + 300))
connection.commit(); connection.close()
assert client.post("/auth/password-reset/complete", json={"token": reset_token, "password": "RecoveredPass123!"}).status_code == 204
assert client.get("/auth/me", headers=headers(new_token)).status_code == 401
assert login("RecoveredPass123!").status_code == 200
for index in range(5):
    assert login("wrong", device=str(index)).status_code == 401
assert login("RecoveredPass123!", device="different").status_code == 429
connection = get_connection()
connection.execute("UPDATE auth_login_limits SET reset_at = 0")
connection.commit(); connection.close()
assert login("RecoveredPass123!").status_code == 200
# Unknown account attempts are limited too, without revealing account existence.
for index in range(5):
    assert login("wrong", username="absent").status_code == 401
assert login("wrong", username="absent").status_code == 429
# Rotating account names does not bypass the independent source limit.
for index in range(25):
    assert login("wrong", username=f"absent{index}").status_code == 401
assert login("wrong", username="another").status_code == 429
print("Expiry, independent token rotation, persistent revocation, password invalidation and login throttling verified")
