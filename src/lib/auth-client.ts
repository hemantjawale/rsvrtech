import { createAuthClient } from "better-auth/react";
import { emailOTPClient, phoneNumberClient, inferAdditionalFields } from "better-auth/client/plugins";
import { passkeyClient } from "@better-auth/passkey/client";
import type { getAuth } from "./auth";

// Only types cross the server/client boundary; provider credentials stay on the server.
export const authClient = createAuthClient({ plugins: [emailOTPClient(), phoneNumberClient(), passkeyClient(),
  inferAdditionalFields<Awaited<ReturnType<typeof getAuth>>>()] });
