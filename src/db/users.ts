import { randomUUID } from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import { db } from "./index.ts";
import { categories, subscriptions, users } from "./schema.ts";

export const DEFAULT_CATEGORIES = [
  { name: "Salary", type: "income", color: "#15803D", icon: "wallet" },
  { name: "Freelance", type: "income", color: "#2F8F6B", icon: "trend" },
  { name: "Gift", type: "income", color: "#2563EB", icon: "plus" },
  { name: "Food", type: "expense", color: "#DC2626", icon: "transactions" },
  { name: "Transport", type: "expense", color: "#C06B4E", icon: "trend" },
  { name: "Rent", type: "expense", color: "#8C3A2B", icon: "dashboard" },
  { name: "Utilities", type: "expense", color: "#B5533C", icon: "budgets" },
  { name: "Entertainment", type: "expense", color: "#D68A64", icon: "coach" },
  { name: "Health", type: "expense", color: "#7C5C8A", icon: "savings" },
  { name: "Education", type: "expense", color: "#393185", icon: "reports" },
  { name: "Other", type: "expense", color: "#5B6478", icon: "transactions" },
];

export type PublicUser = {
  id: number;
  uid: string;
  name: string;
  email: string;
  currency: string;
  accountType: string;
  onboardingCompleted: boolean;
  role: string;
};

export function isBootstrapAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  const configured = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const allowlist = new Set(["davechidoz@gmail.com", ...configured]);
  return allowlist.has(normalized);
}

export function toPublicUser(u: typeof users.$inferSelect): PublicUser {
  return {
    id: u.id,
    uid: u.uid,
    name: u.name,
    email: u.email,
    currency: u.currency,
    accountType: u.accountType,
    onboardingCompleted: u.onboardingCompleted,
    role: isBootstrapAdminEmail(u.email) ? "admin" : u.role,
  };
}

async function seedDefaultsForUser(userId: number) {
  const [{ value: catCount }] = await db
    .select({ value: count() })
    .from(categories)
    .where(and(eq(categories.userId, userId), eq(categories.deleted, 0)));

  if (Number(catCount) === 0) {
    const now = Date.now();
    await db
      .insert(categories)
      .values(
        DEFAULT_CATEGORIES.map((c, idx) => ({
          id: randomUUID(),
          userId,
          businessId: null,
          name: c.name.trim(),
          type: c.type,
          color: c.color,
          icon: c.icon,
          isSystem: 0,
          systemKey: null,
          archived: 0,
          updatedAt: now,
          syncedAt: now + idx,
          deleted: 0,
        }))
      )
      .onConflictDoNothing();
  }

  await db
    .insert(subscriptions)
    .values({
      userId,
      planCode: "free",
      billingCycle: "monthly",
      status: "active",
    })
    .onConflictDoNothing({ target: subscriptions.userId });
}

export async function getOrCreateFirebaseUser(uid: string, email: string, name: string) {
  try {
    const normalizedEmail = (email || `${uid}@firebase.local`).toLowerCase();
    const displayName = (name || normalizedEmail.split("@")[0] || "Datamesolution User").trim();

    const existingByEmail = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    let userRow: typeof users.$inferSelect;
    const bootstrapAdmin = isBootstrapAdminEmail(normalizedEmail);

    if (existingByEmail.length > 0 && existingByEmail[0].uid !== uid) {
      const updated = await db
        .update(users)
        .set({
          uid,
          name: existingByEmail[0].name || displayName,
          ...(bootstrapAdmin ? { role: "admin" } : {}),
        })
        .where(eq(users.id, existingByEmail[0].id))
        .returning();
      userRow = updated[0];
    } else {
      const result = await db
        .insert(users)
        .values({
          uid,
          email: normalizedEmail,
          name: displayName,
          currency: "NGN",
          accountType: "personal",
          onboardingCompleted: false,
          role: bootstrapAdmin ? "admin" : "user",
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email: normalizedEmail,
            ...(bootstrapAdmin ? { role: "admin" } : {}),
          },
        })
        .returning();
      userRow = result[0];
    }

    await seedDefaultsForUser(userRow.id);
    return userRow;
  } catch (error) {
    console.error("Database getOrCreateFirebaseUser failed:", error);
    throw new Error("Unable to load user account. Please try again.", { cause: error });
  }
}

export async function getUserById(id: number) {
  try {
    const rows = await db.select().from(users).where(eq(users.id, id)).limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error("Database getUserById failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function getUserByEmail(email: string) {
  try {
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, email.toLowerCase()))
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error("Database getUserByEmail failed:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function createPasswordUser(params: {
  name: string;
  email: string;
  passwordHash: string;
  currency?: string;
  accountType?: string;
}) {
  try {
    const uid = `local:${randomUUID()}`;
    const normalizedEmail = params.email.toLowerCase().trim();
    const inserted = await db
      .insert(users)
      .values({
        uid,
        name: params.name.trim(),
        email: normalizedEmail,
        passwordHash: params.passwordHash,
        currency: params.currency || "NGN",
        accountType: params.accountType || "personal",
        onboardingCompleted: false,
        role: isBootstrapAdminEmail(normalizedEmail) ? "admin" : "user",
      })
      .returning();

    const userRow = inserted[0];
    await seedDefaultsForUser(userRow.id);
    return userRow;
  } catch (error) {
    console.error("Database createPasswordUser failed:", error);
    throw new Error("Unable to create user account. Please try again.", { cause: error });
  }
}

export async function updateUserProfile(
  userId: number,
  patch: Partial<{
    name: string;
    currency: string;
    accountType: string;
    onboardingCompleted: boolean;
  }>
) {
  try {
    const updated = await db
      .update(users)
      .set(patch)
      .where(eq(users.id, userId))
      .returning();
    return updated[0] || null;
  } catch (error) {
    console.error("Database updateUserProfile failed:", error);
    throw new Error("Unable to update profile.", { cause: error });
  }
}
