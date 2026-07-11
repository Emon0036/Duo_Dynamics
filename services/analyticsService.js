const defaultState = require("../data/demoData");

const round = (number) => Math.round(number);
const getState = (candidate) => candidate || defaultState;
const providerName = (snapshot, id) => snapshot.providers.find((provider) => provider.id === id)?.name || id;

function projectLiquidity(provider, demand, replenishment = []) {
  const series = Array.isArray(demand) && demand.length ? demand : [0, 0, 0, 0, 0, 0];
  let balance = Number(provider.balance) || 0;
  let shortageHour = null;
  const rawProjection = series.map((outflow, index) => {
    balance += Number(replenishment[index]) || 0;
    balance -= Number(outflow) || 0;
    if (balance <= 0 && shortageHour === null) shortageHour = index + 1;
    return round(balance);
  });
  const projection = rawProjection.map((value) => Math.max(0, value));
  const freshness = Math.max(0.42, 1 - (Number(provider.updatedMinutesAgo) || 0) / 30);
  const maximum = Math.max(...series, 1);
  const volatility = Math.min(0.2, (maximum - Math.min(...series)) / maximum / 4);
  let confidence = Math.max(0.42, Math.min(0.96, freshness - volatility + 0.12));
  if (provider.feedStatus === "conflicting") confidence = Math.min(confidence, 0.5);
  if (provider.feedStatus === "late") confidence = Math.min(confidence, 0.46);
  return { projection, rawProjection, shortageHour, confidence: Number(confidence.toFixed(2)), totalDemand: series.reduce((sum, value) => sum + Number(value || 0), 0), totalReplenishment: replenishment.reduce((sum, value) => sum + Number(value || 0), 0) };
}

function projectSharedCash(snapshot = defaultState, multiplier = 1) {
  const combinedDemand = Array.from({ length: 6 }, (_, index) => snapshot.providers.reduce((sum, provider) => sum + (snapshot.cashOutDemand[provider.id]?.[index] || 0) * multiplier, 0));
  const combinedReplenishment = Array.from({ length: 6 }, (_, index) => snapshot.providers.reduce((sum, provider) => sum + (snapshot.cashInDemand[provider.id]?.[index] || 0) * multiplier, 0));
  const forecast = projectLiquidity({ balance: snapshot.outlet.sharedCash, updatedMinutesAgo: 2, feedStatus: "healthy" }, combinedDemand, combinedReplenishment);
  const averageNetOutflow = combinedDemand.reduce((sum, value, index) => sum + Math.max(0, value - combinedReplenishment[index]), 0) / combinedDemand.length;
  return { ...forecast, coverageHours: Number((snapshot.outlet.sharedCash / Math.max(averageNetOutflow, 1)).toFixed(1)), combinedDemand, combinedReplenishment };
}

function detectRepeatedAmounts(snapshot = defaultState, windowMinutes = 20) {
  const grouped = new Map();
  snapshot.transactions.filter((transaction) => transaction.type === "cash-out").forEach((transaction) => {
    const key = `${transaction.provider}:${Math.round(Number(transaction.amount) / 100) * 100}`;
    grouped.set(key, [...(grouped.get(key) || []), transaction]);
  });
  const signals = [];
  for (const group of grouped.values()) {
    const sorted = group.slice().sort((a, b) => Number(a.minute) - Number(b.minute));
    let best = [];
    for (let start = 0; start < sorted.length; start += 1) {
      const window = sorted.filter((transaction) => Number(transaction.minute) >= Number(sorted[start].minute) && Number(transaction.minute) - Number(sorted[start].minute) <= windowMinutes);
      if (window.length > best.length) best = window;
    }
    if (best.length < 4) continue;
    signals.push({
      provider: best[0].provider,
      count: best.length,
      average: round(best.reduce((sum, transaction) => sum + Number(transaction.amount), 0) / best.length),
      accounts: new Set(best.map((transaction) => transaction.account)).size,
      windowMinutes: Math.max(...best.map((transaction) => Number(transaction.minute))) - Math.min(...best.map((transaction) => Number(transaction.minute))),
    });
  }
  return signals;
}

function getAlerts(candidateState) {
  const snapshot = getState(candidateState);
  const alerts = [];
  const cashForecast = projectSharedCash(snapshot);
  if (cashForecast.shortageHour || cashForecast.coverageHours < 5) alerts.push({
    id: "ALT-SHARED-CASH", provider: "shared", type: "liquidity", severity: cashForecast.shortageHour ? "high" : "medium",
    title: "Shared physical cash reserve may face pressure",
    explanation: `Combined simulated cash-out demand may exhaust the shared physical cash reserve in about ${cashForecast.shortageHour || cashForecast.coverageHours} hours. Provider e-money remains separate.`,
    banglaExplanation: `সিমুলেটেড নিট চাহিদায় শেয়ার্ড নগদ প্রায় ${cashForecast.shortageHour || cashForecast.coverageHours} ঘণ্টায় শেষ হতে পারে। এটি একটি আনুমানিক সতর্কতা; প্রোভাইডারের ই-মানি আলাদা থাকবে।`,
    banglaNextStep: "আউটলেটের চাহিদা যাচাই করে অনুমোদিত ক্যাশ সহায়তার জন্য দায়িত্বপ্রাপ্ত টিমের সাথে যোগাযোগ করুন; প্রোভাইডারের ব্যালেন্স স্থানান্তর করবেন না।",
    evidence: [`Shared cash: ৳${snapshot.outlet.sharedCash.toLocaleString()}`, `Projected cash-out demand: ৳${cashForecast.totalDemand.toLocaleString()}`, `Projected cash-in replenishment: ৳${cashForecast.totalReplenishment.toLocaleString()}`, `Net cash outflow: ৳${(cashForecast.totalDemand-cashForecast.totalReplenishment).toLocaleString()}`, `Coverage estimate: ${cashForecast.coverageHours} hours`],
    confidence: cashForecast.confidence,
    recommendation: "Verify demand and coordinate authorized cash support. Do not convert or move balances between providers.",
    status: snapshot.cases.find((item) => item.alertId === "ALT-SHARED-CASH")?.status || "open",
  });
  snapshot.providers.forEach((provider) => {
    const forecast = projectLiquidity(provider, snapshot.cashInDemand[provider.id], snapshot.cashOutDemand[provider.id]);
    if (forecast.shortageHour || forecast.projection.at(-1) <= provider.balance * 0.18) alerts.push({
      id: `ALT-${provider.id.toUpperCase()}-LIQ`, provider: provider.id, type: "liquidity", severity: forecast.shortageHour ? "high" : "medium",
      title: `${provider.name} balance may face service pressure`,
      explanation: forecast.shortageHour ? `At the current simulated demand rate, the separate ${provider.name} balance may be exhausted in about ${forecast.shortageHour} hours.` : `${provider.name} is projected to retain less than 18% of its current balance.`,
      banglaExplanation: `সিমুলেটেড হিসাবে আলাদা ${provider.name} ই-মানি ব্যালেন্স প্রায় ${forecast.shortageHour || 6} ঘণ্টার মধ্যে চাপে পড়তে পারে। হিউরিস্টিক আস্থা ${Math.round(forecast.confidence * 100)}%; এটি নিশ্চিত ফল নয়।`,
      banglaNextStep: `${provider.name} অপারেশনস টিমের সাথে প্রত্যাশিত ক্যাশ-ইন চাহিদা যাচাই করুন; অন্য প্রোভাইডার থেকে ব্যালেন্স স্থানান্তর করবেন না।`,
      evidence: [`Current balance: ৳${provider.balance.toLocaleString()}`, `Projected cash-in e-money demand: ৳${forecast.totalDemand.toLocaleString()}`, `Projected cash-out replenishment: ৳${forecast.totalReplenishment.toLocaleString()}`, `Feed status: ${provider.feedStatus}`],
      confidence: forecast.confidence,
      recommendation: `Contact ${provider.name} operations and verify expected demand. Do not move funds across providers.`,
      status: snapshot.cases.find((item) => item.alertId === `ALT-${provider.id.toUpperCase()}-LIQ`)?.status || "open",
    });
    if (provider.feedStatus === "conflicting") alerts.push({
      id: `ALT-${provider.id.toUpperCase()}-DATA`, provider: provider.id, type: "data-quality", severity: "medium",
      title: `${provider.name} balance feeds conflict`,
      explanation: `Two simulated ${provider.name} sources disagree by ৳${Math.abs(provider.balance - provider.alternateBalance).toLocaleString()}. Automated recommendations are intentionally limited until a human verifies the source.`,
      banglaExplanation: `দুইটি সিমুলেটেড ${provider.name} উৎসে ৳${Math.abs(provider.balance - provider.alternateBalance).toLocaleString()} পার্থক্য আছে। হিউরিস্টিক আস্থা ৫০%; সঠিক উৎস মানব যাচাই না করা পর্যন্ত ফল সীমিত।`,
      banglaNextStep: `${provider.name}-এর অনুমোদিত উৎস ও সময় যাচাই করুন; যাচাইয়ের আগে আর্থিক সিদ্ধান্ত নেবেন না।`,
      evidence: [`Primary feed: ৳${provider.balance.toLocaleString()}`, `Secondary feed: ৳${provider.alternateBalance.toLocaleString()}`, "Confidence capped at 50%"],
      confidence: 0.5,
      recommendation: `Verify the approved ${provider.name} source and timestamp before acting on this balance.`,
      status: snapshot.cases.find((item) => item.alertId === `ALT-${provider.id.toUpperCase()}-DATA`)?.status || "open",
    });
  });
  detectRepeatedAmounts(snapshot).forEach((signal, index) => {
    const id = `ALT-${signal.provider.toUpperCase()}-${String(index + 1).padStart(2, "0")}`;
    alerts.push({
      id, provider: signal.provider, type: "behavior", severity: "high",
      title: "Repeated near-identical cash-out pattern requires review",
      explanation: `${signal.count} near-identical transactions averaging ৳${signal.average.toLocaleString()} appeared within ${signal.windowMinutes} minutes across ${signal.accounts} simulated accounts. This may be peak demand, a data issue, or activity needing review; it is not a fraud determination.`,
      banglaExplanation: `${signal.windowMinutes} মিনিটে ${signal.accounts}টি সিমুলেটেড অ্যাকাউন্টে গড়ে ৳${signal.average.toLocaleString()}-এর ${signal.count}টি কাছাকাছি ক্যাশ-আউট দেখা গেছে। হিউরিস্টিক আস্থা ৮৬%; এটি জালিয়াতির সিদ্ধান্ত নয়।`,
      banglaNextStep: `${providerName(snapshot, signal.provider)} রিস্ক ও অপারেশনস টিমকে রেকর্ড করা প্যাটার্ন মানব যাচাই করতে বলুন; কোনো স্বয়ংক্রিয় ব্লক বা অর্থ স্থানান্তর করবেন না।`,
      evidence: [`${signal.count} repeated amounts`, `${signal.accounts} anonymized accounts`, `${signal.windowMinutes}-minute window`],
      confidence: 0.86,
      recommendation: `Ask ${providerName(snapshot, signal.provider)} risk review to validate the pattern while operations checks service continuity. Do not block accounts or move funds across providers.`,
      status: snapshot.cases.find((item) => item.alertId === id)?.status || "open",
    });
  });
  alerts.forEach((alert) => {
    alert.relatedAlertIds = alerts.filter((candidate) => candidate.id !== alert.id && candidate.provider === alert.provider).map((candidate) => candidate.id);
    if (alert.type === "behavior" && alert.relatedAlertIds.some((id) => id.endsWith("-LIQ"))) alert.evidence.push("Provider liquidity pressure is present at the same time; causes remain unconfirmed");
  });
  return alerts.sort((a, b) => (a.status === "resolved") - (b.status === "resolved") || b.confidence - a.confidence);
}

function getDashboard(candidateState) {
  const snapshot = getState(candidateState);
  const providers = snapshot.providers.map((provider) => ({ ...provider, forecast: projectLiquidity(provider, snapshot.cashInDemand[provider.id], snapshot.cashOutDemand[provider.id]) }));
  const alerts = getAlerts(snapshot);
  const cashForecast = projectSharedCash(snapshot);
  return {
    outlet: snapshot.outlet, providers, alerts, cases: snapshot.cases, cashForecast,
    summary: { totalEmoney: providers.reduce((sum, provider) => sum + provider.balance, 0), sharedCash: snapshot.outlet.sharedCash, openAlerts: alerts.filter((alert) => alert.status !== "resolved").length, coverageHours: cashForecast.coverageHours },
    labels: ["Now", "+1h", "+2h", "+3h", "+4h", "+5h", "+6h"], generatedAt: new Date().toISOString(),
  };
}

function getNetworkDashboard(candidateState, filters = {}) {
  const snapshot = getState(candidateState);
  const area = String(filters.area || "all");
  const outlets = snapshot.networkOutlets.filter((outlet) => area === "all" || outlet.area === area);
  return { outlets, areas: [...new Set(snapshot.networkOutlets.map((outlet) => outlet.area))], counts: { total: outlets.length, high: outlets.filter((outlet) => outlet.pressure === "high").length, watch: outlets.filter((outlet) => outlet.pressure === "watch").length }, area };
}

function simulate(input = {}, candidateState) {
  const snapshot = getState(candidateState);
  const multiplier = Math.min(3, Math.max(0.5, Number(input.demandMultiplier) || 1));
  const affected = snapshot.providers.some((provider) => provider.id === input.missingProvider) ? input.missingProvider : null;
  const cash = projectSharedCash(snapshot, multiplier);
  const sharedResult = { id: "shared", name: "Shared physical cash", balance: snapshot.outlet.sharedCash, projection: cash.projection, rawProjection: cash.rawProjection, shortageHour: cash.shortageHour, confidence: cash.confidence, totalDemand: cash.totalDemand };
  const providers = snapshot.providers.map((provider) => {
    const demand = snapshot.cashInDemand[provider.id].map((value) => round(value * multiplier));
    const replenishment = snapshot.cashOutDemand[provider.id].map((value) => round(value * multiplier));
    const forecast = projectLiquidity(provider, demand, replenishment);
    if (provider.id === affected) {
      forecast.confidence = 0.42;
      forecast.fallback = "Provider feed unavailable; the last known balance is shown with low confidence and no automatic action.";
    }
    return { id: provider.id, name: provider.name, balance: provider.balance, ...forecast };
  });
  return [sharedResult, ...providers];
}

function getAlertById(id, candidateState) {
  return getAlerts(candidateState).find((alert) => alert.id === id) || null;
}

module.exports = { getDashboard, getNetworkDashboard, getAlerts, getAlertById, projectLiquidity, projectSharedCash, simulate, detectRepeatedAmounts };
