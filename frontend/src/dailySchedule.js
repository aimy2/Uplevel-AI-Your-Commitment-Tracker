function shiftDate(dateString, offset) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + offset));
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

export function getDailySchedule(now, timeZone, resetTime = "18:00") {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map(({ type, value }) => [type, value]),
  );
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const [resetHour, resetMinute] = resetTime.split(":").map(Number);
  const afterReset =
    Number(parts.hour) * 60 + Number(parts.minute) >= resetHour * 60 + resetMinute;
  const planningDate = afterReset ? shiftDate(today, 1) : today;

  return {
    planningDate,
    reviewDate: shiftDate(planningDate, -1),
    afterReset,
  };
}
