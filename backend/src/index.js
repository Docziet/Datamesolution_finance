import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";

import authRoutes from "./routes/auth.js";
import syncRoutes from "./routes/sync.js";
import aiRoutes from "./routes/ai.js";
import reportRoutes from "./routes/reports.js";
import { scheduleWeeklyReportJob } from "./jobs/weeklyReportJob.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDist = path.resolve(__dirname, "../../web/dist");

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const healthHandler = (req, res) => res.json({ status: "ok", ai: Boolean(process.env.ANTHROPIC_API_KEY) });

app.get("/health", healthHandler);
app.get("/api/health", healthHandler);

app.use("/api/auth", authRoutes);
app.use("/api/sync", syncRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/reports", reportRoutes);

app.use("/auth", authRoutes);
app.use("/sync", syncRoutes);
app.use("/ai", aiRoutes);
app.use("/reports", reportRoutes);

app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));

if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get("*", (req, res, next) => {
    if (req.method !== "GET") return next();
    res.sendFile(path.join(webDist, "index.html"));
  });
}

app.use((req, res) => res.status(404).json({ error: "Not found" }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Datamesolution Finance running on http://0.0.0.0:${PORT}`);
  scheduleWeeklyReportJob();
});
