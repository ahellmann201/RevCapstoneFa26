/** Loads and filters the authenticated user's completed game statistics. */
import { loadNavbar } from "./navbar.js";
import { NO_PARENT_ID, request } from "./database.js";
import { listAll } from "./game_persistence.js";

const NO_PARENT_FILTER_VALUE = "none";
const FILTER_MENU_MAX_HEIGHT = 240;
const FILTER_MENU_VIEWPORT_MARGIN = 12;

loadNavbar();

const completedGames = document.getElementById("completed-games");
const averageScore = document.getElementById("average-score");
const highestScore = document.getElementById("highest-score");
const invalidGames = document.getElementById("invalid-games");
const recentGames = document.getElementById("recent-games");
const recentCount = document.getElementById("recent-count");
const status = document.getElementById("stats-status");
const filters = document.getElementById("game-filters");
const dateFrom = document.getElementById("date-from");
const dateTo = document.getElementById("date-to");
const scoreMin = document.getElementById("score-min");
const scoreMax = document.getElementById("score-max");
const establishmentFilter = document.getElementById("establishment-filter");
const eventFilter = document.getElementById("event-filter");
const sortBy = document.getElementById("game-sort");
const clearFilters = document.getElementById("clear-filters");
const filterSelects = [establishmentFilter, eventFilter, sortBy];
let allGames = null;
const gameCategories = new Map();

function formatDate(value) {
    if (!value) return "Date unavailable";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Date unavailable";
    return new Intl.DateTimeFormat(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
    }).format(date);
}

function dateKey(value) {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function normalizeParentId(value) {
    if (value == null || String(value) === String(NO_PARENT_ID)) return null;
    return String(value);
}

function syncFilterSelect(select) {
    const wrapper = select.closest("[data-filter-select]");
    const trigger = wrapper.querySelector(".filter-select-trigger");
    const label = trigger.querySelector("[data-filter-select-label]");
    const menu = wrapper.querySelector(".filter-select-menu");
    const selectedOption = [...select.options].find((option) => option.value === select.value);

    if (selectedOption) {
        label.textContent = selectedOption.textContent;
        trigger.setAttribute("aria-label", `${select.dataset.filterLabel}: ${selectedOption.textContent}`);
    }
    trigger.disabled = select.disabled;
    menu.replaceChildren();

    for (const option of select.options) {
        const optionButton = document.createElement("button");
        optionButton.className = "filter-select-option";
        optionButton.type = "button";
        optionButton.setAttribute("role", "option");
        optionButton.setAttribute("aria-selected", String(option.value === select.value));
        optionButton.tabIndex = -1;
        optionButton.dataset.value = option.value;
        optionButton.textContent = option.textContent;
        menu.append(optionButton);
    }
}

function closeFilterSelect(select) {
    const wrapper = select.closest("[data-filter-select]");
    const trigger = wrapper.querySelector(".filter-select-trigger");
    const menu = wrapper.querySelector(".filter-select-menu");
    menu.hidden = true;
    menu.style.maxHeight = "";
    trigger.setAttribute("aria-expanded", "false");
    wrapper.classList.remove("is-open", "filter-select-opens-above");
}

function closeOtherFilterSelects(activeSelect) {
    for (const select of filterSelects) {
        if (select !== activeSelect) closeFilterSelect(select);
    }
}

function openFilterSelect(select, focusLastOption = false) {
    closeOtherFilterSelects(select);

    const wrapper = select.closest("[data-filter-select]");
    const trigger = wrapper.querySelector(".filter-select-trigger");
    const menu = wrapper.querySelector(".filter-select-menu");
    menu.hidden = false;
    menu.style.maxHeight = "none";
    wrapper.classList.add("is-open");
    trigger.setAttribute("aria-expanded", "true");

    const triggerBounds = trigger.getBoundingClientRect();
    const availableBelow = window.innerHeight - triggerBounds.bottom - FILTER_MENU_VIEWPORT_MARGIN;
    const availableAbove = triggerBounds.top - FILTER_MENU_VIEWPORT_MARGIN;
    const desiredHeight = Math.min(menu.scrollHeight, FILTER_MENU_MAX_HEIGHT);
    const opensAbove = availableBelow < desiredHeight && availableAbove > availableBelow;
    const availableHeight = opensAbove ? availableAbove : availableBelow;
    const menuHeight = Math.max(0, Math.min(FILTER_MENU_MAX_HEIGHT, availableHeight));
    menu.style.maxHeight = `${menuHeight}px`;
    wrapper.classList.toggle("filter-select-opens-above", opensAbove);

    const options = [...menu.querySelectorAll('[role="option"]')];
    const selectedOption = options.find((option) => option.getAttribute("aria-selected") === "true");
    const focusOption = focusLastOption ? options[options.length - 1] : selectedOption ?? options[0];
    focusOption?.focus();
}

function initializeFilterSelect(select) {
    const wrapper = select.closest("[data-filter-select]");
    const trigger = wrapper.querySelector(".filter-select-trigger");
    const menu = wrapper.querySelector(".filter-select-menu");

    trigger.addEventListener("click", () => {
        if (menu.hidden) openFilterSelect(select);
        else closeFilterSelect(select);
    });
    trigger.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        openFilterSelect(select, event.key === "ArrowUp");
    });
    menu.addEventListener("click", (event) => {
        const optionButton = event.target.closest(".filter-select-option");
        if (!optionButton) return;
        select.value = optionButton.dataset.value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        syncFilterSelect(select);
        closeFilterSelect(select);
        trigger.focus();
    });
    menu.addEventListener("keydown", (event) => {
        const options = [...menu.querySelectorAll('[role="option"]')];
        const currentIndex = options.indexOf(document.activeElement);
        let nextIndex = null;

        if (event.key === "ArrowDown") nextIndex = (currentIndex + 1) % options.length;
        if (event.key === "ArrowUp") nextIndex = (currentIndex - 1 + options.length) % options.length;
        if (event.key === "Home") nextIndex = 0;
        if (event.key === "End") nextIndex = options.length - 1;
        if (event.key === "Escape") {
            event.preventDefault();
            closeFilterSelect(select);
            trigger.focus();
            return;
        }
        if (nextIndex === null || options.length === 0) return;
        event.preventDefault();
        options[nextIndex].focus();
    });
    wrapper.addEventListener("focusout", (event) => {
        if (!wrapper.contains(event.relatedTarget)) closeFilterSelect(select);
    });
    document.addEventListener("pointerdown", (event) => {
        if (!wrapper.contains(event.target)) closeFilterSelect(select);
    });

    syncFilterSelect(select);
}

function appendCategoryOptions(select, allLabel, emptyLabel, hasEmptyCategory, categories) {
    const selectedValue = select.value;
    select.replaceChildren(new Option(allLabel, ""));
    if (hasEmptyCategory) select.append(new Option(emptyLabel, NO_PARENT_FILTER_VALUE));

    const sortedCategories = [...categories.entries()]
        .sort((left, right) => left[1].localeCompare(right[1]));
    for (const [id, label] of sortedCategories) {
        select.append(new Option(label, id));
    }

    const selectionStillExists = [...select.options]
        .some((option) => option.value === selectedValue);
    select.value = selectionStillExists ? selectedValue : "";
    select.disabled = false;
    syncFilterSelect(select);
}

async function loadCategoryFilters() {
    const [savedGames, savedSessions, savedEvents, savedEstablishments] = await Promise.all([
        listAll("/games"),
        listAll("/sessions"),
        listAll("/events"),
        listAll("/establishments"),
    ]);

    const gamesById = new Map(savedGames.map((game) => [String(game.game_id), game]));
    const sessionsById = new Map(savedSessions.map((session) => [String(session.session_id), session]));
    const eventsById = new Map(savedEvents.map((event) => [String(event.event_id), event]));
    const establishmentsById = new Map(
        savedEstablishments.map((establishment) => [String(establishment.establishment_id), establishment]),
    );
    const eventOptions = new Map(
        savedEvents
            .filter((event) => event.event_type !== "SystemUnassigned")
            .map((event) => [String(event.event_id), event.event_name]),
    );
    const establishmentOptions = new Map(
        savedEstablishments.map((establishment) => [
            String(establishment.establishment_id),
            establishment.establishment_name,
        ]),
    );
    let hasNoEvent = false;
    let hasNoEstablishment = false;

    for (const game of allGames) {
        const savedGame = gamesById.get(String(game.game_id));
        const sessionId = normalizeParentId(savedGame?.session_id);
        const session = sessionId ? sessionsById.get(sessionId) : null;

        const eventId = normalizeParentId(session?.event_id);
        const event = eventId ? eventsById.get(eventId) : null;
        const hasEvent = Boolean(event && event.event_type !== "SystemUnassigned");

        const establishmentId = normalizeParentId(session?.establishment_id);
        const establishment = establishmentId
            ? establishmentsById.get(establishmentId)
            : null;

        const gameEventId = hasEvent ? eventId : null;
        const gameEstablishmentId = establishment ? establishmentId : null;
        gameCategories.set(String(game.game_id), {
            eventId: gameEventId ?? NO_PARENT_FILTER_VALUE,
            establishmentId: gameEstablishmentId ?? NO_PARENT_FILTER_VALUE,
        });

        if (!gameEventId) hasNoEvent = true;

        if (!gameEstablishmentId) hasNoEstablishment = true;
    }

    appendCategoryOptions(
        establishmentFilter,
        "All establishments",
        "No establishment",
        hasNoEstablishment,
        establishmentOptions,
    );
    appendCategoryOptions(eventFilter, "All events", "No event", hasNoEvent, eventOptions);
}

function dateDescending(left, right) {
    const leftTime = left.played_at ? new Date(left.played_at).getTime() : Number.NaN;
    const rightTime = right.played_at ? new Date(right.played_at).getTime() : Number.NaN;
    const leftHasDate = Number.isFinite(leftTime);
    const rightHasDate = Number.isFinite(rightTime);
    if (leftHasDate && rightHasDate && leftTime !== rightTime) return rightTime - leftTime;
    if (leftHasDate && !rightHasDate) return -1;
    if (!leftHasDate && rightHasDate) return 1;
    return right.game_id - left.game_id;
}

function dateAscending(left, right) {
    const leftTime = left.played_at ? new Date(left.played_at).getTime() : Number.NaN;
    const rightTime = right.played_at ? new Date(right.played_at).getTime() : Number.NaN;
    if (!Number.isFinite(leftTime) || !Number.isFinite(rightTime)) return dateDescending(left, right);
    return leftTime - rightTime || left.game_id - right.game_id;
}

function filteredGames() {
    const from = dateFrom.value;
    const to = dateTo.value;
    const minimum = scoreMin.value === "" ? null : Number(scoreMin.value);
    const maximum = scoreMax.value === "" ? null : Number(scoreMax.value);
    const selectedEstablishment = establishmentFilter.value;
    const selectedEvent = eventFilter.value;
    const games = allGames.filter((game) => {
        const date = dateKey(game.played_at);
        const categories = gameCategories.get(String(game.game_id));
        if (from && (!date || date < from)) return false;
        if (to && (!date || date > to)) return false;
        if (minimum !== null && game.score < minimum) return false;
        if (maximum !== null && game.score > maximum) return false;
        if (selectedEstablishment && categories?.establishmentId !== selectedEstablishment) return false;
        if (selectedEvent && categories?.eventId !== selectedEvent) return false;
        return true;
    });

    switch (sortBy.value) {
        case "date-asc":
            games.sort(dateAscending);
            break;
        case "score-desc":
            games.sort((left, right) => right.score - left.score || dateDescending(left, right));
            break;
        case "score-asc":
            games.sort((left, right) => left.score - right.score || dateDescending(left, right));
            break;
        default:
            games.sort(dateDescending);
    }
    return games;
}

function renderGames() {
    if (!allGames) return;
    const games = filteredGames();
    recentGames.replaceChildren();
    for (const game of games) {
        const row = document.createElement("li");
        row.className = "recent-game";

        const link = document.createElement("a");
        link.className = "recent-game-link";
        link.href = `/game_info.html?game_id=${encodeURIComponent(game.game_id)}`;
        link.setAttribute("aria-label", `View game played ${formatDate(game.played_at)}, score ${game.score}`);

        const date = document.createElement("time");
        date.className = "game-date";
        date.textContent = formatDate(game.played_at);
        if (game.played_at) date.dateTime = game.played_at;

        const score = document.createElement("span");
        score.className = "game-score";
        score.textContent = String(game.score);
        score.setAttribute("aria-label", `Score ${game.score}`);

        link.append(date, score);
        row.append(link);
        recentGames.append(row);
    }

    recentCount.textContent = `Showing ${games.length} of ${allGames.length}`;
    status.hidden = games.length > 0;
    if (games.length > 0) return;
    status.textContent = allGames.length === 0
        ? "No completed games yet. Finish a game to see your stats here."
        : "No games match these filters.";
}

async function loadStats() {
    try {
        const games = [];
        for (let offset = 0; ; offset += 100) {
            const stats = await request(`/statistics?recent_limit=100&recent_offset=${offset}`);
            if (offset === 0) {
                completedGames.textContent = String(stats.completed_games ?? 0);
                averageScore.textContent = stats.average_score == null ? "—" : Number(stats.average_score).toFixed(2);
                highestScore.textContent = stats.highest_score == null ? "—" : String(stats.highest_score);
                invalidGames.textContent = String(stats.invalid_games ?? 0);
            }
            const page = Array.isArray(stats.recent_games) ? stats.recent_games : [];
            games.push(...page);
            if (page.length < 100) break;
        }
        allGames = games;
        if (games.length > 0) {
            try {
                await loadCategoryFilters();
            } catch {
                establishmentFilter.disabled = true;
                eventFilter.disabled = true;
                syncFilterSelect(establishmentFilter);
                syncFilterSelect(eventFilter);
            }
        }
        renderGames();
    } catch (error) {
        status.textContent = error.message || "Stats could not be loaded. Please try again later.";
        status.hidden = false;
    }
}

for (const select of filterSelects) initializeFilterSelect(select);

window.addEventListener("resize", () => {
    for (const select of filterSelects) closeFilterSelect(select);
});

filters.addEventListener("input", renderGames);
filters.addEventListener("change", renderGames);
clearFilters.addEventListener("click", () => {
    filters.reset();
    sortBy.value = "date-desc";
    for (const select of filterSelects) syncFilterSelect(select);
    renderGames();
});

loadStats();
