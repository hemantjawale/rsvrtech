import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "oneID — A little less friction. A lot more you.",
  description: "Your secure, passwordless identity. Sign up with email or phone, and make yourself at home.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#f6f8fc" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
