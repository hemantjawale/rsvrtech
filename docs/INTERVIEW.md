# Explain oneID in your interview

## A 60-second introduction

“I built oneID, a responsive passwordless signup and login experience. A user signs up using email or phone, surname, and date of birth, then verifies a six-digit OTP. The account screen allows passkey enrollment for biometric or device-PIN login. Next.js provides the application and server routes, React handles interactive state, TypeScript checks data contracts, Better Auth manages authentication, and MongoDB stores users and sessions. Email uses Brevo and phone verification uses Message Central. A unique session index and a session-creation hook enforce one active browser session per user.”

## Which function does which task?

| Function | Explain it like this |
| --- | --- |
| `IdentityApp` | Owns the UI state: details, verification, or account. Also tracks the method, input values, loading, errors, and cooldown. |
| `checkDetails` | Checks contact format and required signup fields before requesting a code. The server validates again because client checks can be bypassed. |
| `sendCode` | Calls the email or phone client plugin, starts the resend timer, and moves to the code screen only after success. |
| `verifyCode` | Checks six digits, asks the server to verify them, then loads the account from the real session. |
| `usePasskey` | Starts browser WebAuthn enrollment or login. Handles errors or cancellation. |
| `signOut` | Revokes the live session and resets local UI state. It does not claim success if sign-out fails. |
| `Feedback` | Displays errors and notices in an accessible live region. |
| `IdentityIllustration` | Renders the hero illustration with HTML/CSS; no heavy raster image or animation library. |
| `getAuth` | Lazily constructs Better Auth so building the demo does not require database credentials. |
| `getDb` | Reuses a database connection pool and waits until indexes are ready. |
| `claimSend` | Uses a unique database record to enforce a shared 60-second resend cooldown. |
| `sendEmailCode` | Sends Better Auth's generated code through Brevo, with the API key kept on the server. |
| `sendPhoneCode` | Obtains a Message Central token, requests a six-digit SMS, and stores its verification context. |
| `verifyPhoneCode` | Atomically counts attempts, calls Message Central, and consumes the challenge once. |
| `validDob` | Rejects impossible dates like February 31, future dates, malformed values, and years before 1900. |

## Why Next.js if this is a frontend assignment?

The frontend is the main deliverable, but secure OTP delivery and session checks cannot live entirely in the browser. Next.js gives the app server routes in the same repository. Credentials stay in server environment variables, and the frontend uses a typed client.

## Why TypeScript and Zod together?

TypeScript checks code while developing/building, but disappears at runtime. Zod checks actual input data. For example, a request can contain a future date even though TypeScript says the field is a string. Both are useful for different reasons.

## How does OTP differ between email and phone?

Better Auth creates the email code and stores a hash; Brevo only delivers it. Message Central generates and verifies the phone code, so the phone plugin uses a custom `verifyOTP` callback. This avoids comparing codes from two independent generators.

## Does Face ID send a face image to the app?

No. WebAuthn uses public-key cryptography. The browser asks the device to approve signing a challenge, potentially using Face ID or fingerprint. The app stores a public credential and verifies signatures. The private key and biometric data do not go to the app. Device PIN may be offered instead; websites do not control the exact biometric method.

## How do you enforce one device?

After identity verification, a session hook deletes the prior session. A unique MongoDB index on session `userId` prevents two concurrent inserts. Cookie caching is off, so a revoked cookie cannot remain valid from a cache. The UI checks on focus and every 30 seconds, but the database enforces the policy independently of the UI.

One device means one browser session. Two tabs share a cookie; incognito is another session. There is no invasive hardware fingerprinting. Under racing logins, one request can fail and require a retry; the database still cannot store two valid sessions.

## What makes the frontend responsive and accessible?

CSS Grid creates the desktop layout. At smaller widths, the hero simplifies and the form becomes the main focus; narrow phones get stacked fields. Inputs have labels, autocomplete hints, suitable keyboard modes, and visible focus states. Native dialogs trap focus. Error updates use live regions, and `prefers-reduced-motion` disables animation.

## What is special about the OTP input?

Six visual boxes are backed by one real text input. This gives a segmented appearance while preserving paste, keyboard editing, screen-reader labeling, and one-time-code autofill without six separate focus targets.

## Why not save authentication in localStorage?

It is accessible to page JavaScript and is not an authoritative server session. Better Auth issues its session cookie and looks up the session server-side. Demo mode intentionally uses only page memory and cannot unlock a protected API.

## What did you test, and what still needs real services?

Explain the validation and integration tests in `tests/`. They use actual MongoDB storage and mocked messaging providers, verifying profile persistence, code consumption, and device revocation. Mocks do not prove real email/SMS delivery. Hardware passkey prompts and visual rendering still need manual checks on the target browsers/devices.

## What would you improve with more time?

- Add verified email/phone account linking and profile editing with re-verification for sensitive changes.
- Use a transaction-based session handover if a deterministic winner is needed for racing logins.
- Add passkey naming/deletion controls with recent-authentication checks.
- Add production abuse protection, observability, provider-cost limits, and an account deletion workflow.
- Run a full browser/device test matrix and capture performance/accessibility measurements.

Be honest about what you understand and have tested. Walk through the commented functions and run the tests yourself before the interview.
