// R-2 (ruled 2026-11-26, owner): repeating schedules. Pure date logic, no DB: the dates a weekly repeat creates.
// Dates are plain 'YYYY-MM-DD' strings handled in UTC, so the server's or a browser's timezone never shifts a day.
// Weekdays use JavaScript's numbering: 0 = Sunday ... 6 = Saturday (MWF = [1, 3, 5], TThS = [2, 4, 6]).

const MAX_DATES = 200;            // a semester of 6 days a week is ~110; anything bigger is a mistake
const MAX_SPAN_DAYS = 400;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const toUTC = (d) => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd); };
const fromUTC = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Every date from `start` to `until` (both included) whose weekday is in `days`, in order.
 *  Throws {status, message} on bad input (the route turns it into a 400). */
function expand(start, until, days) {
  if (!ISO.test(start) || !ISO.test(until)) throw { status: 400, message: 'dates must be YYYY-MM-DD' };
  const set = new Set((days || []).map(Number));
  if (!set.size || [...set].some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw { status: 400, message: 'repeat.days must list weekdays 0 (Sunday) to 6 (Saturday)' };
  const a = toUTC(start), b = toUTC(until);
  if (b < a) throw { status: 400, message: 'the repeat must end on or after the first date' };
  if ((b - a) / 86400000 > MAX_SPAN_DAYS) throw { status: 400, message: `a repeat can span at most ${MAX_SPAN_DAYS} days` };
  const out = [];
  for (let t = a; t <= b; t += 86400000) {
    if (set.has(new Date(t).getUTCDay())) out.push(fromUTC(t));
  }
  if (out.length > MAX_DATES) throw { status: 400, message: `a repeat can create at most ${MAX_DATES} classes (this one would make ${out.length})` };
  return out;
}

/** The semester (row with start_date/end_date as 'YYYY-MM-DD') that contains `date`, or null. */
function semesterOf(date, semesters) {
  return semesters.find((s) => s.start_date <= date && date <= s.end_date) || null;
}

module.exports = { expand, semesterOf, MAX_DATES, MAX_SPAN_DAYS };
