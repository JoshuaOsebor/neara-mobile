const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Opening hours are 7 entries, Sunday first: null when closed, otherwise
 * { open: "08:00", close: "18:00" }. A close time earlier than the open time
 * means past midnight; the same time twice means open 24 hours.
 * Returns { ok, value }; a null value clears the hours.
 */
function parseOpeningHours(value) {
  if (value === null) {
    return { ok: true, value: null };
  }

  if (!Array.isArray(value) || value.length !== 7) {
    return { ok: false, value: null };
  }

  const days = [];

  for (const day of value) {
    if (day === null) {
      days.push(null);
      continue;
    }

    if (
      typeof day !== "object" ||
      !TIME_PATTERN.test(String(day.open)) ||
      !TIME_PATTERN.test(String(day.close))
    ) {
      return { ok: false, value: null };
    }

    days.push({ close: day.close, open: day.open });
  }

  return { ok: true, value: days };
}

module.exports = { parseOpeningHours };
