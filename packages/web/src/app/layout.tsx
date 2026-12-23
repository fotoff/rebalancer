import type { Metadata, Viewport } from "next";
import { Host_Grotesk } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const sans = Host_Grotesk({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f7f9" },
    { media: "(prefers-color-scheme: dark)", color: "#0e1118" },
  ],
};

export const metadata: Metadata = {
  title: "Rebalancer: automatic token swaps from your own vault",
  description:
    "Say when to swap one token into another, or let your own agent do it inside limits you set. Your tokens stay in a vault only you can withdraw from.",
  other: {
    // Base app domain verification
    "base:app_id": "6a50dca11af1f180d46a8795",
    // Talent Protocol (Builder Score) project verification
    "talentapp:project_verification":
      "a9b9ff5550ac75668e044813d31f925e1d8de735509a069fa2304bc6406bc2fce26c658d3d8cb99a837398143307c3333c09ee3402e467055ceceb94abacb476",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={sans.variable} suppressHydrationWarning>
      <body suppressHydrationWarning>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
