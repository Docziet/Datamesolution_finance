import crypto from "node:crypto";
import { Router } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { externalProjects, projectEntries, sharedLinks } from "../db/schema.ts";
import { requireAuth, type AuthRequest } from "../middleware/auth.ts";
import { projectState } from "../../shared/ledger.js";
import { buildProjectSharePayload } from "../../shared/phase1.js";

const router = Router();

const EXPIRY_MS: Record<string, number | null> = {
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
  never: null,
};

// Public read-only endpoint — strictly returns sanitized snapshot, never leaks private user data
router.get("/public/:token", async (req, res) => {
  try {
    const token = String(req.params.token || "").trim();
    if (!token || token.length < 16 || token.length > 128) {
      return res.status(404).json({ error: "Share link not found" });
    }

    const rows = await db
      .select()
      .from(sharedLinks)
      .where(eq(sharedLinks.token, token))
      .limit(1);
    const link = rows[0];
    if (!link) return res.status(404).json({ error: "Share link not found" });
    if (link.revokedAt) {
      return res.status(410).json({ error: "This share link has been revoked by its owner." });
    }
    if (link.expiresAt && new Date(link.expiresAt).getTime() < Date.now()) {
      return res.status(410).json({ error: "This share link has expired." });
    }

    // Increment view counter safely (non-blocking)
    await db
      .update(sharedLinks)
      .set({ viewCount: sql`${sharedLinks.viewCount} + 1` })
      .where(eq(sharedLinks.id, link.id));

    return res.json({
      title: link.title,
      resourceType: link.resourceType,
      payload: JSON.parse(link.payloadJson),
      expiresAt: link.expiresAt,
      createdAt: link.createdAt,
    });
  } catch (err) {
    console.error("[shares/public]", err);
    return res.status(500).json({ error: "Could not load shared summary" });
  }
});

// Authenticated endpoints for creating, listing, and revoking share links
router.use(requireAuth);

router.get("/", async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    const resourceId = typeof req.query.resourceId === "string" ? req.query.resourceId.trim() : "";
    const whereClause = resourceId
      ? and(eq(sharedLinks.userId, userId), eq(sharedLinks.resourceId, resourceId))
      : eq(sharedLinks.userId, userId);

    const rows = await db
      .select({
        id: sharedLinks.id,
        token: sharedLinks.token,
        resourceType: sharedLinks.resourceType,
        resourceId: sharedLinks.resourceId,
        title: sharedLinks.title,
        expiresAt: sharedLinks.expiresAt,
        revokedAt: sharedLinks.revokedAt,
        viewCount: sharedLinks.viewCount,
        createdAt: sharedLinks.createdAt,
      })
      .from(sharedLinks)
      .where(whereClause)
      .orderBy(desc(sharedLinks.createdAt))
      .limit(50);

    return res.json({ links: rows });
  } catch (err) {
    console.error("[shares/list]", err);
    return res.status(500).json({ error: "Could not load share links" });
  }
});

router.post("/", async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    const resourceId = String(req.body?.resourceId || "").trim();
    const expiryKey = String(req.body?.expiry || "7d");
    const privacy = req.body?.privacy && typeof req.body.privacy === "object" ? req.body.privacy : {};

    if (!resourceId) {
      return res.status(400).json({ error: "resourceId is required" });
    }
    if (!(expiryKey in EXPIRY_MS)) {
      return res.status(400).json({ error: "Invalid expiry option" });
    }

    const projectRows = await db
      .select()
      .from(externalProjects)
      .where(and(eq(externalProjects.id, resourceId), eq(externalProjects.userId, userId), eq(externalProjects.deleted, 0)))
      .limit(1);

    const project = projectRows[0];
    if (!project) {
      return res.status(404).json({ error: "Project or held fund not found" });
    }

    const entries = await db
      .select()
      .from(projectEntries)
      .where(and(eq(projectEntries.projectId, resourceId), eq(projectEntries.userId, userId), eq(projectEntries.deleted, 0)));

    const computed = projectState(project, entries, new Date());
    const payload = buildProjectSharePayload(computed, entries, privacy, project.currency || "NGN");

    const token = crypto.randomBytes(24).toString("base64url");
    const ms = EXPIRY_MS[expiryKey];
    const expiresAt = ms != null ? new Date(Date.now() + ms) : null;

    const [created] = await db
      .insert(sharedLinks)
      .values({
        token,
        userId,
        resourceType: payload.resourceType,
        resourceId,
        title: payload.name,
        payloadJson: JSON.stringify(payload),
        privacyJson: JSON.stringify(payload.privacy),
        expiresAt,
      })
      .returning({
        id: sharedLinks.id,
        token: sharedLinks.token,
        resourceType: sharedLinks.resourceType,
        resourceId: sharedLinks.resourceId,
        title: sharedLinks.title,
        expiresAt: sharedLinks.expiresAt,
        revokedAt: sharedLinks.revokedAt,
        viewCount: sharedLinks.viewCount,
        createdAt: sharedLinks.createdAt,
      });

    return res.status(201).json({ link: created, sharePath: `/share/${created.token}` });
  } catch (err) {
    console.error("[shares/create]", err);
    return res.status(500).json({ error: "Could not create share link" });
  }
});

router.post("/:token/revoke", async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    const token = String(req.params.token || "").trim();
    const updated = await db
      .update(sharedLinks)
      .set({ revokedAt: new Date() })
      .where(and(eq(sharedLinks.token, token), eq(sharedLinks.userId, userId)))
      .returning({ id: sharedLinks.id, token: sharedLinks.token, revokedAt: sharedLinks.revokedAt });

    if (!updated[0]) {
      return res.status(404).json({ error: "Share link not found" });
    }
    return res.json({ link: updated[0] });
  } catch (err) {
    console.error("[shares/revoke]", err);
    return res.status(500).json({ error: "Could not revoke share link" });
  }
});

export default router;
