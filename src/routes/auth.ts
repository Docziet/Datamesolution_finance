import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { eq } from "drizzle-orm";
import { db } from "../db/index.ts";
import { subscriptions, whatsappLinks } from "../db/schema.ts";
import {
  createPasswordUser,
  getUserByEmail,
  toPublicUser,
  updateUserProfile,
} from "../db/users.ts";
import { getJwtSecret, requireAuth, type AuthRequest } from "../middleware/auth.ts";

const router = Router();

const signToken = (userId: number) =>
  jwt.sign({ userId }, getJwtSecret(), { expiresIn: "30d" });

function setSessionCookie(res: import("express").Response, token: string) {
  res.setHeader(
    "Set-Cookie",
    `dm_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${30 * 24 * 3600}`
  );
}

router.post("/register", async (req, res) => {
  try {
    const { name, email, password, currency, accountType } = req.body || {};
    if (typeof name !== "string" || !name.trim() || typeof email !== "string" || !email.trim() || typeof password !== "string") {
      return res.status(400).json({ error: "name, email and password are required" });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters" });
    }
    const existing = await getUserByEmail(email);
    if (existing) {
      return res.status(409).json({ error: "An account with this email already exists" });
    }

    const passwordHash = bcrypt.hashSync(password, 10);
    const user = await createPasswordUser({
      name,
      email,
      passwordHash,
      currency: typeof currency === "string" && currency.trim() ? currency.trim().toUpperCase() : "NGN",
      accountType: typeof accountType === "string" ? accountType : "personal",
    });

    const token = signToken(user.id);
    setSessionCookie(res, token);
    return res.status(201).json({ token, user: toPublicUser(user) });
  } catch (error: any) {
    console.error("[auth/register]", error);
    return res.status(500).json({ error: error?.message || "Registration failed" });
  }
});

router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
      return res.status(400).json({ error: "email and password are required" });
    }

    const user = await getUserByEmail(email);
    if (!user || !user.passwordHash || !bcrypt.compareSync(password, user.passwordHash)) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const token = signToken(user.id);
    setSessionCookie(res, token);
    return res.json({ token, user: toPublicUser(user) });
  } catch (error: any) {
    console.error("[auth/login]", error);
    return res.status(500).json({ error: error?.message || "Login failed" });
  }
});

router.post("/firebase", requireAuth, (req: AuthRequest, res) => {
  if (!req.user) return res.status(401).json({ error: "Unauthorized" });
  return res.json({ user: toPublicUser(req.user) });
});

router.post("/logout", (_req, res) => {
  res.setHeader(
    "Set-Cookie",
    "dm_session=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0"
  );
  return res.json({ ok: true });
});

router.get("/me", requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.user || !req.userId) return res.status(401).json({ error: "Unauthorized" });
    const [sub] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, req.userId))
      .limit(1);
    const [wa] = await db
      .select()
      .from(whatsappLinks)
      .where(eq(whatsappLinks.userId, req.userId))
      .limit(1);

    return res.json({
      user: toPublicUser(req.user),
      subscription: sub || { planCode: "free", billingCycle: "monthly", status: "active" },
      whatsapp: wa
        ? {
            verified: wa.verified,
            phoneNumber: wa.phoneNumber,
            defaultBusinessId: wa.defaultBusinessId,
            notificationsEnabled: wa.notificationsEnabled,
          }
        : null,
    });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || "Failed to load profile" });
  }
});

router.patch("/profile", requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.userId) return res.status(401).json({ error: "Unauthorized" });
    const { name, currency, accountType, onboardingCompleted } = req.body || {};
    const patch: Record<string, any> = {};
    if (typeof name === "string" && name.trim()) patch.name = name.trim().slice(0, 120);
    if (typeof currency === "string" && /^[A-Z]{3}$/.test(currency.trim().toUpperCase())) {
      patch.currency = currency.trim().toUpperCase();
    }
    if (typeof accountType === "string" && ["personal", "business", "enterprise"].includes(accountType)) {
      patch.accountType = accountType;
    }
    if (typeof onboardingCompleted === "boolean") patch.onboardingCompleted = onboardingCompleted;

    const updated = await updateUserProfile(req.userId, patch);
    if (!updated) return res.status(404).json({ error: "User not found" });
    return res.json({ user: toPublicUser(updated) });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || "Failed to update profile" });
  }
});

export default router;
