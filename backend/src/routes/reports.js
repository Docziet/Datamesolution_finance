import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { buildWeeklyReport } from "../utils/reportEngine.js";

const router = Router();
router.use(requireAuth);

router.get("/weekly", (req, res) => res.json(buildWeeklyReport(req.userId, new Date())));
router.get("/weekly/:date", (req, res) => {
  const d = new Date(req.params.date);
  if (Number.isNaN(d.getTime())) return res.status(400).json({ error: "Invalid date" });
  res.json(buildWeeklyReport(req.userId, d));
});

export default router;
