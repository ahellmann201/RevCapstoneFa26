import { snapshotGuestGame, restoreGuestGame } from "./cache.js";

export const AUTH_SESSION_EXPIRED_EVENT = "auth-session-expired";
const SESSION_NOTICE_KEY = "auth_session_notice";
const SESSION_EXPIRED_MESSAGE = "Your session has expired or is no longer valid. Please log in again.";
const MILLISECONDS_PER_SECOND = 1000;

function hasTokenExpired(token) {
    try {
        const encodedPayload = token.split(".")[1];
        const base64Payload = encodedPayload.replace(/-/g, "+").replace(/_/g, "/");
        const payload = JSON.parse(atob(base64Payload));
        const expiresAt = payload.exp * MILLISECONDS_PER_SECOND;

        // This only avoids requests with expired tokens; the API still verifies credentials.
        return typeof payload.exp === "number" && Date.now() >= expiresAt;
    } catch {
        // Let the API reject malformed or unrecognized credentials.
        return false;
    }
}

export function expireAuthSession(token) {
    // A delayed response from an earlier login must not clear the current session.
    if (!token || sessionStorage.getItem("authentication_token") !== token) return;

    const localGame = snapshotGuestGame(false);
    sessionStorage.clear();
    restoreGuestGame(localGame);
    sessionStorage.setItem(SESSION_NOTICE_KEY, SESSION_EXPIRED_MESSAGE);
    document.dispatchEvent(new Event(AUTH_SESSION_EXPIRED_EVENT));
}

export function getRequestAuthToken() {
    const token = sessionStorage.getItem("authentication_token");
    if (!token || token === "null") {
        const error = new Error("Please log in first.");
        error.status = 401;
        throw error;
    }

    if (hasTokenExpired(token)) {
        expireAuthSession(token);
        const error = new Error(SESSION_EXPIRED_MESSAGE);
        error.status = 401;
        throw error;
    }

    return token;
}

export function consumeAuthSessionNotice() {
    const notice = sessionStorage.getItem(SESSION_NOTICE_KEY);
    sessionStorage.removeItem(SESSION_NOTICE_KEY);
    return notice;
}
