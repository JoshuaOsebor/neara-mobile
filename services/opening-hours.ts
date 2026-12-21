export type DayHours = { close: string; open: string } | null;

/** Seven entries, Sunday first. Null for the whole value means "not set". */
export type OpeningHours = DayHours[];

export const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const DAY_MINUTES = 24 * 60;
// Stores are in Nigeria: UTC+1 all year, whatever the phone is set to.
const LAGOS_OFFSET_MS = 60 * 60 * 1000;

export function normalizeOpeningHours(value: unknown): OpeningHours | null {
  if (!Array.isArray(value) || value.length !== 7) {
    return null;
  }

  return value.map((day) =>
    day && typeof day.open === "string" && typeof day.close === "string"
      ? { close: day.close, open: day.open }
      : null,
  );
}

function toMinutes(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function formatClock(time: string) {
  const minutes = toMinutes(time);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const label = `${hours % 12 || 12}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`;
  return `${label} ${hours < 12 ? "AM" : "PM"}`;
}

export function formatDayHours(day: DayHours) {
  if (!day) {
    return "Closed";
  }

  return day.open === day.close
    ? "Open 24 hours"
    : `${formatClock(day.open)} – ${formatClock(day.close)}`;
}

/** Day index and minutes past midnight in Lagos. */
export function getLagosTime(now = new Date()) {
  const lagos = new Date(now.getTime() + LAGOS_OFFSET_MS);
  return {
    day: lagos.getUTCDay(),
    minutes: lagos.getUTCHours() * 60 + lagos.getUTCMinutes(),
  };
}

export function getOpenStatus(hours: OpeningHours, now = new Date()) {
  const { day, minutes } = getLagosTime(now);
  const today = hours[day];
  const yesterday = hours[(day + 6) % 7];

  // Still open from yesterday, e.g. 6 PM to 2 AM.
  if (
    yesterday &&
    toMinutes(yesterday.close) < toMinutes(yesterday.open) &&
    minutes < toMinutes(yesterday.close)
  ) {
    return {
      detail: `Closes ${formatClock(yesterday.close)}`,
      isOpen: true,
    };
  }

  if (today) {
    const open = toMinutes(today.open);
    const close = toMinutes(today.close);

    if (open === close) {
      return { detail: "Open 24 hours", isOpen: true };
    }

    if (minutes >= open && minutes < (close > open ? close : DAY_MINUTES)) {
      return { detail: `Closes ${formatClock(today.close)}`, isOpen: true };
    }
  }

  for (let offset = 0; offset <= 7; offset += 1) {
    const index = (day + offset) % 7;
    const next = hours[index];

    if (!next || (offset === 0 && toMinutes(next.open) <= minutes)) {
      continue;
    }

    const when =
      offset === 0 ? "" : offset === 1 ? "tomorrow " : `${DAY_NAMES[index]} `;
    return {
      detail: `Opens ${when}${formatClock(next.open)}`,
      isOpen: false,
    };
  }

  return { detail: "", isOpen: false };
}
