const bcrypt = require("bcryptjs");

const demoPassword = process.env.DEMO_PASSWORD || "Nirapod2026!";
const passwordHash = bcrypt.hashSync(demoPassword, 10);

const users = [
  { id: "usr-agent", name: "Amina Rahman", email: "agent@nirapod.demo", role: "agent", provider: null, outletId: "SA-1024", initials: "AR" },
  { id: "usr-ops", name: "Farhana Islam", email: "ops@nirapod.demo", role: "operations", provider: "nagad", outletId: null, initials: "FI" },
  { id: "usr-risk", name: "Tanvir Ahmed", email: "risk@nirapod.demo", role: "risk", provider: null, outletId: null, initials: "TA" },
  { id: "usr-manager", name: "Nusrat Chowdhury", email: "manager@nirapod.demo", role: "management", provider: null, outletId: null, initials: "NC" },
];

async function authenticate(email, password) {
  const user = users.find((item) => item.email.toLowerCase() === String(email || "").trim().toLowerCase());
  if (!user || !(await bcrypt.compare(String(password || ""), passwordHash))) return null;
  return { ...user };
}

function getById(id) {
  const user = users.find((item) => item.id === id);
  return user ? { ...user } : null;
}

function canAccessProvider(user, provider) {
  if (!user) return false;
  return !user.provider || user.provider === provider;
}

function canMutateCases(user) {
  return Boolean(user && ["operations", "risk", "management"].includes(user.role));
}

function canIngest(user) {
  return Boolean(user && ["agent", "operations", "management"].includes(user.role));
}

module.exports = { users, authenticate, getById, canAccessProvider, canMutateCases, canIngest };
