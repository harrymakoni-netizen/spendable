import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import "./globals.css";

const geologica = localFont({ src: "../fonts/geologica-latin-wght-normal.woff2", variable: "--font-geologica", weight: "100 900", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Spendable: one payday, everyone chooses", template: "%s | Spendable" },
  description: "Pay your team from USDC on Base. Each person privately chooses Base or Solana, sees what they’ll receive, and can put some on a virtual card.",
};
export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={geologica.variable}>
      <body>{children}</body>
    </html>
  );
}
