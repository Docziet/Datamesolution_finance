import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { db, nextSeq } from "../db.js";

const router = Router();

const DEFAULT_CATEGORIES = [
  { name: "Salary", type: "income", color: "#1F6F5C" },
  { name: "Freelance", type: "income", color: "#2F8F6B" },
  { name: "Gift", type: "income", color: "#59A98C" },
  { name: "Food", type: "expense", color: "#A64B36" },
  { name: "Transport", type: "expense", color: "#C06B4E" },
  { name: "Rent", type: "expense", color: "#8C3A2B" },
  { name: "Utilities", type: "expense", color: "#B5533C" },
  { name: "Entertainment", type: "expense", color: "#D68A64" },
  { name: "Health", type: "expense", color: "#7C5C8A" },
  { name: "Education", type: "expense", color: "#4C6A92" },
  { name: "Other", type: "expense", color: "#7A7367" },
];

const JWT_SECRET = process.env.JWT_SECRET || "datamesolution-dev-jwt-secret";
// Long expiry on purpose: the app is offline-first, so a session should outlive short offline spells.
const signToken = (userId) => jwt.sign({ userId }, JWT_SECRET, { expiresIn: "30d" });
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, currency: u.currency });

router.post("/register", (req, res) => {
  const { name, email, password, currency } = req.body || {};
  if (!name || !email || !password) {
    return res.status(400).json({ error: "name, email and password are required" });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters" });
  }
  if (db.prepare("SELECT id FROM users WHERE email = ?").get(email.toLowerCase())) {
    return res.status(409).json({ error: "An account with this email already exists" });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const insertCat = db.prepare(
    `INSERT INTO categories (id, userId, name, type, color, updatedAt, syncedAt, deleted)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
  );

  const userId = db.transaction(() => {
    const info = db
      .prepare("INSERT INTO users (name, email, passwordHash, currency) VALUES (?, ?, ?, ?)")
      .run(name, email.toLowerCase(), passwordHash, currency || "NGN");
    const id = Number(info.lastInsertRowid);
    for (const c of DEFAULT_CATEGORIES) {
      insertCat.run(randomUUID(), id, c.name, c.type, c.color, Date.now(), nextSeq());
    }
    return id;
  })();

  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
  res.status(201).json({ token: signToken(user.id), user: publicUser(user) });
});

router.post("/login", (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: "email and password are required" });

  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email.toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.passwordHash)) {
    return res.status(401).json({ error: "Invalid email or password" });
  }
  res.json({ token: signToken(user.id), user: publicUser(user) });
});

export default router;
