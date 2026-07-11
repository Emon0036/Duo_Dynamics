process.env.NODE_ENV = "test";
process.env.OPENAI_API_KEY = "";
process.env.DEMO_PASSWORD = "Nirapod2026!";
process.env.SESSION_SECRET = "test-only-session-secret-at-least-32-chars";
process.env.PSEUDONYMIZATION_SECRET = "test-only-pseudonymization-secret";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const request = require("supertest");
const app = require("../app");
const storeService = require("../services/storeService");
const analytics = require("../services/analyticsService");

function csrfFrom(html) {
  const match = html.match(/name="csrf-token" content="([^"]+)"/);
  assert.ok(match, "CSRF meta token should be rendered");
  return match[1];
}

async function login(email) {
  const agent = request.agent(app);
  const page = await agent.get("/login").expect(200);
  const token = csrfFrom(page.text);
  await agent.post("/login").type("form").send({ _csrf: token, email, password: "Nirapod2026!" }).expect(302);
  return agent;
}

test("health is public while operational routes require authentication", async () => {
  await request(app).get("/api/health").expect(200).expect((res) => { assert.equal(res.body.mode, "simulation"); assert.equal(res.body.ai.configured, false); });
  await request(app).get("/").expect(302).expect("location", "/login");
  await request(app).get("/api/alerts").expect(401);
});

test("login rejects bad credentials and establishes a protected session", async () => {
  const agent = request.agent(app); const page = await agent.get("/login"); const token = csrfFrom(page.text);
  await agent.post("/login").type("form").send({ _csrf: token, email: "agent@nirapod.demo", password: "wrong" }).expect(401);
  const authenticated = await login("agent@nirapod.demo");
  await authenticated.get("/").expect(200).expect(/See pressure before service breaks/);
});

test("CSRF blocks mutations and role rules block agent case changes", async () => {
  const agent = await login("agent@nirapod.demo");
  await agent.post("/cases/CASE-2407/status").type("form").send({ status: "escalated" }).expect(403);
  const cases = await agent.get("/cases").expect(200); const token = csrfFrom(cases.text);
  await agent.post("/cases/CASE-2407/status").type("form").send({ _csrf: token, status: "escalated" }).expect(403);
});

test("provider operations receive a provider-scoped API view", async () => {
  const agent = await login("ops@nirapod.demo");
  await agent.get("/api/dashboard").expect(200).expect((res) => {
    assert.deepEqual(res.body.providers.map((provider) => provider.id), ["nagad"]);
    assert.ok(res.body.alerts.every((alert) => alert.provider === "nagad"));
    assert.equal(res.body.summary.totalEmoney, res.body.providers[0].balance);
  });
});

test("all primary views and self-hosted assets render under the CSP", async () => {
  const agent = await login("manager@nirapod.demo");
  for (const route of ["/alerts", "/cases", "/simulation", "/methodology", "/network", "/data"]) await agent.get(route).expect(200);
  await request(app).get("/css/style.css").expect(200);
  await agent.get("/").expect(200).expect((res) => { assert.match(res.headers["content-security-policy"], /script-src 'self'/); assert.doesNotMatch(res.text, /cdn\.tailwindcss|cdn\.jsdelivr|cdnjs/); });
});

test("operations can create and resolve a provider case with attributed history", async () => {
  const agent = await login("ops@nirapod.demo"); const alertsPage = await agent.get("/alerts"); const token = csrfFrom(alertsPage.text);
  await agent.post("/alerts/ALT-NAGAD-LIQ/cases").type("form").send({ _csrf: token }).expect(302);
  const item = storeService.getState().cases.find((entry) => entry.alertId === "ALT-NAGAD-LIQ");
  assert.ok(item); assert.equal(item.owner, "Farhana Islam"); assert.equal(item.status, "open");
  await agent.post(`/cases/${item.id}/status`).type("form").send({ _csrf: token, status: "acknowledged" }).expect(302);
  await agent.post(`/cases/${item.id}/notes`).type("form").send({ _csrf: token, note: "Demand confirmed with the simulated outlet." }).expect(302);
  await agent.post(`/cases/${item.id}/status`).type("form").send({ _csrf: token, status: "resolved" }).expect(302);
  assert.equal(item.status, "resolved"); assert.ok(item.resolvedAt); assert.ok(item.history.every((event) => event.actor));
  assert.equal(analytics.getAlertById("ALT-NAGAD-LIQ").status, "resolved");
});

test("validated CSV import pseudonymizes labels and conflicting feeds require evidence", async () => {
  const agent = await login("manager@nirapod.demo"); const dataPage = await agent.get("/data"); const token = csrfFrom(dataPage.text);
  const before = storeService.getState().transactions.length;
  await agent.post("/data/transactions").field("_csrf", token).attach("transactions", path.join(__dirname, "..", "sample-data", "transactions.csv")).expect(302);
  const imported = storeService.getState().transactions.slice(before);
  assert.equal(imported.length, 7); assert.ok(imported.every((row) => /^U-[A-F0-9]{10}$/.test(row.account))); assert.ok(imported.every((row) => !row.account.includes("SYN-")));
  await agent.post("/data/snapshot").type("form").send({ _csrf: token, sharedCash: 245000, provider: "rocket", balance: 126500, feedStatus: "conflicting", alternateBalance: "", updatedMinutesAgo: 2 }).expect(400);
});

test("AI briefing endpoint degrades safely without a configured key", async () => {
  const agent = await login("risk@nirapod.demo"); const page = await agent.get("/alerts"); const token = csrfFrom(page.text);
  await agent.post("/api/alerts/ALT-NAGAD-01/explain").set("x-csrf-token", token).send({}).expect(200).expect((res) => {
    assert.equal(res.body.data.mode, "fallback"); assert.match(res.body.data.safeNextStep, /Do not .*move funds across providers/i); assert.equal(res.body.data.nextStepSource, "deterministic");
  });
});

test("unknown authenticated API routes return a safe 404", async () => {
  const agent = await login("manager@nirapod.demo");
  await agent.get("/api/not-real").expect(404).expect((res) => assert.equal(res.body.status, 404));
});
