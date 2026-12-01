export const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const daysInMonth = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();

export function weekBounds(ref = new Date()) {
  const start = startOfDay(ref);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // Monday
  return { start, end: addDays(start, 7) };
}
export function monthBounds(ref = new Date()) {
  return { start: new Date(ref.getFullYear(), ref.getMonth(), 1), end: new Date(ref.getFullYear(), ref.getMonth() + 1, 1) };
}
export const inRange = (t, start, end) => { const d = new Date(t.date); return d >= start && d < end; };
export const toInputDate = (d = new Date()) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};
// <input type="date"> value -> ISO string (keeps "now" time for today so ordering within a day is sensible)
export function inputDateToISO(value) {
  const [y, m, d] = value.split("-").map(Number);
  const now = new Date();
  const isToday = y === now.getFullYear() && m === now.getMonth() + 1 && d === now.getDate();
  return (isToday ? now : new Date(y, m - 1, d, 12)).toISOString();
}
