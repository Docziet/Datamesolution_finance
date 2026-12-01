import cron from "node-cron";
import { db } from "../db.js";
import { buildWeeklyReport } from "../utils/reportEngine.js";

// Every Monday 00:05 — builds each user's report for the week that just ended.
// Hook an email / push provider in here to deliver it.
export function scheduleWeeklyReportJob() {
  cron.schedule("5 0 * * 1", () => {
    const lastWeek = new Date(Date.now() - 24 * 3600 * 1000);
    for (const user of db.prepare("SELECT id, name FROM users").all()) {
      const r = buildWeeklyReport(user.id, lastWeek);
      console.log(`[weekly-report] ${user.name}: income ${r.totalIncome}, expense ${r.totalExpense}, net ${r.netSavings}`);
    }
  });
}
