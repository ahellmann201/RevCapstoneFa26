import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../database.js", () => ({ request: vi.fn() }));
vi.mock("../navbar.js", () => ({ loadNavbar: vi.fn() }));
vi.mock("../authentication.js", () => ({
    getAuthToken: () => sessionStorage.getItem("authentication_token"),
}));
import { request } from "../database.js";

const PASSWORD_PAGE_HTML = readFileSync("frontend/reset_password.html", "utf8");
const CURRENT_PASSWORD = "current-password";
const NEW_PASSWORD = "new-password";

let form;
let currentPassword;
let newPassword;
let confirmPassword;
let submitButton;
let status;

function fillPasswords(confirmation = NEW_PASSWORD) {
    currentPassword.value = CURRENT_PASSWORD;
    newPassword.value = NEW_PASSWORD;
    confirmPassword.value = confirmation;
}

function submitPasswordChange() {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();
    sessionStorage.clear();
    sessionStorage.setItem("authentication_token", "old-token");
    const page = new DOMParser().parseFromString(PASSWORD_PAGE_HTML, "text/html");
    document.body.innerHTML = page.body.innerHTML;
    form = document.getElementById("change-password-form");
    currentPassword = document.getElementById("current-password");
    newPassword = document.getElementById("new-password");
    confirmPassword = document.getElementById("confirm-password");
    submitButton = document.getElementById("submit-password-change");
    status = document.getElementById("password-status");
});

afterEach(() => {
    vi.unstubAllGlobals();
    sessionStorage.clear();
});

it("requires a signed-in account to show the password-change form", async () => {
    sessionStorage.clear();

    await import("../password_reset.js");

    expect(form.hidden).toBe(true);
    expect(status.textContent).toBe("Please log in to change your password.");
    expect(request).not.toHaveBeenCalled();
});

it("rejects mismatched passwords before sending a request", async () => {
    await import("../password_reset.js");
    fillPasswords("different-password");

    submitPasswordChange();

    expect(status.textContent).toBe("The new passwords do not match.");
    expect(status.dataset.state).toBe("error");
    expect(confirmPassword.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(confirmPassword);
    expect(request).not.toHaveBeenCalled();
    expect(submitButton.disabled).toBe(false);
});

it("changes the password, stores the replacement token, and clears sensitive fields", async () => {
    request.mockResolvedValue({ access_token: "replacement-token" });
    await import("../password_reset.js");
    fillPasswords();
    const visibilityButtons = document.querySelectorAll(".password_visibility");
    for (const button of visibilityButtons) button.click();
    expect(newPassword.type).toBe("text");

    submitPasswordChange();

    await vi.waitFor(() => expect(status.dataset.state).toBe("success"));
    expect(request).toHaveBeenCalledExactlyOnceWith("/auth/me/password", {
        method: "PUT",
        body: JSON.stringify({
            current_password: CURRENT_PASSWORD,
            new_password: NEW_PASSWORD,
        }),
    });
    expect(sessionStorage.getItem("authentication_token")).toBe("replacement-token");
    expect(status.textContent).toBe("Your password has been changed.");
    expect(form.hidden).toBe(false);
    expect(submitButton.disabled).toBe(false);
    for (const input of [currentPassword, newPassword, confirmPassword]) {
        expect(input.value).toBe("");
        expect(input.type).toBe("password");
    }
    for (const button of visibilityButtons) {
        expect(button.getAttribute("aria-pressed")).toBe("false");
        expect(button.getAttribute("aria-label")).toBe("Show password");
    }
});

it("prevents duplicate submissions while a password change is pending", async () => {
    let resolveRequest;
    const pendingRequest = new Promise(resolve => { resolveRequest = resolve; });
    request.mockReturnValue(pendingRequest);
    await import("../password_reset.js");
    fillPasswords();

    submitPasswordChange();
    submitPasswordChange();

    expect(submitButton.disabled).toBe(true);
    expect(request).toHaveBeenCalledOnce();
    resolveRequest({ access_token: "replacement-token" });
    await vi.waitFor(() => expect(submitButton.disabled).toBe(false));
});

it("clears the mismatch error when corrected passwords are submitted", async () => {
    request.mockResolvedValue({ access_token: "replacement-token" });
    await import("../password_reset.js");
    fillPasswords("different-password");
    submitPasswordChange();

    confirmPassword.value = NEW_PASSWORD;
    submitPasswordChange();

    await vi.waitFor(() => expect(status.dataset.state).toBe("success"));
    expect(confirmPassword.hasAttribute("aria-invalid")).toBe(false);
    expect(request).toHaveBeenCalledOnce();
});

it("keeps the form and credentials available for retry after a server failure", async () => {
    request.mockRejectedValue(new Error("Current password is incorrect"));
    await import("../password_reset.js");
    fillPasswords();

    submitPasswordChange();

    await vi.waitFor(() => expect(status.textContent).toBe("Current password is incorrect"));
    expect(status.dataset.state).toBe("error");
    expect(form.hidden).toBe(false);
    expect(submitButton.disabled).toBe(false);
    expect(newPassword.value).toBe(NEW_PASSWORD);
    expect(sessionStorage.getItem("authentication_token")).toBe("old-token");
});

it("asks the user to sign in when the session expires during submission", async () => {
    request.mockImplementation(async () => {
        sessionStorage.removeItem("authentication_token");
        throw new Error("Unauthorized");
    });
    await import("../password_reset.js");
    fillPasswords();

    submitPasswordChange();

    await vi.waitFor(() => expect(form.hidden).toBe(true));
    expect(status.textContent).toBe("Your session expired. Please log in to change your password.");
    expect(submitButton.disabled).toBe(false);
});

it.each([null, {}])("reports a missing replacement token without claiming success (%s)", async (result) => {
    request.mockResolvedValue(result);
    await import("../password_reset.js");
    fillPasswords();

    submitPasswordChange();

    await vi.waitFor(() => expect(status.dataset.state).toBe("error"));
    expect(status.textContent).toContain("the session could not be refreshed");
    expect(sessionStorage.getItem("authentication_token")).toBe("old-token");
    expect(submitButton.disabled).toBe(false);
});

it("returns to account settings when the user cancels", async () => {
    const location = { href: "./reset_password.html" };
    vi.stubGlobal("window", { location });
    await import("../password_reset.js");

    document.getElementById("cancel-password-change").click();

    expect(location.href).toBe("./account_settings.html");
    expect(request).not.toHaveBeenCalled();
});
