const mongoose = require("mongoose");
const seedState = require("../data/demoData");

const STATE_KEY = "nirapod-ops-demo-v3";
let persistenceMode = "memory";
let initialized = false;
let writeQueue = Promise.resolve();

const clone = (value) => JSON.parse(JSON.stringify(value));
const isUsableState = (value) => Boolean(value && value.outlet && Array.isArray(value.providers) && value.providers.length >= 2 && value.cashInDemand && value.cashOutDemand && Array.isArray(value.transactions) && Array.isArray(value.cases));

function replaceLiveState(nextState) {
  Object.keys(seedState).forEach((key) => delete seedState[key]);
  Object.assign(seedState, clone(nextState));
}

async function initialize() {
  if (initialized) return { mode: persistenceMode };
  initialized = true;
  const uri = process.env.ATLAS_DB || process.env.MONGODB_URI;
  if (!uri || process.env.NODE_ENV === "test") return { mode: persistenceMode };
  try {
    await mongoose.connect(uri, {
      dbName: process.env.MONGODB_DB_NAME || "nirapod_ops",
      serverSelectionTimeoutMS: 6000,
      maxPoolSize: 5,
    });
    const AppState = require("../models/AppState");
    const saved = await AppState.findOne({ key: STATE_KEY }).lean();
    if (isUsableState(saved?.data)) replaceLiveState(saved.data);
    else await AppState.updateOne({ key: STATE_KEY }, { $set: { data: clone(seedState) } }, { upsert: true });
    persistenceMode = "mongodb";
  } catch (error) {
    persistenceMode = "memory-fallback";
    console.warn(`Database unavailable; using safe in-memory fallback (${error.name}).`);
  }
  return { mode: persistenceMode };
}

function getState() {
  return seedState;
}

async function persist() {
  if (persistenceMode !== "mongodb") return;
  const AppState = require("../models/AppState");
  await AppState.updateOne({ key: STATE_KEY }, { $set: { data: clone(seedState) } }, { upsert: true });
}

async function mutate(mutator) {
  let result;
  const operation = writeQueue.catch(() => undefined).then(async () => {
    const before = clone(seedState);
    try {
      result = await mutator(seedState);
      await persist();
    } catch (error) {
      replaceLiveState(before);
      throw error;
    }
  });
  writeQueue = operation.catch(() => undefined);
  await operation;
  return result;
}

function getStatus() {
  return { mode: persistenceMode, connected: mongoose.connection.readyState === 1 };
}

async function close() {
  if (mongoose.connection.readyState) await mongoose.disconnect();
  initialized = false;
  persistenceMode = "memory";
}

module.exports = { initialize, getState, mutate, getStatus, close };
