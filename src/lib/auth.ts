import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { emailOTP, phoneNumber } from "better-auth/plugins";
import { passkey } from "@better-auth/passkey";
import { APIError } from "better-auth/api";
import { ObjectId } from "mongodb";
import { getDb } from "./db";
import { sendEmailCode, sendPhoneCode, verifyPhoneCode } from "./providers";
import { profileSchema, phoneSchema } from "./validation";

async function createAuth() {
  const db = await getDb();
  if (!process.env.BETTER_AUTH_SECRET || process.env.BETTER_AUTH_SECRET.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must have at least 32 characters.");
  }
  return betterAuth({
    appName: "oneID", baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET, database: mongodbAdapter(db),
    // Vercel overwrites this header at its edge; other hosts must configure a trusted proxy.
    advanced: { ipAddress: { ipAddressHeaders: ["x-forwarded-for"] } },
    // Every authenticated request reads the database, making device revocation immediate.
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24, cookieCache: { enabled: false } },
    rateLimit: { enabled: true, storage: "database", window: 60, max: 30 },
    user: { additionalFields: {
      surname: { type: "string", required: false }, dob: { type: "string", required: false },
    } },
    databaseHooks: {
      user: { create: { before: async user => {
        const result = profileSchema.safeParse(user);
        if (!result.success) throw new APIError("BAD_REQUEST", { message: "Surname and a valid date of birth are required to create an account." });
        return { data: { ...user, ...result.data } };
      } } },
      session: { create: { before: async session => {
        // Delete the prior device after successful identity verification, before new session insertion.
        // The unique database index prevents overlapping successful inserts during concurrent logins.
        await db.collection("session").deleteMany({ userId: new ObjectId(session.userId) });
        return { data: session };
      } } },
    },
    plugins: [
      emailOTP({ otpLength: 6, expiresIn: 300, allowedAttempts: 5, storeOTP: "hashed",
        sendVerificationOTP: async ({ email, otp }) => sendEmailCode(email, otp) }),
      phoneNumber({ otpLength: 6, expiresIn: 300, allowedAttempts: 5,
        phoneNumberValidator: phone => phoneSchema.safeParse(phone).success,
        sendOTP: async ({ phoneNumber: phone }) => sendPhoneCode(phone),
        verifyOTP: async ({ phoneNumber: phone, code }) => verifyPhoneCode(phone, code),
        signUpOnVerification: { getTempEmail: phone => `${phone.slice(1)}@phone.oneid.invalid`, getTempName: () => "Member" },
      }),
      passkey({ rpID: process.env.PASSKEY_RP_ID || "localhost", rpName: "oneID",
        origin: process.env.BETTER_AUTH_URL || "http://localhost:3000",
        authenticatorSelection: { residentKey: "required", userVerification: "required" } }),
    ],
  });
}
// Lazy initialization allows a credential-free UI build without connecting to MongoDB.
let instance: ReturnType<typeof createAuth> | undefined;
export function getAuth() { return instance ??= createAuth().catch(error => { instance = undefined; throw error; }); }
