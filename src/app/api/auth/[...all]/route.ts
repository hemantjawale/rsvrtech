import { getAuth } from "@/lib/auth";
export const runtime = "nodejs";

// A demo page never calls real authentication, and cannot access a real session.
async function handler(request: Request) {
  if (process.env.NEXT_PUBLIC_DEMO_MODE !== "false") {
    return Response.json({ message: "Live authentication is disabled in demo mode." }, { status: 503 });
  }
  try { return await (await getAuth()).handler(request); }
  catch { return Response.json({ message: "Authentication is temporarily unavailable. Check server configuration or try again." }, { status: 503 }); }
}
export { handler as GET, handler as POST };
