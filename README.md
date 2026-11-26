# oneID — a more human way in

A responsive, passwordless identity app built for a frontend internship assignment. The experience moves from email/phone signup, through six-digit verification, into a personal account and device-security screen.

**Stack:** Next.js App Router, React, TypeScript, MongoDB, Better Auth, Brevo, Message Central, and Vercel-compatible Node.js routes.

## Run locally in two minutes

Use Node.js 22.12+ (an active LTS version is recommended) and npm.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

On PowerShell, replace `cp` with `Copy-Item .env.example .env.local`. Open [localhost:3000](http://localhost:3000).

The app defaults to **interactive demo mode**, so you can present it without any paid accounts or database. Enter an email or supported phone number, surname, and date of birth, then use **123456**. Demo data exists only in React memory, resets on reload, and never creates an authenticated session. Demo passkey buttons explain the live setup rather than pretending to authenticate. The API refuses authentication in demo mode.

## What is included

- Responsive two-column desktop layout and focused mobile layout, with a lightweight CSS identity illustration.
- Smooth entry/hover/floating animations and reduced-motion support.
- Email and phone signup, surname and date-of-birth validation, returning-user sign-in.
- Six-digit OTP entry with paste/autofill support, resend cooldown, loading states, accessible labels and error feedback.
- Brevo email OTP delivery; Message Central SMS OTP generation **and verification**.
- Better Auth passkeys for supported Face ID, fingerprint, device PIN, or security-key login; authenticated enrollment.
- One active browser session per account, enforced using MongoDB rather than local storage.
- Account overview, current-device status, passkey enrollment, and sign-out.
- Help, privacy-summary, and assignment-terms dialogs.
- Comments around state transitions, provider integrations, validation, and session revocation.

## Enable live authentication

Copy `.env.example` to `.env.local` and fill the following values. Do not commit `.env.local` or paste secrets into client components.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_DEMO_MODE` | Set to `false` to use real authentication. Any other/unset value enables demo. Restart/rebuild after changing it. |
| `BETTER_AUTH_URL` | Exact app origin, e.g. `http://localhost:3000` or `https://your-app.vercel.app`. |
| `BETTER_AUTH_SECRET` | Random secret of at least 32 characters. Keep stable between deployments. |
| `MONGODB_URI` | MongoDB connection string for your application database. |
| `MONGODB_DB` | Database name; defaults to `oneid`. |
| `BREVO_API_KEY` | Brevo transactional API key. |
| `BREVO_SENDER_EMAIL` | Sender address verified in Brevo. |
| `BREVO_SENDER_NAME` | Email sender display name; defaults to `oneID`. |
| `MESSAGE_CENTRAL_CUSTOMER_ID` | Your Message Central customer ID. |
| `MESSAGE_CENTRAL_PASSWORD` | Your Message Central API account password, encoded on the server when requesting a token. |
| `MESSAGE_CENTRAL_EMAIL` | Email associated with the Message Central account. |
| `PASSKEY_RP_ID` | Hostname only, without protocol, port, or path: `localhost` or `your-app.vercel.app`. |

Generate a secret locally:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

### 1. MongoDB

1. Create a MongoDB Atlas cluster and an application database user with access only to the app database.
2. Configure Atlas network access for your development/deployment environment.
3. Put the connection string in `MONGODB_URI` and set `MONGODB_DB=oneid`.
4. Start the app in live mode. The MongoDB adapter creates documents as needed; this project does not require SQL migrations.
5. The app initializes a **unique `session.userId` index**, a unique phone challenge index, and TTL indexes for SMS challenges and send cooldowns.

Use a fresh database for this assignment. If adapting an existing installation with multiple sessions per user, revoke/migrate those old sessions before creating the unique index. Index creation intentionally fails instead of silently allowing multiple devices. Connection pools are reused across warm serverless invocations.

### 2. Brevo email codes

If Atlas reports `querySrv ECONNREFUSED`, your DNS resolver may be refusing SRV lookups. Set `MONGODB_DNS_SERVERS=8.8.8.8` in `.env.local` only if needed, then restart the app. This changes DNS resolution for the Node process, not your operating system. Leave it unset on deployments where DNS already works. Failed connection attempts are retried instead of being cached permanently.

1. Create a [Brevo account](https://www.brevo.com/) and obtain a transactional API key.
2. Verify your sender email/domain and enable transactional email sending. Configure the sender authentication records recommended in your dashboard.
3. Set `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and optionally `BREVO_SENDER_NAME`.
4. Create an account using an email address you own and enter the code you receive.

`sendEmailCode()` in `src/lib/providers.ts` sends a server-side request to `POST https://api.brevo.com/v3/smtp/email`. Better Auth generates the six-digit code, stores a hash, limits attempts, expires the code after five minutes, and consumes it on successful login. The email explains expiry, code secrecy, and device replacement. No email template ID is required; the included message is plain text.

See [Brevo transactional email documentation](https://developers.brevo.com/docs/send-a-transactional-email).

If Brevo returns HTTP 401 mentioning an unrecognized IP, review the blocked address at [Brevo Authorized IPs](https://app.brevo.com/security/authorised_ips) and authorize your server's known outbound IP. This is separate from the API key and sender verification. A changed network or deployment can have a different outbound IP. Keep the IP protection enabled; authorize only addresses you recognize.

### 3. Message Central phone codes

1. Create a [Message Central account](https://www.messagecentral.com/) with VerifyNow SMS enabled and sufficient test credits/balance.
2. Obtain your customer ID and account credentials. Set the three `MESSAGE_CENTRAL_*` variables.
3. Check account availability and recipient restrictions for your target country.
4. Choose India (+91), United States (+1), or United Kingdom (+44), and enter the national number. The app stores and verifies a normalized international number. Additional countries can be added to the UI and the explicit prefix list in `sendPhoneCode()` together.

The implementation uses the provider's three endpoints:

| Step | Endpoint | Responsibility |
| --- | --- | --- |
| Token | `/auth/v1/authentication/token` | Server authenticates using the customer ID and base64-encoded password. |
| Send | `/verification/v3/send` | Request `flowType=SMS` and `otpLength=6`; save the verification ID and token in MongoDB. |
| Verify | `/verification/v3/validateOtp` | Accept only `VERIFICATION_COMPLETED`, then atomically remove the exact challenge. |

**Why custom verification?** Message Central creates its own OTP. Sending Better Auth's independently generated code to the user would not match the provider's verification state. Better Auth's `phoneNumber.verifyOTP` callback delegates validation to Message Central. The generated Better Auth SMS code is deliberately unused.

The provider's returned timeout controls SMS validity (often 60 seconds), capped at five minutes here. Wrong attempts are atomically counted (maximum five), and the server checks expiry independently of MongoDB TTL cleanup. A nonce prevents an old verification response from consuming a newer challenge. Provider tokens are short-lived server-side records and are never returned to the browser. Restrict database access and never log OTP URLs, tokens, or credentials.

See [Message Central API guide](https://www.messagecentral.com/en-in/product/verify-now/api) and [six-digit SMS example](https://www.messagecentral.com/en-in/blog/send-otp-to-a-mobile-number-online).

### 4. Face ID, fingerprint, and passkeys

1. Sign up and verify an email or phone first.
2. On the account screen choose **Set up a passkey**.
3. Complete the browser/device prompt. After signing out, use **Continue with a passkey**.

The app uses the Better Auth passkey plugin and WebAuthn, with user verification required. It never receives facial scans or fingerprints. The device decides whether to offer Face ID, fingerprint, Windows Hello, PIN, or another supported method. Biometrics cannot be guaranteed or forced from a website. Unsupported devices can always use OTP.

Passkeys require HTTPS, except for trusted local development on `localhost`. A LAN HTTP address opened on your phone is not sufficient. Set `BETTER_AUTH_URL` and `PASSKEY_RP_ID` to the correct origin/hostname. Credentials are bound to the relying-party domain, so use a stable Vercel production domain rather than changing preview domains. Synced passkeys can be available on more than one physical device; the app limits **active sessions**, not where a passkey may be stored.

See [Better Auth passkeys](https://better-auth.com/docs/plugins/passkey).

## One active device: how it works

After an OTP/passkey has been verified, Better Auth is about to create a session. The `session.create.before` hook removes existing sessions for that user, using the ObjectId reference format used by the MongoDB adapter. The new session is then inserted.

The unique `userId` index is an essential second layer: even simultaneous requests cannot insert two sessions for one account. Cookie caching is disabled, so old cookies no longer authenticate against the database. All Better Auth login methods use the same creation hook. The UI refreshes its session on window focus and every 30 seconds, and returns a revoked device to sign-in.

**Tradeoff:** a racing login or database failure can end the previous session while the new login fails; the user can retry. This approach guarantees *at most one* stored session rather than guaranteeing that the latest racing request always wins. A stricter handover policy would require transactional session replacement. Here, “device” means a browser session, not physical hardware fingerprinting. Tabs sharing the same session cookie remain signed in together; a private window is a separate session.

## Architecture and code tour

```text
src/
  app/
    page.tsx                    Server entry point; chooses demo/live mode
    layout.tsx                  Page metadata and root layout
    globals.css                 Responsive styling, illustration, reduced motion
    api/auth/[...all]/route.ts   Better Auth HTTP entry point (Node runtime)
  components/
    identity-app.tsx             Signup → verify → account state machine and UI
  lib/
    auth.ts                     Better Auth plugins, profile validation, device hook
    auth-client.ts              Typed React client (no provider secrets)
    db.ts                       MongoDB connection reuse and indexes
    providers.ts                Brevo and Message Central adapters; shared cooldown
    validation.ts               Shared Zod schemas and calendar validation
tests/
  auth.test.ts                  Integration tests against disposable MongoDB
  validation.test.ts            Date, surname, contact, and OTP edge cases
docs/
  INTERVIEW.md                  Explanation and interview practice questions
  SUBMISSION.md                 Editable assignment submission email draft
```

### Request flow

```mermaid
sequenceDiagram
  participant Browser
  participant Next as Next.js / Better Auth
  participant Provider as Brevo / Message Central
  participant DB as MongoDB
  Browser->>Next: Request OTP
  Next->>DB: Enforce shared cooldown
  Next->>Provider: Send six-digit code
  Browser->>Next: Submit code and profile
  Next->>Provider: Validate SMS (email is validated by Better Auth)
  Next->>DB: Store verified user; revoke old session
  Next->>DB: Insert new session (unique userId)
  Next-->>Browser: Session cookie and account response
```

## Deploy on Vercel

1. Push this folder to a Git repository, excluding `.env.local`, `node_modules`, and `.next`.
2. Import the repository into Vercel. Choose **Next.js**, root directory `.`, install `npm ci`, build `npm run build`, and leave the output directory at the Next.js default.
3. Add all environment variables from the table to the required Vercel environment. Keep `NEXT_PUBLIC_DEMO_MODE=true` for a public demonstration, or set it to `false` after configuring all live services.
4. Set `BETTER_AUTH_URL=https://your-app.vercel.app` and `PASSKEY_RP_ID=your-app.vercel.app`. Use the exact stable domain visitors will use.
5. Ensure Vercel can reach MongoDB Atlas. Choose an application region close to your database when available.
6. Deploy, then test actual OTP delivery, passkey registration/login, and session revocation in two separate browsers. Changing a `NEXT_PUBLIC_*` variable requires a rebuild.

No `vercel.json` is necessary for this standard Next.js project. Secrets belong in Vercel environment settings, not source code. The app has not been deployed from this workspace because no Vercel project/account credentials were supplied.

## Tests and verification

```bash
npm run typecheck
npm test
npm run build
```

`npm test` uses Node's test runner through `tsx`. Integration tests run a disposable real MongoDB using `mongodb-memory-server`, and mock only the paid messaging services. The first install/test may download a large platform-specific MongoDB binary; later runs use its cache. No real email/SMS is sent by tests. Tests cover profile persistence, OTP replay, one-device revocation, unique-session indexing, logout, signup validation, SMS verification/consumption, cooldowns, and unauthenticated passkey enrollment rejection.

Before submitting, complete this live checklist with your own provider accounts:

- Email signup, wrong code, expired code, resend, and returning login.
- Phone signup with a real number and six-digit Message Central code.
- Browser A signs in, browser B signs in, browser A loses access on refresh.
- Register a passkey, sign out, and authenticate with the device prompt.
- Mobile widths around 360–430 px; desktop around 1280–1440 px; keyboard-only navigation.
- Slow/failed network, unsupported passkey browser, and reduced-motion preference.

Automated provider mocks cannot establish real deliverability, account approval, or biometric hardware behavior. Browser visual testing was blocked in the authoring environment, so check the actual desktop/mobile rendering before submission.

## Scope and production considerations

The assignment is frontend-focused, but real authentication requires a server. This project includes that server boundary instead of exposing messaging keys in a React bundle. It does not auto-link a phone-only account to an email-only account; verified account linking would be a separate feature. Phone accounts have an internal, non-deliverable `@phone.oneid.invalid` address to satisfy Better Auth's user model.

The demo labels, placeholder legal summaries, and missing production support/retention policy are intentional and clearly disclosed. For a public launch, add suitable operator policies, monitoring, provider cost controls and abuse protection at the deployment edge. The implemented shared resend cooldown and database-backed Better Auth rate limits are the assignment baseline, not a complete anti-fraud system.

Vercel overwrites the `x-forwarded-for` request header at its edge; Better Auth uses that header for IP-based limits here. If moving to another host, configure only headers overwritten by a trusted proxy, and prevent direct untrusted access to the origin. Requests with no resolved IP share a fallback rate-limit bucket. See [Vercel request headers](https://vercel.com/docs/headers/request-headers).

## Official references

- [Better Auth email OTP](https://better-auth.com/docs/plugins/email-otp)
- [Better Auth phone number authentication](https://better-auth.com/docs/plugins/phone-number)
- [Better Auth passkeys](https://better-auth.com/docs/plugins/passkey)
- [Brevo transactional email](https://developers.brevo.com/docs/send-a-transactional-email)
- [Message Central VerifyNow](https://www.messagecentral.com/en-in/product/verify-now/api)
