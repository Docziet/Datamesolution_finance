// Reporting periods — shared by the web app, the AI assistant and the server. Weeks start Monday. A period is [start, end).
export const PRESETS = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "this_week", label: "This week" },
  { id: "last_week", label: "Last week" },
  { id: "last_7", label: "Last 7 days" },
  { id: "last_30", label: "Last 30 days" },
  { id: "this_month", label: "This month" },
  { id: "last_month", label: "Last month" },
  { id: "last_90", label: "Last 90 days" },
  { id: "this_quarter", label: "This quarter" },
  { id: "last_quarter", label: "Last quarter" },
  { id: "this_year", label: "This year" },
  { id: "last_year", label: "Last year" },
  { id: "all_time", label: "All time" },
  { id: "custom", label: "Custom range" },
];

export const sod = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

export const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

export const startOfWeek = (d) => {
  const x = sod(d);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
};

const dayMs = 86_400_000;
export const diffDays = (a, b) => Math.round((sod(b) - sod(a)) / dayMs);
const fmtD = (d, o = { day: "numeric", month: "short" }) => d.toLocaleDateString("en-GB", o);

function make(id, label, start, end, extra = {}) {
  return { id, label, start, end, days: Math.max(1, diffDays(start, end)), ...extra };
}

export function resolvePeriod(id, now = new Date(), custom = {}) {
  const today = sod(now);
  const q = Math.floor(today.getMonth() / 3);
  if (typeof id === "string" && id.startsWith("year:")) {
    const yr = Number(id.slice(5));
    if (Number.isInteger(yr) && yr >= 1970 && yr <= 2100) {
      return make(id, String(yr), new Date(yr, 0, 1), new Date(yr + 1, 0, 1));
    }
  }
  switch (id) {
    case "today":
      return make(id, "Today", today, addDays(today, 1));
    case "yesterday":
      return make(id, "Yesterday", addDays(today, -1), today);
    case "this_week": {
      const s = startOfWeek(today);
      return make(id, "This week", s, addDays(s, 7));
    }
    case "last_week": {
      const s = addDays(startOfWeek(today), -7);
      return make(id, "Last week", s, addDays(s, 7));
    }
    case "last_7":
      return make(id, "Last 7 days", addDays(today, -6), addDays(today, 1));
    case "last_30":
      return make(id, "Last 30 days", addDays(today, -29), addDays(today, 1));
    case "last_90":
      return make(id, "Last 90 days", addDays(today, -89), addDays(today, 1));
    case "this_month":
      return make(
        id,
        "This month",
        new Date(today.getFullYear(), today.getMonth(), 1),
        new Date(today.getFullYear(), today.getMonth() + 1, 1)
      );
    case "last_month":
      return make(
        id,
        "Last month",
        new Date(today.getFullYear(), today.getMonth() - 1, 1),
        new Date(today.getFullYear(), today.getMonth(), 1)
      );
    case "this_quarter":
      return make(
        id,
        "This quarter",
        new Date(today.getFullYear(), q * 3, 1),
        new Date(today.getFullYear(), q * 3 + 3, 1)
      );
    case "last_quarter":
      return make(
        id,
        "Last quarter",
        new Date(today.getFullYear(), q * 3 - 3, 1),
        new Date(today.getFullYear(), q * 3, 1)
      );
    case "this_year":
      return make(
        id,
        "This year",
        new Date(today.getFullYear(), 0, 1),
        new Date(today.getFullYear() + 1, 0, 1)
      );
    case "last_year":
      return make(
        id,
        "Last year",
        new Date(today.getFullYear() - 1, 0, 1),
        new Date(today.getFullYear(), 0, 1)
      );
    case "all_time":
      return make("all_time", "All time", new Date(1970, 0, 1), addDays(today, 3650), {
        isAllTime: true,
      });
    case "custom": {
      const parse = (s) => {
        const [y, m, d] = String(s || "").split("-").map(Number);
        return y ? new Date(y, m - 1, d) : null;
      };
      let from = parse(custom.from) || addDays(today, -29);
      let to = parse(custom.to) || today;
      if (to < from) [from, to] = [to, from];
      return make(
        "custom",
        `${fmtD(from, { day: "numeric", month: "short", year: "numeric" })} – ${fmtD(to, { day: "numeric", month: "short", year: "numeric" })}`,
        from,
        addDays(to, 1)
      );
    }
    default:
      return resolvePeriod("this_month", now);
  }
}

export function availableRecordYears(dates = [], now = new Date()) {
  const currentYear = now.getFullYear();
  const years = new Set();
  for (const raw of dates || []) {
    if (!raw) continue;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) continue;
    const yr = d.getFullYear();
    if (yr >= 1970 && yr < currentYear) years.add(yr);
  }
  return Array.from(years).sort((a, b) => b - a);
}

export function buildHistoryPeriodOptions(
  dates = [],
  { now = new Date(), includeAllTime = true, includeCustom = true, extraPresets = [] } = {}
) {
  const years = availableRecordYears(dates, now);
  const currentYear = now.getFullYear();
  const base = [
    ...(includeAllTime ? [{ id: "all_time", label: "All time" }] : []),
    { id: "today", label: "Today" },
    { id: "this_week", label: "This week" },
    { id: "this_month", label: "This month" },
    { id: "last_month", label: "Last month" },
    ...extraPresets,
    { id: "this_year", label: `This year (${currentYear})` },
    ...years.map((yr) => ({
      id: `year:${yr}`,
      label: yr === currentYear - 1 ? `${yr} (Last year)` : String(yr),
    })),
    ...(includeCustom ? [{ id: "custom", label: "Custom date range" }] : []),
  ];
  return base;
}

export function yearPeriod(year) {
  const y = Number(year);
  return make(`year:${y}`, String(y), new Date(y, 0, 1), new Date(y + 1, 0, 1));
}

export function monthPeriod(ref, offset = 0) {
  const s = new Date(ref.getFullYear(), ref.getMonth() + offset, 1);
  return make(
    "month",
    s.toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
    s,
    new Date(s.getFullYear(), s.getMonth() + 1, 1)
  );
}

export function weekPeriod(ref, offset = 0) {
  const s = addDays(startOfWeek(ref), offset * 7);
  const e = addDays(s, 7);
  return make("week", `${fmtD(s)} – ${fmtD(addDays(e, -1))}`, s, e);
}

export function previousPeriod(p) {
  if (p?.isAllTime) {
    return make("previous", "Prior period", p.start, p.start);
  }
  const s = p.start;
  const e = p.end;
  if (s.getDate() === 1 && e.getDate() === 1) {
    const months = (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth());
    if ([1, 3, 12].includes(months)) {
      return make(
        "previous",
        `Previous ${months === 1 ? "month" : months === 3 ? "quarter" : "year"}`,
        new Date(s.getFullYear(), s.getMonth() - months, 1),
        s
      );
    }
  }
  return make("previous", "Previous period", addDays(s, -p.days), s);
}

export function granularityFor(p, pref = "auto") {
  if (p?.isAllTime && (!pref || pref === "auto")) return "month";
  if (pref && pref !== "auto") return pref;
  if (p.days <= 35) return "day";
  if (p.days <= 150) return "week";
  return "month";
}

export function buckets(p, gran = granularityFor(p)) {
  const out = [];
  let cur = new Date(p.start);
  if (gran === "week") cur = startOfWeek(cur);
  if (gran === "month") cur = new Date(cur.getFullYear(), cur.getMonth(), 1);
  while (cur < p.end) {
    const next =
      gran === "day"
        ? addDays(cur, 1)
        : gran === "week"
          ? addDays(cur, 7)
          : new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
    out.push({
      start: cur,
      end: next,
      label:
        gran === "month"
          ? cur.toLocaleDateString("en-GB", { month: "short", year: "2-digit" })
          : fmtD(cur),
    });
    cur = next;
    if (out.length > 400) break;
  }
  return out;
}

export const inPeriod = (iso, p) => {
  if (p?.isAllTime) return true;
  const d = new Date(iso);
  return d >= p.start && d < p.end;
};

export const pctChange = (curr, prev) =>
  prev === 0 ? (curr === 0 ? 0 : 100) : Math.round(((curr - prev) / Math.abs(prev)) * 100);
