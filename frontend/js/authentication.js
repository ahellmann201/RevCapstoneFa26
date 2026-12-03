import * as Cache from "./cache.js";
import * as Database from "./database.js";
import { AUTH_TOKEN_KEY } from "./AuthSession.js";
import { getLanguage, setLanguage } from "./language.js";

export function clearAuthToken() {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    sessionStorage.removeItem(AUTH_TOKEN_KEY);
    Cache.clearAccountCache();
    window.location.reload();
    return null;
}

export function setAuthToken(token = null) {
    if (!token) {
        return clearAuthToken();
    }

    localStorage.setItem(AUTH_TOKEN_KEY, token);
    window.location.reload();
    return token;
}

export function getAuthToken(forceNoToken = false) {
    if (forceNoToken) return null;

    const token = localStorage.getItem(AUTH_TOKEN_KEY);

    return token && token !== "null" ? token : null;
}

export async function logOut() {
    const token = getAuthToken();
    if (!token) return clearAuthToken();

    const confirmButton = document.getElementById("log-out-confirm");
    const status = document.getElementById("logout-error");
    if (confirmButton) confirmButton.disabled = true;
    if (status) {
        status.textContent = "";
        status.hidden = true;
    }

    try {
        await Database.request("/auth/logout", { method: "POST" });
        localStorage.removeItem(AUTH_TOKEN_KEY);
        sessionStorage.removeItem(AUTH_TOKEN_KEY);
        Cache.clearAccountCache();
        window.location.reload();
        return true;
    } catch {
        if (status) {
            status.textContent = "Logout could not be completed remotely. Please try again.";
            status.hidden = false;
        }
        if (confirmButton) confirmButton.disabled = false;
        return false;
    }
}

export async function checkAuthToken(forceInvalid = false) {
    if (forceInvalid || !getAuthToken()) {
        return false;
    }

    try {
        await Database.getUser();
        return true;
    } catch {
        return false;
    }
}

export async function restoreStoredSession() {
    if (!getAuthToken()) {
        Cache.clearAccountCache();
        return false;
    }

    try {
        const user = await Database.getUser();
        Cache.setUserID(user.User_ID);
        Cache.setUsername(user.Username);
        Cache.setDisplayName(user.Display_Name);
        Cache.setEmail(user.Email);
        Cache.setMainhand(user.Main_Hand);
        setLanguage(user.Main_Language ?? "en");
        sessionStorage.setItem("canReachDatabase", "true");
        return true;
    } catch (error) {
        // api_client clears the token only for an explicit 401; network errors keep it.
        if (error.status !== 401) {
            sessionStorage.setItem("canReachDatabase", "false");
        }
        return false;
    }
}

async function completeLogin(username, password) {
    const result = await Database.login(username, password);

    if (!result.access_token) {
        throw new Error("The API did not return an access token.");
    }

    const guestGame = Cache.snapshotGuestGame();
    Cache.clearAccountCache();
    Cache.restoreGuestGame(guestGame);

    localStorage.setItem(AUTH_TOKEN_KEY, result.access_token);

    try {
        const user = await Database.getUser();

        Cache.setUserID(user.User_ID);
        Cache.setUsername(user.Username);
        Cache.setDisplayName(user.Display_Name);
        Cache.setEmail(user.Email);
        Cache.setMainhand(user.Main_Hand);
        setLanguage(user.Main_Language ?? "en");

        sessionStorage.setItem("canReachDatabase", "true");
    } catch (error) {
        Cache.clearAccountCache();
        Cache.restoreGuestGame(guestGame);
        throw error;
    }

    window.location.reload();
}

export async function submitAuth(type = "login") {
    const isSignup = type === "signup";
    const popup = document.getElementById(`${type}_popup`);
    const button = popup?.querySelector(".popup_primary");

    if (button?.disabled) return;

    if (button) button.disabled = true;

    const loginError = document.getElementById("login-error");
    if (loginError) {
        loginError.textContent = "";
        loginError.hidden = true;
    }

    let accountCreated = false;

    try {
        const password = document.getElementById(
            `${type}_password`,
        )?.value ?? "";

        if (isSignup) {
            const username = document.getElementById(
                "signup_username",
            )?.value.trim() ?? "";

            const email = document.getElementById(
                "signup_email",
            )?.value.trim().toLowerCase() ?? "";

            const displayName = document.getElementById(
                "signup_display_name",
            )?.value.trim() ?? "";

            if (!username || !email || !password) {
                throw new Error(
                    "Enter a username, email, and password.",
                );
            }

            if (password.length < 8 || password.length > 128) {
                throw new Error(
                    "Use a password between 8 and 128 characters.",
                );
            }

            await Database.createAccount(
                username,
                email,
                password,
                displayName,
                getLanguage(),
            );

            accountCreated = true;
            await completeLogin(username, password);
        } else {
            // Retain the existing element ID for popup compatibility.
            const username = document.getElementById(
                "login_email",
            )?.value.trim() ?? "";

            if (!username || !password) {
                throw new Error(
                    "Enter your app username and password.",
                );
            }

            await completeLogin(username, password);
        }
    } catch (error) {
        const prefix = accountCreated
            ? "Your account was created, but login failed. Try logging in. "
            : "";

        if (type === "login" && loginError) {
            loginError.textContent = prefix + error.message;
            loginError.hidden = false;
        } else {
            window.alert(prefix + error.message);
        }
    } finally {
        if (button) button.disabled = false;
    }
}

window.clearAuthToken = clearAuthToken;
window.setAuthToken = setAuthToken;
window.getAuthToken = getAuthToken;
window.logOut = logOut;
