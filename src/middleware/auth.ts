import { randomBytes } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { adminAuth } from "../lib/firebase-admin.ts";
import { getOrCreateFirebaseUser, getUserById, isBootstrapAdminEmail } from "../db/users.ts";
import type { users } from "../db/schema.ts";

const FALLBACK_SECRET = randomBytes(32).toString("hex");
export const getJwtSecret = () => process.env.JWT_SECRET || FALLBACK_SECRET;

export interface AuthRequest extends Request {
  userId?: number;
  user?: typeof users.$inferSelect;
}

export function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function extractToken(req: Request): string | null {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  return parseCookie(req.headers.cookie, "dm_session");
}

export async function authenticateToken(
  token: string | null | undefined
): Promise<typeof users.$inferSelect | null> {
  if (!token) return null;

  // 1. Try Firebase ID Token (Google Sign-In)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    return await getOrCreateFirebaseUser(
      decoded.uid,
      decoded.email || "",
      decoded.name || ""
    );
  } catch {
    // Fall through to server-signed JWT check
  }

  // 2. Try server-signed JWT (email/password accounts & API tests)
  try {
    const payload = jwt.verify(token, getJwtSecret()) as { userId?: number };
    if (!payload.userId) return null;
    const dbUser = await getUserById(Number(payload.userId));
    return dbUser || null;
  } catch {
    return null;
  }
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (!token) return res.status(401).json({ error: "Missing authorization token" });

  const dbUser = await authenticateToken(token);
  if (!dbUser) return res.status(401).json({ error: "Invalid or expired token" });

  req.userId = dbUser.id;
  req.user = dbUser;
  return next();
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: "Missing authorization token" });
  }
  if (req.user.role !== "admin" && !isBootstrapAdminEmail(req.user.email)) {
    return res.status(403).json({ error: "Administrator access required" });
  }
  return next();
}
