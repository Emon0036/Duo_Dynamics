const authService = require("./authService");
const storeService = require("./storeService");
const analytics = require("./analyticsService");

const transitions = {
  open: ["acknowledged"],
  acknowledged: ["escalated", "resolved"],
  escalated: ["resolved"],
  resolved: ["open"],
};

function cleanNote(value) {
  return String(value || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 700);
}

function assertProviderAccess(user, provider) {
  if (provider === "shared" && !["risk", "management"].includes(user.role)) {
    const error = new Error("Shared-cash cases require risk or management ownership."); error.status = 403; throw error;
  }
  if (provider !== "shared" && !authService.canAccessProvider(user, provider)) {
    const error = new Error("You cannot modify another provider's case."); error.status = 403; throw error;
  }
}

async function createCase(alertId, user) {
  return storeService.mutate((state) => {
    const alert = analytics.getAlertById(alertId, state);
    if (!alert) { const error = new Error("Alert not found."); error.status = 404; throw error; }
    assertProviderAccess(user, alert.provider);
    const existing = state.cases.find((item) => item.alertId === alert.id && item.status !== "resolved");
    if (existing) return existing;
    const providerLabel = alert.provider === "shared" ? "Shared Cash Coordination" : `${state.providers.find((provider) => provider.id === alert.provider)?.name} Sylhet Operations`;
    const createdAt = new Date().toISOString();
    const item = {
      id: `CASE-${String(Date.now()).slice(-6)}`, alertId: alert.id, provider: alert.provider, severity: alert.severity, status: "open",
      recipient: providerLabel, owner: user.name, ownerId: user.id, nextStep: alert.recommendation,
      createdAt, acknowledgedAt: null, escalatedAt: null, resolvedAt: null, notes: [],
      history: [{ at: createdAt, actor: user.name, action: `Case created and routed to ${providerLabel}` }],
    };
    state.cases.unshift(item);
    state.auditLog.push({ at: createdAt, actor: user.name, action: "case.created", target: item.id });
    return item;
  });
}

async function transitionCase(caseId, nextStatus, user) {
  return storeService.mutate((state) => {
    const item = state.cases.find((entry) => entry.id === caseId);
    if (!item) { const error = new Error("Case not found."); error.status = 404; throw error; }
    assertProviderAccess(user, item.provider);
    if (!(transitions[item.status] || []).includes(nextStatus)) {
      const error = new Error(`A ${item.status} case cannot move directly to ${nextStatus}.`); error.status = 400; throw error;
    }
    const at = new Date().toISOString();
    item.status = nextStatus;
    if (nextStatus === "acknowledged") item.acknowledgedAt = at;
    if (nextStatus === "escalated") item.escalatedAt = at;
    if (nextStatus === "resolved") item.resolvedAt = at;
    if (nextStatus === "open") item.resolvedAt = null;
    item.history.push({ at, actor: user.name, action: `Status changed to ${nextStatus}` });
    state.auditLog.push({ at, actor: user.name, action: `case.${nextStatus}`, target: item.id });
    return item;
  });
}

async function addNote(caseId, text, user) {
  const note = cleanNote(text);
  if (note.length < 3) { const error = new Error("A case note must contain at least 3 characters."); error.status = 400; throw error; }
  return storeService.mutate((state) => {
    const item = state.cases.find((entry) => entry.id === caseId);
    if (!item) { const error = new Error("Case not found."); error.status = 404; throw error; }
    assertProviderAccess(user, item.provider);
    const at = new Date().toISOString();
    item.notes ||= [];
    item.notes.push({ id: `NOTE-${Date.now()}`, at, actor: user.name, text: note });
    item.history.push({ at, actor: user.name, action: "Case note added" });
    state.auditLog.push({ at, actor: user.name, action: "case.note_added", target: item.id });
    return item;
  });
}

async function assignCase(caseId, ownerId, user) {
  const owner = authService.getById(ownerId);
  if (!owner || !["operations", "risk", "management"].includes(owner.role)) { const error = new Error("Select a valid case owner."); error.status = 400; throw error; }
  return storeService.mutate((state) => {
    const item = state.cases.find((entry) => entry.id === caseId);
    if (!item) { const error = new Error("Case not found."); error.status = 404; throw error; }
    assertProviderAccess(user, item.provider); assertProviderAccess(owner, item.provider);
    const at = new Date().toISOString(); item.ownerId = owner.id; item.owner = owner.name;
    item.history.push({ at, actor: user.name, action: `Case assigned to ${owner.name}` });
    state.auditLog.push({ at, actor: user.name, action: "case.assigned", target: item.id });
    return item;
  });
}

module.exports = { transitions, createCase, transitionCase, addNote, assignCase };
