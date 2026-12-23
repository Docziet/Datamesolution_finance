import "dotenv/config";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";

import authRoutes from "./src/routes/auth.ts";
import syncRoutes from "./src/routes/sync.ts";
import aiRoutes from "./src/routes/ai.ts";
import reportRoutes from "./src/routes/reports.ts";
import adminRoutes from "./src/routes/admin.ts";
import debtsRoutes from "./src/routes/debts.ts";
import sharesRoutes from "./src/routes/shares.ts";
import budgetRemindersRoutes from "./src/routes/budgetReminders.ts";
import { auditRouter, billingRouter, whatsappRouter } from "./src/routes/platform.ts";
import { attachLiveServer } from "./src/routes/live.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDist = path.resolve(__dirname, "web/dist");

const app = express();
app.set("trust proxy", 1);
app.use(
  cors({
    origin: true,
    credentials: true,
  })
);
app.use(
  express.json({
    limit: "4mb",
    verify: (req, _res, buf) => {
      (req as any).rawBody = buf;
    },
  })
);

const healthHandler = (_req: express.Request, res: express.Response) => {
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  res.json({
    status: "ok",
    ai: hasGemini || hasAnthropic,
    liveVoice: hasGemini,
    providers: { gemini: hasGemini, anthropic: hasAnthropic },
    database: "postgresql",
  });
};

app.get("/health", healthHandler);
app.get("/api/health", healthHandler);

app.use("/api/auth", authRoutes);
app.use("/api/sync", syncRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/billing", billingRouter);
app.use("/api/whatsapp", whatsappRouter);
app.use("/api/audit", auditRouter);
app.use("/api/admin", adminRoutes);
app.use("/api/debts", debtsRoutes);
app.use("/api/contacts", debtsRoutes);
app.use("/api/shares", sharesRoutes);
app.use("/api/budget-reminders", budgetRemindersRoutes);

// Backward-compatible mounts
app.use("/auth", authRoutes);
app.use("/sync", syncRoutes);
app.use("/ai", aiRoutes);
app.use("/reports", reportRoutes);

app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));

if (fs.existsSync(webDist)) {
  app.use(
    express.static(webDist, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith("index.html") || filePath.endsWith("sw.js")) {
          res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
        }
      },
    })
  );
  app.use((req, res, next) => {
    if (req.method !== "GET") return next();
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.sendFile(path.join(webDist, "index.html"));
  });
}

app.use((_req, res) => res.status(404).json({ error: "Not found" }));
// eslint-disable-next-line no-unused-vars
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

const PORT = Number(process.env.PORT) || 3000;
const server = http.createServer(app);
attachLiveServer(server);
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Datamesolution Finance running on http://0.0.0.0:${PORT}`);
});
