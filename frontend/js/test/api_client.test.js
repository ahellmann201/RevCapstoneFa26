import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import * as Cache from "../cache.js";
import { AUTH_SESSION_EXPIRED_EVENT, consumeAuthSessionNotice } from "../AuthSession.js";

const TOKEN_LIFETIME_SECONDS = 60;

function createResponse(status, detail = "Request rejected") {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => ({ detail }),
    };
}

beforeEach(() => {
    sessionStorage.clear();
    vi.stubEnv("VITE_API_BASE_URL", "");
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
    vi.restoreAllMocks();
    sessionStorage.clear();
});

describe("API requests use the shared HTTPS backend", () => {
    for (const hostname of ["localhost", "10.127.37.132", "192.168.1.20"]) {
        it(`uses the hosted API when the website runs on ${hostname}`, async () => {
            vi.stubGlobal("window", { location: { hostname } });
            const fetchMock = vi.fn().mockResolvedValue({
                ok: true,
                status: 200,
                json: async () => ({ status: "ok" }),
            });
            vi.stubGlobal("fetch", fetchMock);
            const { testPython } = await import("../api_client.js");
            await testPython();
            expect(fetchMock).toHaveBeenCalledTimes(1);
            expect(fetchMock.mock.calls[0][0]).toBe("https://api.revmetrix.io/health");
        });
    }
});

it("keeps local game progress when an expired token clears account data", async () => {
    sessionStorage.clear();
    Cache.setActiveGameId("local-game");
    Cache.setGameState("local-game", { currentFrame: 1 });
    Cache.addGameFrame("local-game", "frame");
    Cache.addFrameShot("frame", "shot");
    Cache.setShotResult("shot", { pins: 10, foul: false });
    sessionStorage.setItem("authentication_token", "expired");
    Cache.setUsername("old-account");
    vi.stubGlobal("window", { location: { hostname: "localhost" } });
    vi.stubGlobal("fetch", vi.fn(async () => ({
        ok: false, status: 401, json: async () => ({ detail: "Expired token" }),
    })));
    const { request } = await import("../api_client.js");
    await expect(request("/auth/me")).rejects.toThrow("Expired token");
    expect(sessionStorage.getItem("authentication_token")).toBeNull();
    expect(Cache.getUsername()).toBeNull();
    expect(Cache.getActiveGameId()).toBe("local-game");
    expect(Cache.getShotResult("shot").pins).toBe(10);
});


it("uses the local proxy when explicitly selected by the launcher", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "/api");
    const fetchMock = vi.fn().mockResolvedValue({
        ok: true, status: 200, json: async () => ({ status: "ok" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { testPython } = await import("../api_client.js");
    await testPython();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/health");
});

it("blocks concurrent expired-session requests before they reach the network", async () => {
    const expiredPayload = btoa(JSON.stringify({ exp: 1 }));
    sessionStorage.setItem("authentication_token", `header.${expiredPayload}.signature`);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const dispatchEvent = vi.spyOn(document, "dispatchEvent");
    const { request } = await import("../api_client.js");
    const paths = ["/auth/me", "/statistics?recent_limit=3", "/auth/me/home-layout", "/events"];

    const requests = paths.map(path => request(path));
    const results = await Promise.allSettled(requests);

    for (const result of results) {
        expect(result.status).toBe("rejected");
        expect(result.reason.status).toBe(401);
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(dispatchEvent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        type: AUTH_SESSION_EXPIRED_EVENT,
    }));
    expect(sessionStorage.getItem("authentication_token")).toBeNull();
});

it("sends a valid token as a bearer credential", async () => {
    const futureExpiry = Math.floor(Date.now() / 1000) + TOKEN_LIFETIME_SECONDS;
    const payload = btoa(JSON.stringify({ exp: futureExpiry }));
    const token = `header.${payload}.signature`;
    sessionStorage.setItem("authentication_token", token);
    const fetchMock = vi.fn().mockResolvedValue(createResponse(200));
    vi.stubGlobal("fetch", fetchMock);
    const { request } = await import("../api_client.js");

    await request("/auth/me");

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.revmetrix.io/auth/me");
    expect(options.headers.get("Authorization")).toBe(`Bearer ${token}`);
    expect(sessionStorage.getItem("authentication_token")).toBe(token);
});

it("clears a server-rejected session once when requests fail concurrently", async () => {
    sessionStorage.setItem("authentication_token", "revoked-token");
    const fetchMock = vi.fn().mockResolvedValue(createResponse(401));
    vi.stubGlobal("fetch", fetchMock);
    const dispatchEvent = vi.spyOn(document, "dispatchEvent");
    const { request } = await import("../api_client.js");

    const requests = [request("/auth/me"), request("/events")];
    const results = await Promise.allSettled(requests);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const result of results) {
        expect(result.status).toBe("rejected");
        expect(result.reason.status).toBe(401);
    }
    expect(dispatchEvent).toHaveBeenCalledOnce();
    expect(consumeAuthSessionNotice()).toContain("Please log in again");
    await expect(request("/auth/me")).rejects.toThrow("Please log in first");
    expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("preserves a newer login when an old request later returns 401", async () => {
    sessionStorage.setItem("authentication_token", "old-token");
    let resolveOldResponse;
    const pendingResponse = new Promise(resolve => { resolveOldResponse = resolve; });
    const fetchMock = vi.fn().mockReturnValueOnce(pendingResponse);
    vi.stubGlobal("fetch", fetchMock);
    const { request } = await import("../api_client.js");
    const oldRequest = request("/auth/me");
    const rejectedRequest = expect(oldRequest).rejects.toMatchObject({ status: 401 });

    sessionStorage.setItem("authentication_token", "new-token");
    Cache.setUsername("new-account");
    resolveOldResponse(createResponse(401));
    await rejectedRequest;

    expect(sessionStorage.getItem("authentication_token")).toBe("new-token");
    expect(Cache.getUsername()).toBe("new-account");
    expect(consumeAuthSessionNotice()).toBeNull();
});

it("does not expire the current session when a public login request returns 401", async () => {
    sessionStorage.setItem("authentication_token", "existing-token");
    const fetchMock = vi.fn().mockResolvedValue(createResponse(401, "Invalid credentials"));
    vi.stubGlobal("fetch", fetchMock);
    const { login } = await import("../api_client.js");

    await expect(login("user", "wrong-password")).rejects.toThrow("Invalid credentials");

    const options = fetchMock.mock.calls[0][1];
    expect(options.headers.has("Authorization")).toBe(false);
    expect(sessionStorage.getItem("authentication_token")).toBe("existing-token");
    expect(consumeAuthSessionNotice()).toBeNull();
});

it.each([403, 500, 503])("retains the session on HTTP %s", async (status) => {
    sessionStorage.setItem("authentication_token", "current-token");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createResponse(status)));
    const { request } = await import("../api_client.js");

    await expect(request("/auth/me")).rejects.toMatchObject({ status });

    expect(sessionStorage.getItem("authentication_token")).toBe("current-token");
    expect(consumeAuthSessionNotice()).toBeNull();
});

it("retains the session when the network is unavailable", async () => {
    sessionStorage.setItem("authentication_token", "current-token");
    const networkError = new TypeError("Failed to fetch");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(networkError));
    const { request } = await import("../api_client.js");

    await expect(request("/auth/me")).rejects.toBe(networkError);

    expect(sessionStorage.getItem("authentication_token")).toBe("current-token");
    expect(consumeAuthSessionNotice()).toBeNull();
});

it("allows public requests even when the stored token has expired", async () => {
    const expiredPayload = btoa(JSON.stringify({ exp: 1 }));
    const expiredToken = `header.${expiredPayload}.signature`;
    sessionStorage.setItem("authentication_token", expiredToken);
    const fetchMock = vi.fn().mockResolvedValue(createResponse(200));
    vi.stubGlobal("fetch", fetchMock);
    const { testPython, login } = await import("../api_client.js");

    await testPython();
    await login("user", "password");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, options] of fetchMock.mock.calls) {
        expect(options.headers.has("Authorization")).toBe(false);
    }
    expect(sessionStorage.getItem("authentication_token")).toBe(expiredToken);
    expect(consumeAuthSessionNotice()).toBeNull();
});
