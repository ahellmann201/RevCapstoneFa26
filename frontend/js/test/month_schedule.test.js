import { beforeEach, expect, it, vi } from "vitest";
vi.mock("../language.js", () => ({ translate: key => key }));
import { createMonthSchedule } from "../month_schedule.js";
import { currentWeek, dateKey, eventsOnDate } from "../event_schedule.js";
beforeEach(() => { document.body.innerHTML = '<section id="calendar"></section>'; });
it("places dated events only on their date while weekday events repeat", () => {
    const events = [
        { event_id: 1, event_name: "Dated", event_date: "2026-12-15", week_day: "Tuesday" },
        { event_id: 2, event_name: "Weekly", week_day: "Tuesday" },
        { event_name: "Hidden", event_date: "2026-12-15", enabled: false },
    ];
    expect(eventsOnDate(events, new Date(2026, 11, 15)).map(event => event.event_id)).toEqual([1, 2]);
    expect(eventsOnDate(events, new Date(2026, 11, 22)).map(event => event.event_id)).toEqual([2]);
    expect(currentWeek(new Date(2027, 0, 1)).map(dateKey)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
});
it("navigates months and years, includes leap days, and schedules the selected day", () => {
    const root = document.getElementById("calendar"), onAdd = vi.fn(), onEdit = vi.fn();
    createMonthSchedule(root, () => [{ event_name: "League", event_date: "2024-02-29" }], { onAdd, onEdit }, new Date(2024, 0, 31)).render();
    root.querySelector('[data-month="next"]').click();
    expect(root.querySelectorAll("[data-date]")).toHaveLength(29);
    root.querySelector('[data-date="2024-02-29"]').click();
    expect(root.querySelector(".month-event").textContent).toContain("League");
    root.querySelector(".month-agenda button").click(); expect(onAdd).toHaveBeenCalledWith("2024-02-29");
    root.querySelector(".month-event").click(); expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ event_name: "League" }));
    root.querySelector('[data-month="previous"]').click();
    root.querySelector('[data-month="previous"]').click();
    expect(root.querySelector('[data-date="2023-12-01"]')).toBeTruthy();
});

it("swipes across dates between months with animation while leaving vertical scrolling alone", () => {
    const root = document.getElementById("calendar");
    createMonthSchedule(root, () => [], { onAdd: vi.fn(), onEdit: vi.fn() }, new Date(2026, 11, 1)).render();
    function swipe(dx, dy = 0) {
        const target = root.querySelector(".month-date");
        for (const [type, x, y] of [["pointerdown", 220, 150], ["pointerup", 220 + dx, 150 + dy]]) {
            const event = new Event(type, { bubbles: true });
            Object.assign(event, { pointerType: "touch", pointerId: 1, clientX: x, clientY: y });
            target.dispatchEvent(event);
        }
    }
    swipe(-110);
    expect(root.querySelector('[data-date="2027-01-01"]')).toBeTruthy();
    expect(root.classList.contains("swipe-next")).toBe(true);
    swipe(110);
    expect(root.querySelector('[data-date="2026-12-01"]')).toBeTruthy();
    expect(root.classList.contains("swipe-previous")).toBe(true);
    swipe(-110, 220);
    expect(root.querySelector('[data-date="2026-12-01"]')).toBeTruthy();
});
