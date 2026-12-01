import { currentWeek, eventsOnDate, dateKey } from "./event_schedule.js";
import { listAll } from "./game_persistence.js";
import { getAuthToken } from "./authentication.js";

export async function loadWeeklyEvents(onSelectEvent = () => {}) {
    const days = [...document.querySelectorAll(".week-day")];
    const status = document.getElementById("week-status");
    const dates = currentWeek();
    days.forEach((day, index) => {
        day.dataset.date = dateKey(dates[index]);
        day.querySelector(".day-events").replaceChildren();
        day.querySelector(".week-date")?.remove();
        const label = document.createElement("time"); label.className = "week-date"; label.translate = false;
        label.dateTime = day.dataset.date;
        label.textContent = new Intl.DateTimeFormat(document.documentElement.lang || "en", { month: "short", day: "numeric" }).format(dates[index]);
        day.querySelector("h3").append(label);
    });
    status.textContent = "";
    if (!getAuthToken()) return;
    status.textContent = "Loading…";
    try {
        const events = await listAll("/events");
        if (!getAuthToken()) { status.textContent = ""; return; }
        for (const day of days) {
            const container = day.querySelector(".day-events");
            const scheduled = eventsOnDate(events, dates[days.indexOf(day)]);
            for (const event of scheduled) {
                const card = document.createElement("button");
                card.type = "button";
                card.className = "week-event";
                card.setAttribute("aria-label", `Start a game for ${event.event_name}`);
                card.addEventListener("click", () => onSelectEvent(event.event_id));
                const time = document.createElement(event.start_time ? "time" : "span");
                if (event.start_time) {
                    const [hours, minutes] = event.start_time.split(":");
                    time.dateTime = event.start_time;
                    time.textContent = `${Number(hours) % 12 || 12}:${minutes} ${Number(hours) >= 12 ? "PM" : "AM"}`;
                } else time.textContent = "Time not set";
                const name = document.createElement("h4");
                name.setAttribute("translate", "no");
                name.textContent = event.event_name;
                card.append(time, name);
                container.append(card);
            }
            if (!scheduled.length) {
                const empty = document.createElement("p");
                empty.className = "day-empty";
                empty.textContent = "No events";
                container.append(empty);
            }
        }
        status.textContent = "";
    } catch {
        status.textContent = getAuthToken() ? "Could not load events." : "";
    }
}
