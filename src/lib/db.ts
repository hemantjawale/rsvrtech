import { MongoClient } from "mongodb";
import { setServers } from "node:dns/promises";

// Reuse the connection pool across Next.js hot reloads and warm Vercel invocations.
const globalDb = globalThis as unknown as { mongo?: Promise<MongoClient>; indexes?: Promise<void> };
export async function getDb() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Configure MONGODB_URI before enabling live authentication.");
  // Optional process-only DNS override for networks that refuse Atlas SRV lookups.
  // It does not change Windows network settings; leave unset when normal DNS works.
  if (!globalDb.mongo && process.env.MONGODB_DNS_SERVERS) {
    setServers(process.env.MONGODB_DNS_SERVERS.split(",").map(value => value.trim()).filter(Boolean));
  }
  globalDb.mongo ??= new MongoClient(uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000 }).connect()
    .catch(error => {
      // Do not cache a rejected connection forever after a temporary network failure.
      globalDb.mongo = undefined;
      throw error;
    });
  const db = (await globalDb.mongo).db(process.env.MONGODB_DB || "oneid");
  // The unique userId index is the final concurrency guard: two sessions cannot coexist.
  globalDb.indexes ??= Promise.all([
    db.collection("session").createIndex({ userId: 1 }, { unique: true }),
    db.collection("smsChallenge").createIndex({ phone: 1 }, { unique: true }),
    db.collection("smsChallenge").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("otpThrottle").createIndex({ key: 1 }, { unique: true }),
    db.collection("otpThrottle").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]).then(() => undefined).catch(error => { globalDb.indexes = undefined; throw error; });
  await globalDb.indexes;
  return db;
}
