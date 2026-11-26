import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server";

let mongo: MongoMemoryServer;
let auth: Awaited<ReturnType<typeof import("../src/lib/auth").getAuth>>;
let db: Awaited<ReturnType<typeof import("../src/lib/db").getDb>>;
const originalFetch = globalThis.fetch;
const delivered = new Map<string, string>();
let smsId = 0;

before(async () => {
  // A disposable, real MongoDB instance verifies adapter behavior and unique indexes.
  // Only outbound paid OTP services are mocked. No messages are sent by this suite.
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    MONGODB_URI: mongo.getUri(), MONGODB_DB: "oneid_test", BETTER_AUTH_URL: "http://localhost:3000",
    BETTER_AUTH_SECRET: "test-only-secret-with-at-least-32-characters", BREVO_API_KEY: "test",
    BREVO_SENDER_EMAIL: "test@example.com", MESSAGE_CENTRAL_CUSTOMER_ID: "test",
    MESSAGE_CENTRAL_PASSWORD: "test", MESSAGE_CENTRAL_EMAIL: "test@example.com",
  });
  globalThis.fetch = async (input, options) => {
    const url = String(input);
    if (url.startsWith("https://api.brevo.com/")) {
      const body = JSON.parse(String(options?.body));
      delivered.set(body.to[0].email, body.textContent.match(/\b\d{6}\b/)[0]);
      return Response.json({ messageId: "mock-delivery" });
    }
    if (url.includes("cpaas.messagecentral.com/auth/")) return Response.json({ token: "test-provider-token" });
    if (url.includes("cpaas.messagecentral.com/verification/v3/send")) {
      assert.equal(new URL(url).searchParams.get("otpLength"), "6");
      return Response.json({ responseCode: 200, data: { verificationId: String(++smsId), timeout: 60 } });
    }
    if (url.includes("cpaas.messagecentral.com/verification/v3/validateOtp")) {
      return Response.json({ responseCode: 200, data: { verificationStatus: new URL(url).searchParams.get("code") === "654321" ? "VERIFICATION_COMPLETED" : "VERIFICATION_FAILED" } });
    }
    return originalFetch(input, options);
  };
  const { getAuth } = await import("../src/lib/auth");
  const { getDb } = await import("../src/lib/db");
  auth = await getAuth(); db = await getDb();
});

after(async () => {
  globalThis.fetch = originalFetch;
  const globalDb = globalThis as unknown as { mongo?: Promise<{ close(): Promise<void> }> };
  await (await globalDb.mongo)?.close();
  await mongo?.stop();
});

async function request(path: string, body?: Record<string, unknown>, cookie?: string) {
  return auth.handler(new Request(`http://localhost:3000/api/auth${path}`, {
    method: body ? "POST" : "GET", headers: { "content-type": "application/json", "x-forwarded-for": "127.0.0.1", origin: "http://localhost:3000", ...(cookie ? { cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }));
}
function cookieOf(response: Response) {
  return response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
}
async function emailLogin(email: string) {
  await db.collection("otpThrottle").deleteMany({});
  // Each helper invocation represents a fresh login window, without waiting on real timers.
  await db.collection("rateLimit").deleteMany({});
  const sent = await request("/email-otp/send-verification-otp", { email, type: "sign-in" });
  assert.equal(sent.status, 200);
  return request("/sign-in/email-otp", { email, otp: delivered.get(email), surname: "Sharma", dob: "2000-02-29", name: "Sharma" });
}

test("email signup stores verified profile and rejects code replay", async () => {
  const response = await emailLogin("alice@example.com");
  assert.equal(response.status, 200, await response.clone().text());
  const user = await db.collection("user").findOne({ email: "alice@example.com" });
  assert.equal(user?.surname, "Sharma"); assert.equal(user?.dob, "2000-02-29"); assert.equal(user?.emailVerified, true);
  const session = await request("/get-session", undefined, cookieOf(response));
  assert.ok((await session.json())?.user);
  const replay = await request("/sign-in/email-otp", { email: "alice@example.com", otp: delivered.get("alice@example.com") });
  assert.notEqual(replay.status, 200);
});

test("new device invalidates the old cookie and leaves exactly one session", async () => {
  const first = await emailLogin("device@example.com");
  const second = await emailLogin("device@example.com");
  assert.equal(second.status, 200, await second.clone().text());
  assert.equal(await (await request("/get-session", undefined, cookieOf(first))).json(), null);
  assert.ok((await (await request("/get-session", undefined, cookieOf(second))).json())?.session);
  const user = await db.collection("user").findOne({ email: "device@example.com" });
  assert.equal(await db.collection("session").countDocuments({ userId: user?._id }), 1);
  await assert.rejects(db.collection("session").insertOne({ userId: user?._id, token: "forbidden-second-session" }), /duplicate key/i);
  await request("/sign-out", {}, cookieOf(second));
  assert.equal(await (await request("/get-session", undefined, cookieOf(second))).json(), null);
});

test("signup cannot bypass required profile validation", async () => {
  const email = "missing-profile@example.com";
  await request("/email-otp/send-verification-otp", { email, type: "sign-in" });
  const response = await request("/sign-in/email-otp", { email, otp: delivered.get(email) });
  assert.notEqual(response.status, 200);
  assert.equal(await db.collection("user").findOne({ email }), null);
});

test("SMS verifies with provider, rejects bad codes, and consumes challenge", async () => {
  const phoneNumber = "+919876543210";
  assert.equal((await request("/phone-number/send-otp", { phoneNumber })).status, 200);
  const bad = await request("/phone-number/verify", { phoneNumber, code: "111111", surname: "Singh", dob: "2001-01-01" });
  assert.notEqual(bad.status, 200);
  const good = await request("/phone-number/verify", { phoneNumber, code: "654321", surname: "Singh", dob: "2001-01-01" });
  assert.equal(good.status, 200, await good.clone().text());
  assert.equal(await db.collection("smsChallenge").findOne({ phone: phoneNumber }), null);
  const replay = await request("/phone-number/verify", { phoneNumber, code: "654321" });
  assert.notEqual(replay.status, 200);
  const user = await db.collection("user").findOne({ phoneNumber });
  assert.equal(user?.surname, "Singh"); assert.equal(user?.phoneNumberVerified, true);
});

test("shared cooldown blocks repeated OTP delivery", async () => {
  const { claimSend } = await import("../src/lib/providers");
  await claimSend("unique@example.com");
  await assert.rejects(claimSend("unique@example.com"), /60 seconds/);
});

test("passkey enrollment requires an authenticated session", async () => {
  const response = await request("/passkey/generate-register-options");
  assert.notEqual(response.status, 200);
});
