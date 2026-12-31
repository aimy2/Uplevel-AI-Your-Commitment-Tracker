import { describe, expect, it } from "vitest";
import { getDailySchedule } from "./dailySchedule";

describe("daily planning schedule", () => {
  it("keeps today's list active before 6pm and retains the prior day's check-in", () => {
    const schedule = getDailySchedule(
      new Date("2026-12-31T12:59:00Z"),
      "Asia/Karachi",
    );

    expect(schedule).toEqual({
      planningDate: "2026-12-31",
      reviewDate: "2026-12-30",
      afterReset: false,
    });
  });

  it("switches to tomorrow's list and today's check-in at 6pm", () => {
    const schedule = getDailySchedule(
      new Date("2026-12-31T13:00:00Z"),
      "Asia/Karachi",
    );

    expect(schedule).toEqual({
      planningDate: "2027-01-01",
      reviewDate: "2026-12-31",
      afterReset: true,
    });
  });

  it("keeps the same planning date after midnight until the next 6pm reset", () => {
    const schedule = getDailySchedule(
      new Date("2027-01-01T00:00:00Z"),
      "Asia/Karachi",
    );

    expect(schedule).toEqual({
      planningDate: "2027-01-01",
      reviewDate: "2026-12-31",
      afterReset: false,
    });
  });
});
