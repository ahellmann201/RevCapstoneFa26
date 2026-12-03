import { enableSwipeNavigation } from "./swipe.js";
import { dateKey, eventsOnDate } from "./event_schedule.js";
import { translate } from "./language.js";

/** A month overview with an accessible day agenda; all edits use the existing event form. */
export function createMonthSchedule(root, getEvents, { onAdd, onEdit }, today = new Date()) {
    let month = new Date(today.getFullYear(), today.getMonth(), 1, 12);
    let selected = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
    function button(text, action, label) {
        const node = document.createElement("button"); node.type = "button"; node.textContent = text;
        if (label) node.setAttribute("aria-label", label);
        node.addEventListener("click", action); return node;
    }
    function navigate(delta, focus = true) {
        const candidate = new Date(month.getFullYear(), month.getMonth() + delta, 1, 12);
        if (candidate.getFullYear() < 1 || candidate.getFullYear() > 9999) return false;
        month = candidate; selected = new Date(month); render();
        if (focus) root.querySelector(delta < 0 ? '[data-month="previous"]' : '[data-month="next"]').focus();
    }
    root.classList.add("swipe-calendar");
    enableSwipeNavigation(root, direction => {
        if (window.innerWidth >= 1100 || document.body.classList.contains("navigation-open") || document.querySelector("dialog[open]")) return false;
        return navigate(direction === "next" ? 1 : -1, false);
    }, { allowFrom: ".month-date" });
    function render() {
        const locale = document.documentElement.lang || "en";
        const events = getEvents(); root.replaceChildren();
        const heading = document.createElement("h2"); heading.textContent = translate("Monthly schedule");
        const toolbar = document.createElement("div"); toolbar.className = "month-toolbar";
        const title = document.createElement("h3"); title.translate = false;
        title.textContent = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(month);
        title.setAttribute("aria-live", "polite");
        const previous = button("‹", () => navigate(-1), translate("Previous month")); previous.dataset.month = "previous";
        const next = button("›", () => navigate(1), translate("Next month")); next.dataset.month = "next";
        toolbar.append(previous, title, next, button(translate("Today"), () => {
            selected = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
            month = new Date(today.getFullYear(), today.getMonth(), 1, 12); render();
        }));
        const grid = document.createElement("div"); grid.className = "month-grid";
        const dayFormat = new Intl.DateTimeFormat(locale, { weekday: "short" });
        for (let day = 0; day < 7; day++) {
            const label = document.createElement("span"); label.className = "month-weekday"; label.translate = false;
            label.textContent = dayFormat.format(new Date(2026, 10, 2 + day, 12)); grid.append(label);
        }
        const padding = (month.getDay() + 6) % 7;
        for (let index = 0; index < padding; index++) { const blank = document.createElement("span"); blank.ariaHidden = "true"; grid.append(blank); }
        const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
        for (let day = 1; day <= count; day++) {
            const date = new Date(month.getFullYear(), month.getMonth(), day, 12);
            const scheduled = eventsOnDate(events, date);
            const cell = button(String(day), () => { selected = date; render(); root.querySelector(`[data-date="${dateKey(date)}"]`).focus(); },
                `${new Intl.DateTimeFormat(locale, { dateStyle: "full" }).format(date)} · ${scheduled.length}`);
            cell.className = "month-date"; cell.dataset.date = dateKey(date); cell.translate = false;
            cell.setAttribute("aria-pressed", String(dateKey(date) === dateKey(selected)));
            if (dateKey(date) === dateKey(today)) cell.setAttribute("aria-current", "date");
            if (scheduled.length) { const marker = document.createElement("small"); marker.textContent = String(scheduled.length); cell.append(marker); }
            grid.append(cell);
        }
        const agenda = document.createElement("div"); agenda.className = "month-agenda";
        const dateHeading = document.createElement("h3"); dateHeading.translate = false;
        dateHeading.textContent = new Intl.DateTimeFormat(locale, { dateStyle: "full" }).format(selected);
        agenda.append(dateHeading, button(translate("Schedule on this date"), () => onAdd(dateKey(selected))));
        const scheduled = eventsOnDate(events, selected);
        if (!scheduled.length) { const empty = document.createElement("p"); empty.textContent = translate("No events"); agenda.append(empty); }
        for (const event of scheduled) {
            const entry = button("", () => onEdit(event)); entry.className = "month-event";
            const name = document.createElement("span"); name.translate = false; name.textContent = event.event_name;
            const time = document.createElement("span"); time.translate = false; time.textContent = event.start_time || "—";
            entry.append(time, name); agenda.append(entry);
        }
        root.append(heading, toolbar, grid, agenda);
    }
    window.addEventListener("languagechange", render);
    return { render };
}
