const express = require("express");
const rateLimit = require("express-rate-limit");
const authService = require("../services/authService");
const { verifyCsrf } = require("../middleware/csrf");

const router = express.Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: process.env.NODE_ENV === "test" ? 100 : 10, skipSuccessfulRequests: true, standardHeaders: "draft-7", legacyHeaders: false, message: "Too many unsuccessful sign-in attempts. Try again later." });

router.get("/login", (req, res) => {
  if (req.user) return res.redirect("/");
  res.render("login", { title: "Secure demo access", error: null, demoUsers: authService.users });
});

router.post("/login", loginLimiter, verifyCsrf, async (req, res) => {
  const user = await authService.authenticate(req.body.email, req.body.password);
  if (!user) return res.status(401).render("login", { title: "Secure demo access", error: "Email or password is incorrect.", demoUsers: authService.users });
  const destination = req.session.returnTo || "/";
  req.session.regenerate((error) => {
    if (error) return res.status(500).render("login", { title: "Secure demo access", error: "Could not start a secure session.", demoUsers: authService.users });
    req.session.userId = user.id;
    req.session.csrfToken = require("crypto").randomBytes(24).toString("hex");
    res.redirect(destination);
  });
});

router.post("/logout", verifyCsrf, (req, res) => req.session.destroy(() => res.redirect("/login")));

module.exports = router;
