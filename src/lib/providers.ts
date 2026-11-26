import { createHash, randomUUID } from "node:crypto";
import { getDb } from "./db";
import { emailSchema, phoneSchema } from "./validation";
import { APIError } from "better-auth/api";

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing server configuration: ${name}`);
  return value;
}

// A shared MongoDB cooldown works across serverless instances, unlike an in-memory timer.
export async function claimSend(identifier: string) {
  const db = await getDb();
  const key = createHash("sha256").update(identifier.toLowerCase()).digest("hex");
  const now = new Date();
  await db.collection("otpThrottle").deleteOne({ key, expiresAt: { $lte: now } });
  try { await db.collection("otpThrottle").insertOne({ key, expiresAt: new Date(Date.now() + 60_000) }); }
  catch { throw new Error("Please wait 60 seconds before requesting another code."); }
}

export async function sendEmailCode(email: string, otp: string) {
  const validation = emailSchema.safeParse(email);
  if (!validation.success) throw new APIError("BAD_REQUEST", { message: validation.error.issues[0].message });
  // Internal phone-only identities are not deliverable email addresses.
  if (email.endsWith("@phone.oneid.invalid")) throw new Error("Use phone sign-in for this account.");
  await claimSend(`email:${email}`);
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST", signal: AbortSignal.timeout(10_000),
    headers: { "api-key": required("BREVO_API_KEY"), "Content-Type": "application/json" },
    body: JSON.stringify({ sender: { name: process.env.BREVO_SENDER_NAME || "oneID", email: required("BREVO_SENDER_EMAIL") },
      to: [{ email }], subject: "Your oneID verification code",
      textContent: `Your oneID code is ${otp}. It expires in 5 minutes. Never share this code. Signing in will sign out your previous device. If you did not request this, ignore this email.` }),
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => ({}));
    // Translate provider failures without returning raw payloads, IPs, or credentials.
    const message = response.status === 401 && /unrecognis|unauthori[sz]ed ip/i.test(String(failure.message))
      ? "Brevo blocked this server's IP address. Authorize it in Brevo Security > Authorized IPs, then try again."
      : response.status === 401
        ? "Brevo rejected the API credentials. Check the server's BREVO_API_KEY."
        : "Email delivery is unavailable. Check the verified Brevo sender and account status.";
    throw new APIError("BAD_REQUEST", { message });
  }
}

const base = "https://cpaas.messagecentral.com";
async function getMessageToken() {
  const query = new URLSearchParams({ customerId: required("MESSAGE_CENTRAL_CUSTOMER_ID"),
    key: Buffer.from(required("MESSAGE_CENTRAL_PASSWORD")).toString("base64"), scope: "NEW",
    email: required("MESSAGE_CENTRAL_EMAIL") });
  // Never log provider URLs: this particular API puts credentials in query parameters.
  const response = await fetch(`${base}/auth/v1/authentication/token?${query}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  const data = await response.json();
  if (!response.ok || !data.token) throw new Error("SMS authentication is unavailable.");
  return String(data.token);
}

export async function sendPhoneCode(phone: string) {
  phoneSchema.parse(phone);
  // The UI explicitly offers these three dial codes; no ambiguous country-code guessing.
  const countryCode = ["91", "44", "1"].find(prefix => phone.startsWith(`+${prefix}`));
  if (!countryCode) throw new Error("Supported phone country codes are +91, +44 and +1.");
  await claimSend(`sms:${phone}`);
  const token = await getMessageToken();
  const query = new URLSearchParams({ countryCode, mobileNumber: phone.slice(countryCode.length + 1),
    customerId: required("MESSAGE_CENTRAL_CUSTOMER_ID"), flowType: "SMS", otpLength: "6" });
  const response = await fetch(`${base}/verification/v3/send?${query}`, {
    method: "POST", headers: { authToken: token }, signal: AbortSignal.timeout(10_000), cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok || Number(data.responseCode) !== 200 || !data.data?.verificationId) throw new Error("SMS delivery failed. Please try again later.");
  const db = await getDb();
  await db.collection("smsChallenge").updateOne({ phone }, { $set: {
    verificationId: String(data.data.verificationId), token, nonce: randomUUID(), attempts: 0,
    expiresAt: new Date(Date.now() + Math.min(Number(data.data.timeout) || 60, 300) * 1000),
  } }, { upsert: true });
}

export async function verifyPhoneCode(phone: string, code: string) {
  const db = await getDb();
  // Claim an attempt atomically, so parallel guesses cannot bypass the attempt limit.
  const challenge = await db.collection("smsChallenge").findOneAndUpdate(
    { phone, expiresAt: { $gt: new Date() }, attempts: { $lt: 5 } },
    { $inc: { attempts: 1 } }, { returnDocument: "after" });
  if (!challenge || !/^\d{6}$/.test(code)) return false;
  const query = new URLSearchParams({ verificationId: challenge.verificationId, code, flowType: "SMS" });
  const response = await fetch(`${base}/verification/v3/validateOtp?${query}`, {
    headers: { authToken: challenge.token }, cache: "no-store", signal: AbortSignal.timeout(10_000),
  });
  const data = await response.json();
  if (!response.ok || Number(data.responseCode) !== 200 || data.data?.verificationStatus !== "VERIFICATION_COMPLETED") return false;
  // Only the request that consumes this exact challenge can complete sign-in.
  const consumed = await db.collection("smsChallenge").deleteOne({ _id: challenge._id, nonce: challenge.nonce });
  return consumed.deletedCount === 1;
}
