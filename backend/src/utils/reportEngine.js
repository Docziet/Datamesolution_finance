import { db } from "../db.js";

export function getWeekBounds(referenceDate = new Date()) {
  const start = new Date(referenceDate);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // Monday
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return { start, end };
}

const sumBy = (rows, type) => rows.filter((t) => t.type === type).reduce((a, t) => a + t.amount, 0);
const pct = (curr, prev) => (prev === 0 ? (curr === 0 ? 0 : 100) : Math.round(((curr - prev) / Math.abs(prev)) * 100));

export function buildWeeklyReport(userId, referenceDate = new Date()) {
  const { start, end } = getWeekBounds(referenceDate);
  const prevStart = new Date(start);
  prevStart.setDate(prevStart.getDate() - 7);

  const thisWeek = db
    .prepare(
      `SELECT t.*, c.name AS categoryName FROM transactions t
       LEFT JOIN categories c ON c.id = t.categoryId
       WHERE t.userId = ? AND t.deleted = 0 AND t.date >= ? AND t.date < ?`
    )
    .all(userId, start.toISOString(), end.toISOString());
  const lastWeek = db
    .prepare(`SELECT * FROM transactions WHERE userId = ? AND deleted = 0 AND date >= ? AND date < ?`)
    .all(userId, prevStart.toISOString(), start.toISOString());

  const income = sumBy(thisWeek, "income");
  const expense = sumBy(thisWeek, "expense");
  const net = income - expense;
  const byCat = {};
  for (const t of thisWeek) {
    if (t.type === "expense") byCat[t.categoryName || "Uncategorized"] = (byCat[t.categoryName || "Uncategorized"] || 0) + t.amount;
  }

  return {
    weekStart: start.toISOString(),
    weekEnd: new Date(end.getTime() - 1).toISOString(),
    totalIncome: income,
    totalExpense: expense,
    totalSavings: sumBy(thisWeek, "savings"),
    netSavings: net,
    incomeChangePct: pct(income, sumBy(lastWeek, "income")),
    expenseChangePct: pct(expense, sumBy(lastWeek, "expense")),
    topCategories: Object.entries(byCat).map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total).slice(0, 3),
    transactionCount: thisWeek.length,
  };
}
