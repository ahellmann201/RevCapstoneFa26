import { clearAccountCache } from "./cache.js";

export const AUTH_SESSION_EXPIRED_EVENT = "auth-session-expired";
export const AUTH_TOKEN_KEY = "authentication_token";
const LEGACY_SESSION_NOTICE_KEY = "auth_session_notice";
const SESSION_EXPIRED_MESSAGE = "Your previous sign-in is no longer valid. Please log in again.";

function clearStoredAuthToken() {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    sessionStorage.removeItem(AUTH_TOKEN_KEY);
}

function discardLegacySessionToken() {
    const legacyToken = sessionStorage.getItem(AUTH_TOKEN_KEY);
    if (!legacyToken) return;

    sessionStorage.removeItem(AUTH_TOKEN_KEY);

    if (localStorage.getItem(AUTH_TOKEN_KEY)) return;

    clearAccountCache();
    sessionStorage.setItem(LEGACY_SESSION_NOTICE_KEY, SESSION_EXPIRED_MESSAGE);
}

discardLegacySessionToken();

export function expireAuthSession(token) {
    // A delayed response from an earlier login must not clear the current session.
    if (!token || localStorage.getItem(AUTH_TOKEN_KEY) !== token) return;

    clearStoredAuthToken();
    clearAccountCache();
    sessionStorage.setItem(LEGACY_SESSION_NOTICE_KEY, SESSION_EXPIRED_MESSAGE);
    document.dispatchEvent(new Event(AUTH_SESSION_EXPIRED_EVENT));
}

export function getRequestAuthToken() {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (!token || token === "null") {
        const error = new Error("Please log in first.");
        error.status = 401;
        throw error;
    }

    return token;
}

export function consumeAuthSessionNotice() {
    const notice = sessionStorage.getItem(LEGACY_SESSION_NOTICE_KEY);
    sessionStorage.removeItem(LEGACY_SESSION_NOTICE_KEY);
    return notice;
}
