import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("../theme.js", () => ({}));
vi.mock("../api_client.js", () => ({}));
vi.mock("../language.js", () => ({ initializeLanguage: vi.fn(), syncAccountLanguage: vi.fn() }));
vi.mock("../authentication.js", () => ({
    clearAuthToken: vi.fn(), getAuthToken: () => null, logOut: vi.fn(), setAuthToken: vi.fn(),
}));
vi.mock("../data_handling.js", () => ({ addPfpToContainer: vi.fn() }));
vi.mock("../popups.js", () => ({
    createAuthPopup: vi.fn(), openAuthPopup: vi.fn(), createLogoutPopup: vi.fn(), showLogOutPopup: vi.fn(),
}));
vi.mock("../reconnect.js", () => ({ retryConnection: vi.fn() }));
vi.mock("../AuthSession.js", () => ({
    AUTH_SESSION_EXPIRED_EVENT: "auth-session-expired",
    consumeAuthSessionNotice: vi.fn(),
}));
import { loadNavbar, openSidebar } from "../navbar.js";
import { createAuthPopup, openAuthPopup } from "../popups.js";
import { AUTH_SESSION_EXPIRED_EVENT, consumeAuthSessionNotice } from "../AuthSession.js";

let media;
let resizeObservers;

class MockResizeObserver {
    constructor(callback) {
        this.callback = callback;
        this.observe = vi.fn();
        this.disconnect = vi.fn();
        resizeObservers.push(this);
    }
}

function setArrowReferenceBounds(profileLeft, profileWidth, arrowContainerLeft) {
    const profilePicture = document.getElementById("profile-picture-container");
    const arrowContainer = document.querySelector(".dropdown_arrow_container");
    const profileBounds = new DOMRect(profileLeft, 20, profileWidth, profileWidth);
    const arrowContainerBounds = new DOMRect(arrowContainerLeft, 72, 168, 22);
    vi.spyOn(profilePicture, "getBoundingClientRect").mockReturnValue(profileBounds);
    vi.spyOn(arrowContainer, "getBoundingClientRect").mockReturnValue(arrowContainerBounds);
}

beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    resizeObservers = [];
    vi.stubGlobal("ResizeObserver", MockResizeObserver);
    consumeAuthSessionNotice.mockReturnValue(null);
    createAuthPopup.mockImplementation(type => {
        const popupId = `${type}_popup`;
        if (document.getElementById(popupId)) return;
        const popup = document.createElement("dialog");
        popup.id = popupId;
        const title = document.createElement("h2");
        title.id = `${type}_title`;
        popup.append(title);
        document.body.append(popup);
    });
    document.body.className = "";
    document.body.innerHTML = "<navbar></navbar><main>Content</main>";
    media = { matches: false, addEventListener: vi.fn() };
    vi.stubGlobal("matchMedia", () => media);
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
});

it("opens the mobile drawer and closes it with Escape or its backdrop", () => {
    loadNavbar();
    const sidebar = document.getElementById("sidebar");
    const toggle = document.getElementById("hamburger-button");
    expect(sidebar.inert).toBe(true);
    toggle.click();
    expect(sidebar.inert).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("sidebar-backdrop").hidden).toBe(false);
    document.getElementById("close-sidebar-button").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(sidebar.inert).toBe(true);
    expect(document.activeElement).toBe(toggle);
    openSidebar();
    document.getElementById("sidebar-backdrop").click();
    expect(document.body.classList.contains("navigation-open")).toBe(false);
});

it("keeps desktop navigation accessible and resets the drawer on resize", () => {
    media.matches = true;
    loadNavbar();
    expect(document.getElementById("sidebar").inert).toBe(false);
    expect(document.getElementById("sidebar-backdrop").hidden).toBe(true);
    media.matches = false;
    media.addEventListener.mock.calls[0][1]();
    expect(document.getElementById("sidebar").inert).toBe(true);
    expect(document.body.classList.contains("navigation-open")).toBe(false);
});

it("marks the active page and keeps keyboard focus inside the open mobile drawer", () => {
    window.history.replaceState(null, "", "./events.html");
    loadNavbar();
    expect(document.getElementById("events-button").getAttribute("aria-current")).toBe("page");
    openSidebar();
    document.getElementById("sidebar-login-button").focus();
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    expect(document.activeElement.id).toBe("close-sidebar-button");
});

it("shows working destinations and marks game screens under Games", () => {
    window.history.replaceState(null, "", "./game.html");
    loadNavbar();
    expect(document.getElementById("games-button").getAttribute("aria-current")).toBe("page");
    expect(document.getElementById("start-game-nav-button")).not.toBeNull();
    for (const id of ["sessions-button", "ciclops-button", "smart-button", "smart-watch-button"]) {
        expect(document.getElementById(id)).toBeNull();
    }
});


function swipe(target, dx, dy = 0, cancel = false) {
    const touch = { identifier: 1, clientX: 220, clientY: 220 };
    const start = new Event("touchstart", { bubbles: true });
    Object.defineProperty(start, "touches", { value: [touch] });
    target.dispatchEvent(start);
    const end = new Event(cancel ? "touchcancel" : "touchend", { bubbles: true });
    Object.defineProperties(end, {
        touches: { value: [] },
        changedTouches: { value: [{ ...touch, clientX: 220 + dx, clientY: 220 + dy }] },
    });
    target.dispatchEvent(end);
}
it("opens with a right swipe and closes with a left swipe on mobile", () => {
    loadNavbar();
    swipe(document.querySelector("main"), 110);
    expect(document.getElementById("sidebar").inert).toBe(false);
    swipe(document.querySelector(".sidebar-brand"), -110);
    expect(document.getElementById("sidebar").inert).toBe(true);
});
it("ignores scrolling, cancelled gestures, controls, game lane and desktop swipes", () => {
    loadNavbar();
    const main = document.querySelector("main");
    main.innerHTML = '<input><div class="lane_panel">Lane</div><div class="table">Table</div>';
    const table = main.querySelector(".table");
    table.style.overflowX = "auto";
    Object.defineProperty(table, "scrollWidth", { value: 500 });
    Object.defineProperty(table, "clientWidth", { value: 200 });
    swipe(main, 20);
    swipe(main, 80, 160);
    swipe(main, 110, 0, true);
    swipe(main.querySelector("input"), 110);
    swipe(main.querySelector(".lane_panel"), 110);
    swipe(table, 110);
    expect(document.getElementById("sidebar").inert).toBe(true);
    media.matches = true;
    swipe(main, 110);
    expect(document.body.classList.contains("navigation-open")).toBe(false);
});

it.each([
    { layout: "narrow screen", profileLeft: 260, profileWidth: 44, containerLeft: 134, expectedOffset: 148 },
    { layout: "wide screen", profileLeft: 1100, profileWidth: 44, containerLeft: 996, expectedOffset: 126 },
    { layout: "offset container", profileLeft: 560, profileWidth: 64, containerLeft: 450, expectedOffset: 142 },
])("centers the account-menu arrow on the profile picture in a $layout", ({
    profileLeft, profileWidth, containerLeft, expectedOffset,
}) => {
    loadNavbar();
    setArrowReferenceBounds(profileLeft, profileWidth, containerLeft);
    const profilePicture = document.getElementById("profile-picture-container");
    const dropdown = document.getElementById("pfp-dropdown");

    profilePicture.click();

    expect(dropdown.classList.contains("pfp_dropdown_active")).toBe(true);
    expect(dropdown.style.getPropertyValue("--pfp-arrow-offset")).toBe(`${expectedOffset}px`);
    profilePicture.click();
    expect(dropdown.classList.contains("pfp_dropdown_inactive")).toBe(true);
});

it("updates the arrow when the open menu's layout changes", () => {
    loadNavbar();
    setArrowReferenceBounds(260, 44, 134);
    const profilePicture = document.getElementById("profile-picture-container");
    const dropdown = document.getElementById("pfp-dropdown");
    const observer = resizeObservers[0];
    profilePicture.click();

    setArrowReferenceBounds(1100, 44, 996);
    observer.callback();

    expect(dropdown.style.getPropertyValue("--pfp-arrow-offset")).toBe("126px");
    const observedElements = observer.observe.mock.calls.map(([element]) => element);
    expect(observedElements).toEqual(expect.arrayContaining([
        document.querySelector("#navbar .navbar_body"), profilePicture, dropdown,
    ]));
});

it("waits to measure a hidden menu until it is reopened", () => {
    loadNavbar();
    setArrowReferenceBounds(260, 44, 134);
    const profilePicture = document.getElementById("profile-picture-container");
    const dropdown = document.getElementById("pfp-dropdown");
    profilePicture.click();
    profilePicture.click();
    setArrowReferenceBounds(560, 64, 450);
    profilePicture.getBoundingClientRect.mockClear();

    resizeObservers[0].callback();

    expect(profilePicture.getBoundingClientRect).not.toHaveBeenCalled();
    profilePicture.click();
    expect(dropdown.style.getPropertyValue("--pfp-arrow-offset")).toBe("142px");
});

it("disconnects the previous layout observer when rebuilding the navbar", () => {
    loadNavbar();
    const previousObserver = resizeObservers[0];

    loadNavbar();

    expect(previousObserver.disconnect).toHaveBeenCalledOnce();
    const currentObserver = resizeObservers[1];
    const profilePicture = document.getElementById("profile-picture-container");
    expect(currentObserver.observe).toHaveBeenCalledWith(profilePicture);
});

it("opens the login dialog with the session notice after a reload", () => {
    const notice = "Your session has expired or is no longer valid. Please log in again.";
    consumeAuthSessionNotice.mockReturnValueOnce(notice);

    loadNavbar();

    const message = document.querySelector("#login_popup [role=status]");
    expect(message.textContent).toBe(notice);
    expect(openAuthPopup).toHaveBeenCalledExactlyOnceWith("login_popup");
    loadNavbar();
    expect(openAuthPopup).toHaveBeenCalledOnce();
    expect(document.querySelectorAll("#login_popup [role=status]")).toHaveLength(1);
});

it("does not open the login dialog when there is no session notice", () => {
    loadNavbar();

    expect(openAuthPopup).not.toHaveBeenCalled();
    expect(document.querySelector("#login_popup [role=status]")).toBeNull();
});

it("registers only one reload handler when the navbar is rebuilt", () => {
    loadNavbar();
    loadNavbar();
    const reload = vi.fn();
    vi.stubGlobal("window", { location: { reload } });

    document.dispatchEvent(new Event(AUTH_SESSION_EXPIRED_EVENT));

    expect(reload).toHaveBeenCalledOnce();
});

it("keeps Ciclopes selected while viewing its saved pose preview", () => {
    window.history.replaceState(null, "", "./pose-test.html");
    loadNavbar();
    expect(document.getElementById("ciclopes-button").getAttribute("aria-current")).toBe("page");
});

it("closes from a left swipe on the blank backdrop without changing the page", () => {
    loadNavbar(); openSidebar();
    swipe(document.getElementById("sidebar-backdrop"), -110);
    expect(document.body.classList.contains("navigation-open")).toBe(false);
    expect(document.getElementById("sidebar").inert).toBe(true);
});
it("leaves calendar gestures to the calendar", () => {
    loadNavbar();
    document.querySelector("main").dataset.swipeNavigation = "true";
    swipe(document.querySelector("main"), 110);
    expect(document.body.classList.contains("navigation-open")).toBe(false);
});
