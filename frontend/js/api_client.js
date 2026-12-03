import { expireAuthSession, getRequestAuthToken } from "./AuthSession.js";
import { getDeviceId } from "./deviceIdentity.js";

// Hosted by default; the combined local launcher supplies /api via Vite.
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "https://api.revmetrix.io";

async function request(path, options = {}, authenticated = true) {
    const headers = new Headers(options.headers);
    const requestToken = authenticated ? getRequestAuthToken() : null;
    const needsDeviceId = authenticated || path === "/auth/login";

    if (needsDeviceId) {
        headers.set("X-Device-ID", await getDeviceId());
    }

    if (options.body !== undefined) {
        headers.set("Content-Type", "application/json");
    }

    if (authenticated) {
        headers.set("Authorization", `Bearer ${requestToken}`);
    }

    const response = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers,
        credentials: "omit",
    });

    const data = response.status === 204
        ? null
        : await response.json().catch(() => null);

    if (!response.ok) {
        if (response.status === 401 && authenticated) {
            expireAuthSession(requestToken);
        }

        const detail = data?.detail;

        const message = Array.isArray(detail)
            ? detail.map((issue) => {
                const field = (issue.loc ?? [])
                    .filter((part) => part !== "body")
                    .join(".");

                return `${field}: ${issue.msg}`;
            }).join("; ")
            : typeof detail === "string"
                ? detail
                : `Request failed (${response.status}).`;

        const error = new Error(message);
        error.status = response.status;
        throw error;
    }

    return data;
}

function frontendProfile(user) {
    return {
        User_ID: user.user_id,
        Username: user.username,
        Display_Name: user.display_name,
        Email: user.email,
        Main_Language: user.main_language ?? "en",
        Main_Hand:
            user.main_hand === "L" ? "left"
            : user.main_hand === "R" ? "right"
            : "both",
    };
}

export function checkResponse(response) {
    if (!response.ok) {
        throw new Error(`Request failed (${response.status}).`);
    }
}

export function testPython() {
    return request("/health", {}, false);
}

// Keep the existing function signature for frontend compatibility.
// The backend identifies the account from the token, not this argument.
export async function getUser(_userID) {
    return frontendProfile(await request("/auth/me"));
}

// The API scopes this request to the authenticated user from the bearer token.
export async function getBalls(_userID, filters = {}) {
    const query = new URLSearchParams();
    for (const key of ["weight_min", "weight_max", "core_type", "name_contains"]) {
        const value = filters[key];
        if (value !== undefined && value !== null && value !== "") {
            query.set(key, value);
        }
    }
    const balls = [];
    query.set("limit", "100");
    for (let offset = 0; ; offset += 100) {
        query.set("offset", offset);
        const page = await request(`/balls?${query}`);
        balls.push(...page);
        if (page.length < 100) return balls;
    }
}

export function createBall(_userID, ball) {
    return request("/balls", {
        method: "POST",
        body: JSON.stringify(ball),
    });
}

export function updateBall(_userID, ballID, ball) {
    return request(`/balls/${encodeURIComponent(ballID)}`, {
        method: "PUT",
        body: JSON.stringify(ball),
    });
}

export function deleteBall(_userID, ballID) {
    return request(`/balls/${encodeURIComponent(ballID)}`, {
        method: "DELETE",
    });
}

export async function getUsername(userID) {
    return (await getUser(userID)).Username;
}

export async function getDisplayName(userID) {
    return (await getUser(userID)).Display_Name;
}

export async function getMainhand(userID) {
    return (await getUser(userID)).Main_Hand;
}

export function setDisplayName(_userID, displayName) {
    return request("/auth/me/display-name", {
        method: "PUT",
        body: JSON.stringify({ value: displayName }),
    });
}

export async function login(username, password) {
    const deviceId = await getDeviceId();
    return request("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password, device_id: deviceId }),
    }, false);
}

export function createAccount(
    username,
    email,
    password,
    displayName = "",
    mainLanguage = "en",
) {
    return request("/auth/register", {
        method: "POST",
        body: JSON.stringify({
            username,
            email,
            password,
            display_name: displayName || username,
            main_hand: null,
            main_language: mainLanguage,
        }),
    }, false);
}

window.testPython = testPython;

window.setDisplayName = (displayName) =>
    setDisplayName(
        localStorage.getItem("userID"),
        displayName,
    );

export { request };
