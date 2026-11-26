import { IdentityApp } from "@/components/identity-app";
export default function Home() {
  return <IdentityApp demo={process.env.NEXT_PUBLIC_DEMO_MODE !== "false"} />;
}
