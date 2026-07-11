const crypto = require("crypto");
const { parse } = require("csv-parse/sync");
const { z } = require("zod");
const storeService = require("./storeService");
const authService = require("./authService");

const snapshotSchema = z.object({
  sharedCash: z.coerce.number().min(0).max(100_000_000),
  provider: z.enum(["bkash", "nagad", "rocket"]),
  balance: z.coerce.number().min(0).max(100_000_000),
  alternateBalance: z.union([z.literal(""), z.coerce.number().min(0).max(100_000_000)]).optional(),
  feedStatus: z.enum(["healthy", "late", "conflicting"]),
  updatedMinutesAgo: z.coerce.number().int().min(0).max(1440),
}).superRefine((value, context) => {
  if (value.feedStatus === "conflicting" && (value.alternateBalance === "" || value.alternateBalance === undefined)) context.addIssue({ code: "custom", path: ["alternateBalance"], message: "A conflicting feed requires a secondary balance." });
});

const transactionSchema = z.object({
  provider: z.enum(["bkash", "nagad", "rocket"]),
  type: z.enum(["cash-in", "cash-out"]),
  amount: z.coerce.number().positive().max(500_000),
  account: z.string().min(1).max(100),
  minute: z.coerce.number().int().min(0).max(1440),
});

const pseudonymizationKey = process.env.PSEUDONYMIZATION_SECRET || "nirapod-synthetic-demo-only-v1";
const pseudonymize = (value) => `U-${crypto.createHmac("sha256", pseudonymizationKey).update(String(value)).digest("hex").slice(0, 10).toUpperCase()}`;

async function updateSnapshot(input, user) {
  const result = snapshotSchema.safeParse(input);
  if (!result.success) { const error = new Error(result.error.issues[0].message); error.status = 400; throw error; }
  if (user.provider && user.provider !== result.data.provider) { const error = new Error("You cannot update another provider's feed."); error.status = 403; throw error; }
  return storeService.mutate((state) => {
    const provider = state.providers.find((entry) => entry.id === result.data.provider);
    const canUpdateSharedCash = ["agent", "management"].includes(user.role);
    if (!canUpdateSharedCash && result.data.sharedCash !== state.outlet.sharedCash) { const error = new Error("Only the outlet agent or management can update shared physical cash."); error.status = 403; throw error; }
    if (canUpdateSharedCash) state.outlet.sharedCash = result.data.sharedCash;
    provider.balance = result.data.balance;
    provider.feedStatus = result.data.feedStatus;
    provider.updatedMinutesAgo = result.data.updatedMinutesAgo;
    provider.alternateBalance = result.data.alternateBalance === "" || result.data.alternateBalance === undefined ? null : result.data.alternateBalance;
    provider.status = result.data.feedStatus === "healthy" ? "healthy" : "watch";
    state.outlet.lastSync = new Date().toISOString();
    const networkEntry = state.networkOutlets.find((entry) => entry.id === state.outlet.id);
    if (networkEntry) { networkEntry.sharedCash = state.outlet.sharedCash; networkEntry.totalEmoney = state.providers.reduce((sum, entry) => sum + entry.balance, 0); networkEntry.providerBalances ||= {}; networkEntry.providerBalances[provider.id] = provider.balance; }
    state.auditLog.push({ at: state.outlet.lastSync, actor: user.name, action: "feed.snapshot_updated", target: result.data.provider });
    return provider;
  });
}

async function importCsv(buffer, user) {
  let rows;
  try { rows = parse(buffer, { columns: true, skip_empty_lines: true, trim: true, bom: true }); }
  catch { const error = new Error("The CSV could not be parsed."); error.status = 400; throw error; }
  if (rows.length < 1 || rows.length > 500) { const error = new Error("CSV files must contain between 1 and 500 rows."); error.status = 400; throw error; }
  const validated = rows.map((row, index) => {
    const parsed = transactionSchema.safeParse(row);
    if (!parsed.success) { const error = new Error(`CSV row ${index + 2}: ${parsed.error.issues[0].message}`); error.status = 400; throw error; }
    if (!authService.canAccessProvider(user, parsed.data.provider)) { const error = new Error(`CSV row ${index + 2} is outside your provider boundary.`); error.status = 403; throw error; }
    return { ...parsed.data, account: pseudonymize(parsed.data.account), source: "csv-import" };
  });
  return storeService.mutate((state) => {
    const batch = Date.now();
    validated.forEach((transaction, index) => state.transactions.push({ ...transaction, id: `IMP-${batch}-${index + 1}` }));
    state.auditLog.push({ at: new Date().toISOString(), actor: user.name, action: "transactions.csv_imported", target: `${validated.length} anonymized rows` });
    return { imported: validated.length };
  });
}

module.exports = { updateSnapshot, importCsv, pseudonymize };
