import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Cache from "../cache.js";
import {
    AUTH_SESSION_EXPIRED_EVENT,
    consumeAuthSessionNotice,
    expireAuthSession,
    getRequestAuthToken,
} from "../AuthSession.js";

const CURRENT_TIME = new Date("2026-12-01T12:00:00Z");
const CURRENT_TIME_SECONDS = CURRENT_TIME.getTime() / 1000;
const SESSION_MESSAGE = "Your session has expired or is no longer valid. Please log in again.";

function createToken(claims) {
    const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
    return `header.${payload}.signature`;
}

beforeEach(() => {
    sessionStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(CURRENT_TIME);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    sessionStorage.clear();
});

describe("request credentials", () => {
    it.each([null, "", "null"])("rejects a missing token (%s) without announcing expiry", (token) => {
        if (token !== null) sessionStorage.setItem("authentication_token", token);
        const dispatchEvent = vi.spyOn(document, "dispatchEvent");

        expect(getRequestAuthToken).toThrow(expect.objectContaining({
            message: "Please log in first.",
            status: 401,
        }));
        expect(dispatchEvent).not.toHaveBeenCalled();
        expect(consumeAuthSessionNotice()).toBeNull();
    });

    it("accepts a token until its exact expiration time", () => {
        const token = createToken({ exp: CURRENT_TIME_SECONDS + 1 });
        sessionStorage.setItem("authentication_token", token);

        vi.advanceTimersByTime(999);
        expect(getRequestAuthToken()).toBe(token);
        vi.advanceTimersByTime(1);
        expect(getRequestAuthToken).toThrow(expect.objectContaining({ status: 401 }));
        expect(sessionStorage.getItem("authentication_token")).toBeNull();
        expect(consumeAuthSessionNotice()).toBe(SESSION_MESSAGE);
    });

    it("rejects a token that was already expired when the page opened", () => {
        const token = createToken({ exp: CURRENT_TIME_SECONDS - 1 });
        sessionStorage.setItem("authentication_token", token);

        expect(getRequestAuthToken).toThrow(SESSION_MESSAGE);
        expect(sessionStorage.getItem("authentication_token")).toBeNull();
    });

    it.each([
        "opaque-token",
        "header.%%%.signature",
        "header.bm90LWpzb24.signature",
        createToken({ sub: "42" }),
        createToken({ exp: "1" }),
    ])("leaves unrecognized credentials for the API to validate: %s", (token) => {
        sessionStorage.setItem("authentication_token", token);

        expect(getRequestAuthToken()).toBe(token);
        expect(consumeAuthSessionNotice()).toBeNull();
    });
});

describe("invalid session cleanup", () => {
    it("preserves the active account game's progress while removing account data", () => {
        const gameState = { currentFrame: 2, userID: 42, database: { game: 123 } };
        const shotResult = { pins: 7, foul: false };
        sessionStorage.setItem("authentication_token", "old-token");
        Cache.setUsername("old-account");
        Cache.setUserID(42);
        Cache.setActiveGameId("active-game");
        Cache.setGameState("active-game", gameState);
        Cache.addGameFrame("active-game", "frame");
        Cache.addFrameShot("frame", "shot");
        Cache.setPinLeave("shot", [7, 8, 10]);
        Cache.setShotResult("shot", shotResult);
        Cache.setGameState("unrelated-game", { currentFrame: 1 });

        expireAuthSession("old-token");

        expect(sessionStorage.getItem("authentication_token")).toBeNull();
        expect(Cache.getUsername()).toBeNull();
        expect(Cache.getUserID()).toBeNull();
        expect(Cache.getActiveGameId()).toBe("active-game");
        expect(Cache.getGameState("active-game")).toEqual(gameState);
        expect(Cache.getGameFrames("active-game")).toEqual(["frame"]);
        expect(Cache.getFrameShots("frame")).toEqual(["shot"]);
        expect(Cache.getPinLeave("shot")).toEqual([7, 8, 10]);
        expect(Cache.getShotResult("shot")).toEqual(shotResult);
        expect(Cache.getGameState("unrelated-game")).toBeNull();
    });

    it("announces expiry only once and makes the notice available for one page load", () => {
        sessionStorage.setItem("authentication_token", "old-token");
        const observedSessionStates = [];
        const handleExpiry = () => {
            observedSessionStates.push(sessionStorage.getItem("authentication_token"));
        };
        document.addEventListener(AUTH_SESSION_EXPIRED_EVENT, handleExpiry);

        try {
            expireAuthSession("old-token");
            expireAuthSession("old-token");

            expect(observedSessionStates).toEqual([null]);
            expect(consumeAuthSessionNotice()).toBe(SESSION_MESSAGE);
            expect(consumeAuthSessionNotice()).toBeNull();
        } finally {
            document.removeEventListener(AUTH_SESSION_EXPIRED_EVENT, handleExpiry);
        }
    });

    it.each(["old-token", null])("does not clear a new login for a stale token (%s)", (token) => {
        sessionStorage.setItem("authentication_token", "new-token");
        Cache.setUsername("new-account");
        const dispatchEvent = vi.spyOn(document, "dispatchEvent");

        expireAuthSession(token);

        expect(sessionStorage.getItem("authentication_token")).toBe("new-token");
        expect(Cache.getUsername()).toBe("new-account");
        expect(dispatchEvent).not.toHaveBeenCalled();
        expect(consumeAuthSessionNotice()).toBeNull();
    });
});
