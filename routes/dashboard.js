const express = require("express");
const multer = require("multer");
const analytics = require("../services/analyticsService");
const storeService = require("../services/storeService");
const caseService = require("../services/caseService");
const ingestionService = require("../services/ingestionService");
const authService = require("../services/authService");
const wrapAsync = require("../Utility/wrapAsync");
const { verifyCsrf } = require("../middleware/csrf");
const { requireCaseAccess, requireIngestAccess } = require("../middleware/auth");

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: 512 * 1024, files: 1 },
  fileFilter: (req, file, callback) => callback(null, file.originalname.toLowerCase().endsWith(".csv") || file.mimetype === "text/csv"),
});

function roleAwareDashboard(user) {
  const data = analytics.getDashboard(storeService.getState());
  if (!user.provider) return data;
  data.providers = data.providers.filter((provider) => provider.id === user.provider);
  data.alerts = data.alerts.filter((alert) => alert.provider === user.provider);
  data.cases = data.cases.filter((item) => item.provider === user.provider);
  data.summary.totalEmoney = data.providers.reduce((sum, provider) => sum + provider.balance, 0);
  data.summary.openAlerts = data.alerts.filter((alert) => alert.status !== "resolved").length;
  return data;
}

router.get("/", (req, res) => res.render("dashboard", { title: "Command Center", data: roleAwareDashboard(req.user) }));
router.get("/alerts", (req, res) => res.render("alerts", { title: "Explainable Alerts", data: roleAwareDashboard(req.user), notice: req.query.notice || null }));
router.get("/cases", (req, res) => res.render("cases", { title: "Case Coordination", data: roleAwareDashboard(req.user), owners: authService.users.filter((user) => ["operations", "risk", "management"].includes(user.role)), notice: req.query.notice || null }));
router.get("/simulation", (req, res) => res.render("simulation", { title: "Scenario Lab", data: roleAwareDashboard(req.user) }));
router.get("/methodology", (req, res) => res.render("methodology", { title: "Trust & Methodology", data: roleAwareDashboard(req.user), persistence: storeService.getStatus() }));
router.get("/network", (req, res) => {
  const network = analytics.getNetworkDashboard(storeService.getState(), req.query);
  if (req.user.provider) {
    network.outlets = network.outlets.map((outlet) => ({ ...outlet, totalEmoney: outlet.providerBalances[req.user.provider] }));
    network.scopeLabel = `${req.user.provider} e-money`;
  } else network.scopeLabel = "Separate e-money total";
  res.render("network", { title: "Network Readiness", network, data: roleAwareDashboard(req.user) });
});
router.get("/data", requireIngestAccess, (req, res) => res.render("data", { title: "Data Feeds", data: roleAwareDashboard(req.user), notice: req.query.notice || null }));

router.post("/alerts/:id/cases", requireCaseAccess, verifyCsrf, wrapAsync(async (req, res) => {
  const item = await caseService.createCase(req.params.id, req.user);
  res.redirect(`/cases?notice=${encodeURIComponent(`${item.id} is ready for review.`)}`);
}));

router.post("/cases/:id/status", requireCaseAccess, verifyCsrf, wrapAsync(async (req, res) => {
  await caseService.transitionCase(req.params.id, String(req.body.status), req.user);
  res.redirect(`/cases?notice=${encodeURIComponent("Case status and audit trail updated.")}`);
}));
router.post("/cases/:id/notes", requireCaseAccess, verifyCsrf, wrapAsync(async (req, res) => {
  await caseService.addNote(req.params.id, req.body.note, req.user);
  res.redirect(`/cases?notice=${encodeURIComponent("Case note added.")}`);
}));
router.post("/cases/:id/assign", requireCaseAccess, verifyCsrf, wrapAsync(async (req, res) => {
  await caseService.assignCase(req.params.id, req.body.ownerId, req.user);
  res.redirect(`/cases?notice=${encodeURIComponent("Case owner updated.")}`);
}));

router.post("/data/snapshot", requireIngestAccess, verifyCsrf, wrapAsync(async (req, res) => {
  await ingestionService.updateSnapshot(req.body, req.user);
  res.redirect(`/data?notice=${encodeURIComponent("Snapshot validated, saved, and analytics recalculated.")}`);
}));
router.post("/data/transactions", requireIngestAccess, upload.single("transactions"), verifyCsrf, wrapAsync(async (req, res) => {
  if (!req.file) { const error = new Error("Choose a valid CSV file under 512 KB."); error.status = 400; throw error; }
  const result = await ingestionService.importCsv(req.file.buffer, req.user);
  res.redirect(`/data?notice=${encodeURIComponent(`${result.imported} anonymized rows imported.`)}`);
}));

module.exports = router;
