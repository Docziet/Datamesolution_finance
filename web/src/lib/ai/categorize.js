// On-device smart categorisation: a Naive Bayes text classifier.
// It starts with seed keywords (so it works on day one) and keeps learning from the user's own
// categorised transactions — all in the browser, no network, no external model.

const SEEDS = {
  food: ["lunch", "dinner", "breakfast", "groceries", "grocery", "restaurant", "food", "snack", "rice", "chicken", "pizza", "suya", "shawarma", "bread", "market", "buka", "eat", "drink", "water", "fish", "meat", "provisions", "cafe"],
  transport: ["uber", "bolt", "taxi", "fuel", "petrol", "bus", "transport", "fare", "keke", "ride", "parking", "okada", "flight", "ticket", "diesel"],
  rent: ["rent", "landlord", "accommodation", "hostel", "lodge", "agent"],
  utilit: ["electricity", "nepa", "light", "internet", "data", "airtime", "wifi", "bill", "dstv", "gotv", "subscription", "recharge", "token", "phone"],
  entertain: ["movie", "cinema", "netflix", "game", "party", "club", "concert", "spotify", "outing", "fun", "gaming", "bet"],
  health: ["hospital", "drug", "drugs", "pharmacy", "medicine", "clinic", "doctor", "dentist", "medical", "test"],
  educat: ["school", "tuition", "book", "books", "course", "fees", "exam", "textbook", "udemy", "print", "project", "stationery"],
  salary: ["salary", "wage", "paycheck", "stipend", "payroll", "monthly"],
  freelance: ["freelance", "client", "gig", "contract", "commission", "consulting", "design"],
  gift: ["gift", "present", "allowance", "birthday", "dad", "mum", "mom", "family", "pocket"],
};

export function tokenize(text) {
  return (text || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((t) => t.length > 1);
}

function seedFor(name) {
  const n = name.toLowerCase();
  for (const key of Object.keys(SEEDS)) if (n.includes(key)) return SEEDS[key];
  return [];
}

export function buildModel(transactions, categories) {
  const model = { cats: {}, vocab: new Set() };
  for (const c of categories) {
    if (c.deleted) continue;
    const m = { type: c.type, tokens: {}, total: 0, docs: 1 };
    for (const tok of seedFor(c.name)) { m.tokens[tok] = (m.tokens[tok] || 0) + 3; m.total += 3; model.vocab.add(tok); }
    model.cats[c.id] = m;
  }
  for (const t of transactions) {
    if (t.deleted || !t.categoryId || !t.note) continue;
    const m = model.cats[t.categoryId];
    if (!m) continue;
    m.docs += 1;
    for (const tok of tokenize(t.note)) { m.tokens[tok] = (m.tokens[tok] || 0) + 1; m.total += 1; model.vocab.add(tok); }
  }
  return model;
}

/** Returns { categoryId, confidence } or null when the text has no known words. */
export function suggestCategory(model, text, type = "expense") {
  const tokens = tokenize(text).filter((t) => model.vocab.has(t));
  if (!tokens.length) return null;
  // Only categories that have some vocabulary can be predicted (an empty "Other" would otherwise win by default).
  const candidates = Object.entries(model.cats).filter(([, m]) => m.type === type && m.total > 0);
  if (!candidates.length) return null;

  const ALPHA = 0.1; // light smoothing keeps confidence meaningful with many categories
  const V = model.vocab.size || 1;
  const totalDocs = candidates.reduce((a, [, m]) => a + m.docs, 0);
  const scores = candidates.map(([id, m]) => {
    let lp = Math.log(m.docs / totalDocs);
    for (const tok of tokens) lp += Math.log(((m.tokens[tok] || 0) + ALPHA) / (m.total + ALPHA * V));
    return { id, lp };
  });
  const max = Math.max(...scores.map((s) => s.lp));
  const exps = scores.map((s) => ({ id: s.id, p: Math.exp(s.lp - max) }));
  const z = exps.reduce((a, e) => a + e.p, 0);
  const best = exps.sort((a, b) => b.p - a.p)[0];
  return { categoryId: best.id, confidence: best.p / z };
}
