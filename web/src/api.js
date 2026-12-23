function resolveApiUrl() {
  const envUrl = import.meta.env?.VITE_API_URL;
  if (typeof window !== "undefined") {
    const isLegacyLocal4000 = /^https?:\/\/(localhost|127\.0\.0\.1):4000(\/|$)/i.test(envUrl || "");
    const isAnyLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(envUrl || "");
    const onLocalHost =
      window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    if (envUrl && !isLegacyLocal4000 && (onLocalHost || !isAnyLocal)) {
      return envUrl.replace(/\/$/, "");
    }
    return "/api";
  }
  return envUrl && !/:4000(\/|$)/.test(envUrl)
    ? envUrl
    : `http://localhost:${process.env.PORT || 3000}/api`;
}

export const API_URL = resolveApiUrl();

let memoryToken = null;
let dynamicTokenGetter = null;
let authenticatedSession = false;

export function setAuthToken(token) {
  memoryToken = token || null;
  if (token) authenticatedSession = true;
}

export function setAuthenticatedSession(active) {
  authenticatedSession = Boolean(active);
}

export function setDynamicTokenGetter(fn) {
  dynamicTokenGetter = fn;
}

export const getToken = () => {
  if (memoryToken) return memoryToken;
  if (typeof window === "undefined" && typeof globalThis.localStorage !== "undefined") {
    return globalThis.localStorage.getItem("ft_token");
  }
  return null;
};

export const hasAuthSession = () => Boolean(authenticatedSession || getToken());

async function resolveBearerToken() {
  if (dynamicTokenGetter) {
    try {
      const fbToken = await dynamicTokenGetter();
      if (fbToken) return fbToken;
    } catch {
      // fall back to memory token
    }
  }
  return getToken();
}

export async function getLiveWsUrl() {
  const token = await resolveBearerToken();
  const base =
    API_URL.startsWith("http")
      ? API_URL.replace(/^http/i, "ws")
      : `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}${API_URL}`;
  const url = `${base.replace(/\/$/, "")}/live`;
  return token ? `${url}?token=${encodeURIComponent(token)}` : url;
}

async function request(path, { method = "GET", body, auth = true } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth) {
    const token = await resolveBearerToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      credentials: typeof window !== "undefined" ? "include" : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Can't reach the server. Check your connection.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  register: (payload) => request("/auth/register", { method: "POST", body: payload, auth: false }),
  login: (payload) => request("/auth/login", { method: "POST", body: payload, auth: false }),
  firebaseAuth: async (idToken) => {
    let r;
    try {
      r = await fetch(`${API_URL}/auth/firebase`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        credentials: "include",
      });
    } catch {
      throw new Error("Can't reach the server. Check your connection.");
    }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Google sign-in failed");
    return d;
  },
  logout: () => request("/auth/logout", { method: "POST" }).catch(() => ({})),
  me: () => request("/auth/me"),
  updateProfile: (payload) => request("/auth/profile", { method: "PATCH", body: payload }),
  sync: (since, changes) => request("/sync", { method: "POST", body: { since, changes } }),
  aiStatus: () => request("/ai/status"),
  aiUsage: () => request("/ai/usage"),
  aiChat: (message, context, workspaceId = "personal", history = []) =>
    request("/ai/chat", { method: "POST", body: { message, context, workspaceId, history } }),
  billingPlans: () => request("/billing/plans", { auth: false }),
  billingStatus: () => request("/billing/status"),
  billingManualList: () => request("/billing/manual"),
  billingManualSubmit: (payload) =>
    request("/billing/manual", { method: "POST", body: payload }),
  billingCheckout: (planCode, billingCycle) =>
    request("/billing/checkout", { method: "POST", body: { planCode, billingCycle } }),
  billingVerify: (reference) =>
    request(`/billing/verify?reference=${encodeURIComponent(reference)}`),
  adminOverview: () => request("/admin/overview"),
  adminUsers: (q = "") =>
    request(q ? `/admin/users?q=${encodeURIComponent(q)}` : "/admin/users"),
  adminResetPassword: (userId, newPassword) =>
    request(`/admin/users/${userId}/reset-password`, {
      method: "POST",
      body: { newPassword },
    }),
  adminUpdateRole: (userId, role) =>
    request(`/admin/users/${userId}/role`, {
      method: "PATCH",
      body: { role },
    }),
  adminPayments: (status = "all") =>
    request(`/admin/payments?status=${encodeURIComponent(status)}`),
  adminApprovePayment: (paymentId, reviewNote = "") =>
    request(`/admin/payments/${paymentId}/approve`, {
      method: "POST",
      body: { reviewNote },
    }),
  adminRejectPayment: (paymentId, reviewNote = "") =>
    request(`/admin/payments/${paymentId}/reject`, {
      method: "POST",
      body: { reviewNote },
    }),
  whatsappStatus: () => request("/whatsapp/status"),
  whatsappLink: (payload) => request("/whatsapp/link", { method: "POST", body: payload }),
  whatsappUnlink: () => request("/whatsapp/link", { method: "DELETE" }),
  auditLogs: () => request("/audit"),
  addAuditLog: (payload) => request("/audit", { method: "POST", body: payload }),
  debtsOverview: () => request("/debts/overview"),
  allocateDebtPayment: (payload) => request("/debts/allocate", { method: "POST", body: payload }),
  mergeContactsApi: (payload) => request("/contacts/merge", { method: "POST", body: payload }),
  listShares: (resourceId = "") =>
    request(resourceId ? `/shares?resourceId=${encodeURIComponent(resourceId)}` : "/shares"),
  createShare: (payload) => request("/shares", { method: "POST", body: payload }),
  revokeShare: (token) => request(`/shares/${encodeURIComponent(token)}/revoke`, { method: "POST" }),
  getBudgetReminders: (monthKey = "") =>
    request(monthKey ? `/budget-reminders?monthKey=${encodeURIComponent(monthKey)}` : "/budget-reminders"),
  saveBudgetReminder: (payload) => request("/budget-reminders", { method: "POST", body: payload }),
  aiRagStatus: () => request("/ai/rag-status"),
};
