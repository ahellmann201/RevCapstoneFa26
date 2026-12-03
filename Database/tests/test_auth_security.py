import os
from pathlib import Path
import subprocess
import sys


def test_persistent_authentication_security(tmp_path):
    database = tmp_path / "auth.sqlite"
    database.touch()
    result = subprocess.run([sys.executable, "-m", "Database.tests.auth_security_scenario"],
        cwd=Path(__file__).resolve().parents[2],
        env={**os.environ, "DB_TYPE": "sqlite", "DB_PATH": str(database), "JWT_SECRET": "isolated-security-test-key-" * 4},
        capture_output=True, text=True, timeout=90)
    assert result.returncode == 0, result.stdout + result.stderr
