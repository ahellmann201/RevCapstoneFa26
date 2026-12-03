/** Removes all values from session storage. */
/** Reads and writes user preferences and profile data in browser session storage. */
export function clearCache() {
    sessionStorage.clear();
}

/** Removes cached account identity while keeping preferences and local games. */
export function clearAccountCache() {
    const userID = sessionStorage.getItem("userID") ?? localStorage.getItem("userID");
    const accountGameStateKeys = [];
    const savedGameCacheKeys = [];

    for (let index = 0; index < sessionStorage.length; index += 1) {
        const key = sessionStorage.key(index);
        if (/^game\d+:state$/.test(key)) accountGameStateKeys.push(key);
        if (/^savedGame:\d+:cache$/.test(key)) savedGameCacheKeys.push(key);
    }

    for (const key of accountGameStateKeys) {
        let gameState;
        try {
            gameState = JSON.parse(sessionStorage.getItem(key));
        } catch {
            continue;
        }
        if (gameState?.userID == null && !gameState?.database?.game) continue;
        const gameID = key.match(/^game(\d+):state$/)?.[1];
        if (gameID) removeGame(gameID);
    }

    for (const key of savedGameCacheKeys) {
        sessionStorage.removeItem(key);
    }

    for (const key of [
        "userID",
        "username",
        "displayName",
        "email",
        "mainhand",
        "canReachDatabase",
    ]) {
        sessionStorage.removeItem(key);
    }
    localStorage.removeItem("userID");

    if (userID) {
        localStorage.removeItem(`revmetrix:home-layout:v1:${userID}`);
    }
}

/** Stores the username in session storage. @param {string} username */
export function setUsername(username) {
    sessionStorage.setItem("username", username);
}
/** Returns the cached username, or null when none is stored. */
export function getUsername() {
    const username = sessionStorage.getItem("username");
    if (username == null) return null;
    else return username;
}

/** Stores the display name in session storage. @param {string} displayName */
export function setDisplayName(displayName) {
    sessionStorage.setItem("displayName", displayName);
}
/** Returns the cached display name, or null when none is stored. */
export function getDisplayName() {
    const displayName = sessionStorage.getItem("displayName");
    if (displayName == null) return null;
    else return displayName;
}

/** Stores the email address in session storage. @param {string} email */
export function setEmail(email) {
    sessionStorage.setItem("email", email);
}
/** Returns the cached email address, or null when none is stored. */
export function getEmail() {
    const email = sessionStorage.getItem("email");
    if (email == null) return null;
    else return email;
}

/** Stores the mainhand preference in session storage. @param {string} mainhand */
export function setMainhand(mainhand) {
    sessionStorage.setItem("mainhand", mainhand);
}
/** Returns the cached mainhand preference, defaulting to "both". */
export function getMainhand() {
    const mainhand = sessionStorage.getItem("mainhand");
    if (mainhand == null) return "both";
    else return mainhand;
}

/** Returns whether the full display name preference is enabled. */
export function getShowFullDisplayName() {
    const showFull = sessionStorage.getItem("showFullDisplayName");
    if (showFull == null || showFull === "") return false;
    else {
        if (showFull === "true") return true;
        else return false;
    }
}
/** Stores whether to show the full display name. @param {boolean} showFull */
export function setShowFullDisplayName(showFull) {
    sessionStorage.setItem("showFullDisplayName", showFull);
}

/** Stores the pins still standing */
export function setPinLeave(shotId, leave) {
    const key = `shot${shotId}:leave`;
    sessionStorage.setItem(key, JSON.stringify(leave));
}

/** Returns the cached pins still standing, or null when none is stored. */
export function getPinLeave(shotId) {
    const key = `shot${shotId}:leave`;
    const value = sessionStorage.getItem(key);
    return value === null ? null : JSON.parse(value);
}

/** Links a shot to its frame */
export function addFrameShot(frameId, shotId) {
    const key = `frame${frameId}:shots`;
    const shots = getFrameShots(frameId);

    if (!shots.includes(shotId)) {
        shots.push(shotId);
        sessionStorage.setItem(key, JSON.stringify(shots));
    }
}

/** Returns the shot ID belonging to a frame */
export function getFrameShots(frameId) {
    const key = `frame${frameId}:shots`;
    const value = sessionStorage.getItem(key);
    return value === null ? [] : JSON.parse(value);
}

/** Links a frame to its game, in bowling order. */
export function addGameFrame(gameId, frameId) {
    const frames = getGameFrames(gameId);
    if (!frames.includes(frameId)) {
        frames.push(frameId);
        sessionStorage.setItem(`game${gameId}:frames`, JSON.stringify(frames));
    }
}

/** Returns the frame IDs belonging to a game. */
export function getGameFrames(gameId) {
    const value = sessionStorage.getItem(`game${gameId}:frames`);
    return value === null ? [] : JSON.parse(value);
}

/** Stores game progress and metadata separately from its frames and shots. */
export function setGameState(gameId, state) {
    sessionStorage.setItem(`game${gameId}:state`, JSON.stringify(state));
}

export function getGameState(gameId) {
    const value = sessionStorage.getItem(`game${gameId}:state`);
    return value === null ? null : JSON.parse(value);
}

export function setActiveGameId(gameId) {
    if (gameId === null) sessionStorage.removeItem("activeGameId");
    else sessionStorage.setItem("activeGameId", gameId);
}

export function getActiveGameId() {
    return sessionStorage.getItem("activeGameId");
}

/** Capture only an unfinished guest game's keys across successful sign-in. */
export function snapshotGuestGame(guestOnly = true) {
    const id = getActiveGameId();
    if (!id || (guestOnly && (getGameState(id)?.database?.game || getGameState(id)?.userID))) return [];
    const keys = ["activeGameId", `game${id}:state`, `game${id}:frames`];
    for (const frameId of getGameFrames(id)) {
        keys.push(`frame${frameId}:shots`);
        for (const shotId of getFrameShots(frameId)) {
            keys.push(`shot${shotId}:leave`, `shot:${shotId}:result`);
        }
    }
    return keys.map((key) => [key, sessionStorage.getItem(key)])
        .filter(([, value]) => value !== null);
}

export function restoreGuestGame(entries) {
    for (const [key, value] of entries) sessionStorage.setItem(key, value);
}

/** Discards only this game's cached frames and shots. */
export function removeGame(gameId) {
    for (const frameId of getGameFrames(gameId)) {
        for (const shotId of getFrameShots(frameId)) {
            sessionStorage.removeItem(`shot${shotId}:leave`);
            sessionStorage.removeItem(`shot:${shotId}:result`);
        }
        sessionStorage.removeItem(`frame${frameId}:shots`);
    }
    sessionStorage.removeItem(`game${gameId}:frames`);
    sessionStorage.removeItem(`game${gameId}:state`);
    if (getActiveGameId() === gameId) setActiveGameId(null);
}

/** Stores a confirmed shot result. */
export function setShotResult(shotId, result) {
    sessionStorage.setItem(
        `shot:${shotId}:result`,
        JSON.stringify(result)
    );
}

/** Returns the confirmed result, or null for an unfinished shot. */
export function getShotResult(shotId) {
    const value = sessionStorage.getItem(`shot:${shotId}:result`);
    return value === null ? null : JSON.parse(value);
}

export function getUserID() {
    const userID = sessionStorage.getItem("userID") ?? localStorage.getItem("userID");
    if (userID == null) return null;
    else return userID;
}
export function setUserID(userID) {
    sessionStorage.setItem("userID", userID);
    localStorage.setItem("userID", userID);
}

window.clearCache = clearCache;
