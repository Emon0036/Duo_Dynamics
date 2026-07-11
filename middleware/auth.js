const authService = require("../services/authService");

function attachUser(req, res, next) {
  req.user = req.session?.userId ? authService.getById(req.session.userId) : null;
  res.locals.currentUser = req.user;
  next();
}

function requireAuth(req, res, next) {
  if (req.user) return next();
  if (req.path.startsWith("/api/")) return res.status(401).json({ error: "Authentication required", status: 401 });
  if (req.method === "GET" && req.accepts("html") && !req.originalUrl.startsWith("/favicon")) req.session.returnTo = req.originalUrl;
  return res.redirect("/login");
}

function requireCaseAccess(req, res, next) {
  if (!authService.canMutateCases(req.user)) { const error = new Error("This role cannot change cases."); error.status = 403; return next(error); }
  next();
}

function requireIngestAccess(req, res, next) {
  if (!authService.canIngest(req.user)) { const error = new Error("This role cannot update feeds."); error.status = 403; return next(error); }
  next();
}

module.exports = { attachUser, requireAuth, requireCaseAccess, requireIngestAccess };
