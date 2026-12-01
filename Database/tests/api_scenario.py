"""Shared API contract exercised against real SQLite and SQL Server databases."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch


def run_scenario(usernames):
    # No developer .env or remote connection is used by this scenario.
    with patch("dotenv.load_dotenv", return_value=False):
        from Database.api.main import app
    from fastapi.testclient import TestClient
    with TestClient(app) as client:
        def register(username):
            response = client.post("/auth/register", json={
                "display_name": username, "username": username,
                "email": username + "@example.com", "password": "OfflineTest123!"})
            assert response.status_code == 201, response.text
            response = client.post("/auth/login", json={"username": username, "password": "OfflineTest123!"})
            assert response.status_code == 200, response.text
            return {"Authorization": "Bearer " + response.json()["access_token"]}
        owner, other = register(usernames[0]), register(usernames[1])
        assert client.get("/auth/me", headers=owner).json()["main_language"] == "en"
        for language in ("es", "fr", "de", "zh-CN", "en"):
            response = client.put("/auth/me/language", headers=owner,
                json={"main_language": language})
            assert response.status_code == 200, response.text
            assert response.json()["main_language"] == language
            assert client.get("/auth/me", headers=owner).json()["main_language"] == language
            assert client.get("/auth/me", headers=other).json()["main_language"] == "en"
        assert client.put("/auth/me/language", json={"main_language": "es"}).status_code == 401
        assert client.put("/auth/me/language", headers=owner,
            json={"main_language": "unknown"}).status_code == 422
        assert client.put("/auth/me/language", headers=owner,
            json={"main_language": "es", "user_id": 999}).status_code == 422
        def post(path, payload, headers=owner):
            response = client.post(path, json=payload, headers=headers)
            assert response.status_code == 201, response.text
            return response.json()
        def listing(path):
            response = client.get(path, headers=owner)
            assert response.status_code == 200, response.text
            return response.json()

        establishment = post("/establishments", {"establishment_name": "Demo Lanes", "nickname": "Home",
            "type": "Bowling", "phone": "555-0100", "home_house": True, "enabled": True})
        assert listing("/establishments")[0]["nickname"] == "Home"
        payload = {k: v for k, v in establishment.items() if k not in {"user_id", "establishment_id"}}
        payload["nickname"] = "Updated"
        response = client.put(f"/establishments/{establishment['establishment_id']}", headers=owner, json=payload)
        assert response.status_code == 200, response.text
        assert response.json()["nickname"] == "Updated"

        ball = post("/balls", {"ball_name": "Demo Ball", "weight": 14})
        event = post("/events", {"event_name": "Practice", "event_date": "2026-12-15"})
        assert event["event_date"] == "2026-12-15"
        assert client.post("/events", headers=owner, json={"event_name": "Invalid", "event_date": "2026-02-30"}).status_code == 422
        assert client.put(f"/events/{event['event_id']}", headers=other, json={"event_name": "Other", "event_date": "2026-12-16"}).status_code == 404
        response = client.put(f"/events/{event['event_id']}", headers=owner, json={"event_name": "Practice"})
        assert response.json()["event_date"] == "2026-12-15"
        response = client.put(f"/events/{event['event_id']}", headers=owner, json={"event_name": "Practice", "event_date": "2026-12-16"})
        assert response.json()["event_date"] == "2026-12-16"
        session = post("/sessions", {"event_id": event["event_id"], "date_time": "2026-10-29T12:00:00Z",
            "establishment_id": establishment["establishment_id"]})
        game = post("/games", {"session_id": session["session_id"], "game_number": 1})
        nickname_url = f"/games/{game['game_id']}/nickname"
        assert client.put(nickname_url, headers=other, json={"nickname": "Not mine"}).status_code == 404
        assert client.put(nickname_url, headers=owner, json={"nickname": "x" * 101}).status_code == 422
        renamed = client.put(nickname_url, headers=owner, json={"nickname": "  Friday practice  "})
        assert renamed.status_code == 200, renamed.text
        assert listing("/games")[0]["nickname"] == "Friday practice"
        # A legacy full-game update must not erase a nickname it did not supply.
        response = client.put(f"/games/{game['game_id']}", headers=owner,
            json={"session_id": session["session_id"], "game_number": 1})
        assert response.status_code == 200, response.text
        assert response.json()["nickname"] == "Friday practice"
        assert client.put(nickname_url, headers=owner, json={"nickname": "  "}).json()["nickname"] is None
        layout_url = "/auth/me/home-layout"
        assert client.get(layout_url).status_code == 401
        assert client.get(layout_url, headers=owner).json()["updated_at"] is None
        preference = {"layout_version": 1, "layout_json": [{"id": "stats", "slot": 0}, {"id": "week", "slot": 2}]}
        response = client.put(layout_url, headers=owner, json=preference)
        assert response.status_code == 200, response.text
        assert response.json()["updated_at"] is not None
        assert client.get(layout_url, headers=owner).json()["layout_json"] == preference["layout_json"]
        assert client.get(layout_url, headers=other).json()["updated_at"] is None
        expanded = {"layout_version": 1, "layout_json": [{"id": "stats", "slot": 0, "size": "large"}]}
        assert client.put(layout_url, headers=owner, json=expanded).status_code == 200
        assert client.get(layout_url, headers=owner).json()["layout_json"] == expanded["layout_json"]
        custom_stats = {"layout_version": 1, "layout_json": [{"id": "stats", "slot": 0, "size": "large", "metrics": ["latest_score", "invalid_games"]}]}
        assert client.put(layout_url, headers=owner, json=custom_stats).status_code == 200
        assert client.get(layout_url, headers=owner).json()["layout_json"] == custom_stats["layout_json"]
        preference["layout_json"] = []
        assert client.put(layout_url, headers=owner, json=preference).status_code == 200
        assert client.get(layout_url, headers=owner).json()["layout_json"] == []
        assert client.put(layout_url, headers=owner, json={**preference, "user_id": 999}).status_code == 422
        assert client.put(layout_url, headers=owner, json={"layout_version": 2, "layout_json": []}).status_code == 422
        for entries in [[{"id": "week", "slot": 11}], [{"id": "unknown", "slot": 0}],
                        [{"id": "week", "slot": 0}, {"id": "game", "slot": 1}]]:
            assert client.put(layout_url, headers=owner, json={"layout_json": entries}).status_code == 422
        # A complete perfect game exercises retrieval, pin masks, and scoring.
        first_frame = first_shot = None
        for number in range(1, 11):
            frame = post("/frames", {"game_id": game["game_id"], "frame_number": number})
            first_frame = first_frame or frame
            for shot_number in range(1, 4 if number == 10 else 2):
                shot = post("/shots", {"frame_id": frame["frame_id"], "shot_number": shot_number,
                    "pin_leave": [], "ball_id": ball["ball_id"]})
                first_shot = first_shot or shot
        assert len(listing("/frames")) == 10
        assert len(listing("/shots")) == 12
        response = client.get("/statistics", headers=owner)
        assert response.status_code == 200, response.text
        summary = response.json()
        assert summary["completed_games"] == 1
        assert summary["average_score"] == summary["highest_score"] == 300
        assert summary["recent_games"][0]["game_id"] == game["game_id"]
        assert client.get("/statistics", headers=other).json()["completed_games"] == 0

        # Actual SELECT/UPDATE/DELETE ownership expressions execute against the selected database.
        resources = [("establishments", establishment), ("balls", ball), ("events", event),
            ("sessions", session), ("games", game), ("frames", first_frame), ("shots", first_shot)]
        keys = {"establishments": "establishment_id", "balls": "ball_id", "events": "event_id",
            "sessions": "session_id", "games": "game_id", "frames": "frame_id", "shots": "shot_id"}
        for path, record in resources:
            key = keys[path]
            url = f"/{path}/{record[key]}"
            assert client.get(url, headers=other).status_code == 404, url
            body = {k: v for k, v in record.items() if k not in {key, "user_id"}}
            assert client.put(url, json=body, headers=other).status_code == 404, url
            assert client.delete(url, headers=other).status_code == 404, url
            assert client.get("/" + path, headers=other).json() == [], path

        # A valid ID from another account must not be accepted as a parent.
        for path, body in [
            ("/sessions", {"event_id": event["event_id"]}),
            ("/games", {"session_id": session["session_id"], "game_number": 1}),
            ("/frames", {"game_id": game["game_id"], "frame_number": 1}),
            ("/shots", {"frame_id": first_frame["frame_id"], "shot_number": 1}),
        ]:
            response = client.post(path, json=body, headers=other)
            assert response.status_code == 404, response.text

        # Owner can update/delete descendants; linked balls cannot be removed.
        assert client.delete(f"/balls/{ball['ball_id']}", headers=owner).status_code == 409
        response = client.put(f"/games/{game['game_id']}", headers=owner,
            json={"session_id": session["session_id"], "game_number": 2})
        assert response.status_code == 200, response.text
        assert response.json()["game_number"] == 2
        assert client.delete(f"/games/{game['game_id']}", headers=owner).status_code == 204
        assert listing("/shots") == []
        assert listing("/frames") == []
        assert client.delete(f"/balls/{ball['ball_id']}", headers=owner).status_code == 204
        assert client.get("/statistics", headers=owner).json()["completed_games"] == 0
        assert client.put("/auth/me/display-name", json={"value": "Updated Owner"}, headers=owner).status_code == 200
        owned = post("/balls", {"ball_name": "Filter Pearl", "weight": 14, "core_type": "Symmetric"})
        post("/balls", {"ball_name": "Filter Pearl", "weight": 14, "core_type": "Symmetric"}, headers=other)
        assert [row["ball_id"] for row in listing("/balls?name_contains=PEARL&weight_min=14&weight_max=14&core_type=Symmetric")] == [owned["ball_id"]]
        assert listing("/balls?name_contains=PEARL&weight_max=13") == []
        assert client.get("/balls?weight_min=15&weight_max=14", headers=owner).status_code == 422

        foul_game = post("/games", {"session_id": session["session_id"], "game_number": 3})
        foul_frame = post("/frames", {"game_id": foul_game["game_id"], "frame_number": 1})
        foul_shot = post("/shots", {"frame_id": foul_frame["frame_id"], "shot_number": 1,
                                  "pin_leave": list(range(1, 11)), "foul": True})
        assert foul_shot["foul"] is True
        assert listing(f"/shots/{foul_shot['shot_id']}")["foul"] is True

        # Use a fake sender in both database modes; never send test emails.
        from Database.api import password_reset
        import os
        from time import time
        with patch.dict(os.environ, {"PASSWORD_RESET_URL": "https://example.com/reset_password.html",
                                    "SMTP_HOST": "fake-mail", "SMTP_FROM": "noreply@example.com"}), \
             patch.object(password_reset, "send_reset_email") as mail:
            path = "/auth/password-reset"
            requested = client.post(path + "/request", json={"email": usernames[0] + "@example.com"})
            unknown = client.post(path + "/request", json={"email": "unknown-reset@example.com"})
            assert requested.status_code == unknown.status_code == 202
            assert requested.json() == unknown.json()
            mail.assert_called_once()
            token = mail.call_args.args[1].split("#token=")[1]
            client.post(path + "/request", json={"email": usernames[0] + "@example.com"})
            mail.assert_called_once()
            payload = {"token": token, "password": "NewOfflinePassword123!"}
            with patch.object(password_reset, "time", return_value=time() + 901):
                assert client.post(path + "/complete", json=payload).status_code == 400
            start = Barrier(2)
            def redeem():
                with TestClient(app) as concurrent_client:
                    start.wait(timeout=10)
                    return concurrent_client.post(path + "/complete", json=payload).status_code

            with ThreadPoolExecutor(max_workers=2) as executor:
                attempts = [executor.submit(redeem) for _ in range(2)]
                assert sorted(attempt.result(timeout=30) for attempt in attempts) == [204, 400]
            assert client.post(path + "/complete", json=payload).status_code == 400
            assert client.get("/auth/me", headers=owner).status_code == 401
            assert client.get("/auth/me", headers=other).status_code == 200
            login = {"username": usernames[0], "password": "OfflineTest123!"}
            assert client.post("/auth/login", json=login).status_code == 401
            login["password"] = payload["password"]
            assert client.post("/auth/login", json=login).status_code == 200
