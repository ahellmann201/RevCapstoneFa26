export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function dateKey(date) {
    return `${String(date.getFullYear()).padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function eventsOnDate(events, date) {
    return events.filter(event => event.enabled !== false && event.enabled !== 0
        && event.event_type !== "SystemUnassigned"
        && (event.event_date ? event.event_date.slice(0, 10) === dateKey(date) : event.week_day === WEEKDAYS[date.getDay()]))
        .sort((a, b) => (a.start_time || "99:99").localeCompare(b.start_time || "99:99")
            || a.event_name.localeCompare(b.event_name));
}
export function currentWeek(today = new Date()) {
    const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
    monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
    return Array.from({ length: 7 }, (_, index) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + index, 12));
}
