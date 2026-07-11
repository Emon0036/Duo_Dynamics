const crypto = require("crypto");
const express = require("express");
const rateLimit = require("express-rate-limit");
const analytics = require("../services/analyticsService");
const storeService = require("../services/storeService");
const aiService = require("../services/aiExplanationService");
const authService = require("../services/authService");
const wrapAsync = require("../Utility/wrapAsync");
const { verifyCsrf } = require("../middleware/csrf");

const router = express.Router();
const explanationLimiter = rateLimit({ windowMs: 10 * 60_000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false, message: { error: "AI briefing limit reached. Use the existing evidence or try later.", status: 429 } });

const visibleTo = (user, item) => !user.provider || item.provider === user.provider;

router.get("/dashboard", (req, res) => {
  const data = analytics.getDashboard(storeService.getState());
  data.providers = data.providers.filter((provider) => !req.user.provider || provider.id === req.user.provider);
  data.alerts = data.alerts.filter((alert) => visibleTo(req.user, alert));
  data.cases = data.cases.filter((item) => visibleTo(req.user, item));
  data.summary.totalEmoney = data.providers.reduce((sum, provider) => sum + provider.balance, 0);
  data.summary.openAlerts = data.alerts.filter((alert) => alert.status !== "resolved").length;
  res.json(data);
});

router.get("/alerts", (req, res) => {
  let alerts = analytics.getAlerts(storeService.getState()).filter((alert) => visibleTo(req.user, alert));
  if (req.query.provider) alerts = alerts.filter((alert) => alert.provider === req.query.provider);
  if (req.query.severity) alerts = alerts.filter((alert) => alert.severity === req.query.severity);
  if (req.query.type) alerts = alerts.filter((alert) => alert.type === req.query.type);
  res.json({ data: alerts, count: alerts.length });
});

router.post("/simulate", verifyCsrf, (req, res) => {
  let data = analytics.simulate(req.body, storeService.getState());
  if (req.user.provider) data = data.filter((provider) => provider.id === req.user.provider || provider.id === "shared");
  res.json({ data, advisoryOnly: true, generatedAt: new Date().toISOString() });
});

router.post("/alerts/:id/explain", explanationLimiter, verifyCsrf, wrapAsync(async (req, res) => {
  const state = storeService.getState();
  const alert = analytics.getAlertById(req.params.id, state);
  if (!alert) return res.status(404).json({ error: "Alert not found", status: 404 });
  if (!visibleTo(req.user, alert) || !authService.canAccessProvider(req.user, alert.provider === "shared" ? null : alert.provider)) return res.status(403).json({ error: "Provider boundary denied", status: 403 });
  const evidenceHash = crypto.createHash("sha256").update(JSON.stringify({ id: alert.id, evidence: alert.evidence, confidence: alert.confidence, explanation: alert.explanation })).digest("hex");
  const existing = state.aiExplanations?.[alert.id];
  const mayForce = ["risk", "management"].includes(req.user.role);
  if (existing?.mode === "ai" && existing.evidenceHash === evidenceHash && !(req.body.force === true && mayForce)) return res.json({ data: existing, cached: true });
  const explanation = await aiService.explainAlert(alert);
  const record = { ...explanation, alertId: alert.id, evidenceHash, model: aiService.getStatus().model, promptVersion: "safe-alert-v1", generatedAt: new Date().toISOString(), generatedBy: req.user.name };
  await storeService.mutate((current) => {
    current.aiExplanations ||= {};
    if (record.mode === "ai") current.aiExplanations[alert.id] = record;
    current.auditLog.push({ at: record.generatedAt, actor: req.user.name, action: `ai.explanation_${record.mode}`, target: alert.id });
  });
  res.json({ data: record, cached: false });
}));

router.get("/cases", (req, res) => res.json({ data: storeService.getState().cases.filter((item) => visibleTo(req.user, item)) }));
router.get("/audit", (req, res) => {
  if (!["risk", "management"].includes(req.user.role)) return res.status(403).json({ error: "Audit access requires risk or management role", status: 403 });
  res.json({ data: storeService.getState().auditLog.slice().reverse().slice(0, 200) });
});

module.exports = router;
