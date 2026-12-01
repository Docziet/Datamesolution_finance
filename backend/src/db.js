import "dotenv/config";

// MOCKED — in-memory database replacing better-sqlite3 (data resets on container sleep).
const tables = {
  users: new Map(), // id (number) -> row
  categories: new Map(), // id (string) -> row
  transactions: new Map(), // id (string) -> row
  savings_goals: new Map(), // id (string) -> row
  budgets: new Map(), // id (string) -> row
};

let nextUserId = 1;
let lastSeq = 0;

export function nextSeq() {
  lastSeq = Math.max(Date.now(), lastSeq + 1);
  return lastSeq;
}

export function currentSeq() {
  return lastSeq;
}

export const db = {
  pragma() {},
  exec() {},
  transaction(fn) {
    return (...args) => fn(...args);
  },
  prepare(sql) {
    const q = sql.replace(/\s+/g, " ").trim();

    // Users queries
    if (q === "SELECT id FROM users WHERE email = ?") {
      return {
        get(email) {
          for (const u of tables.users.values()) {
            if (u.email === email) return { id: u.id };
          }
          return undefined;
        },
      };
    }

    if (q === "INSERT INTO users (name, email, passwordHash, currency) VALUES (?, ?, ?, ?)") {
      return {
        run(name, email, passwordHash, currency) {
          const id = nextUserId++;
          tables.users.set(id, {
            id,
            name,
            email,
            passwordHash,
            currency: currency || "NGN",
            createdAt: new Date().toISOString(),
          });
          return { lastInsertRowid: id, changes: 1 };
        },
      };
    }

    if (q === "SELECT * FROM users WHERE id = ?") {
      return {
        get(id) {
          const u = tables.users.get(Number(id));
          return u ? { ...u } : undefined;
        },
      };
    }

    if (q === "SELECT * FROM users WHERE email = ?") {
      return {
        get(email) {
          for (const u of tables.users.values()) {
            if (u.email === email) return { ...u };
          }
          return undefined;
        },
      };
    }

    if (q === "SELECT id, name FROM users") {
      return {
        all() {
          return Array.from(tables.users.values()).map((u) => ({ id: u.id, name: u.name }));
        },
      };
    }

    // Default category insert during registration
    if (q.startsWith("INSERT INTO categories (id, userId, name, type, color, updatedAt, syncedAt, deleted)")) {
      return {
        run(id, userId, name, type, color, updatedAt, syncedAt) {
          tables.categories.set(id, {
            id,
            userId,
            name,
            type,
            color,
            updatedAt,
            syncedAt,
            deleted: 0,
          });
          return { changes: 1 };
        },
      };
    }

    // Report engine queries
    if (q.includes("FROM transactions t LEFT JOIN categories c ON c.id = t.categoryId")) {
      return {
        all(userId, startIso, endIso) {
          const rows = [];
          for (const t of tables.transactions.values()) {
            if (t.userId === userId && t.deleted === 0 && t.date >= startIso && t.date < endIso) {
              const cat = t.categoryId ? tables.categories.get(t.categoryId) : null;
              rows.push({ ...t, categoryName: cat ? cat.name : null });
            }
          }
          return rows;
        },
      };
    }

    if (q === "SELECT * FROM transactions WHERE userId = ? AND deleted = 0 AND date >= ? AND date < ?") {
      return {
        all(userId, startIso, endIso) {
          const rows = [];
          for (const t of tables.transactions.values()) {
            if (t.userId === userId && t.deleted === 0 && t.date >= startIso && t.date < endIso) {
              rows.push({ ...t });
            }
          }
          return rows;
        },
      };
    }

    // Generic sync queries per table
    let m;
    if ((m = q.match(/^SELECT userId, updatedAt FROM (\w+) WHERE id = \?$/))) {
      const store = tables[m[1]];
      return {
        get(id) {
          const r = store?.get(id);
          return r ? { userId: r.userId, updatedAt: r.updatedAt } : undefined;
        },
      };
    }

    if ((m = q.match(/^INSERT OR REPLACE INTO (\w+) \(([^)]+)\) VALUES \(([^)]+)\)$/))) {
      const store = tables[m[1]];
      const cols = m[2].split(",").map((c) => c.trim());
      return {
        run(...vals) {
          const row = {};
          cols.forEach((col, i) => {
            row[col] = vals[i];
          });
          store.set(row.id, row);
          return { changes: 1 };
        },
      };
    }

    if ((m = q.match(/^SELECT \* FROM (\w+) WHERE userId = \? AND syncedAt > \? ORDER BY syncedAt$/))) {
      const store = tables[m[1]];
      return {
        all(userId, since) {
          const rows = [];
          for (const r of store.values()) {
            if (r.userId === userId && r.syncedAt > since) rows.push({ ...r });
          }
          rows.sort((a, b) => a.syncedAt - b.syncedAt);
          return rows;
        },
      };
    }

    if ((m = q.match(/^SELECT \* FROM (\w+) WHERE id = \?$/))) {
      const store = tables[m[1]];
      return {
        get(id) {
          const r = store?.get(id);
          return r ? { ...r } : undefined;
        },
      };
    }

    return {
      get: () => undefined,
      all: () => [],
      run: () => ({ changes: 0 }),
    };
  },
};
