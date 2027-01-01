import "@fontsource-variable/manrope";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
export const metadata: Metadata = {
  title: "imoBridge · Jonli tarjimon",
  description: "O‘zbek imo-ishora tili uchun brauzer prototipi",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon-180.png" },
  appleWebApp: {
    capable: true,
    title: "imoBridge",
    statusBarStyle: "default",
  },
};
export const viewport: Viewport = {
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#dfeaf3" },
    { media: "(prefers-color-scheme: dark)", color: "#0a1524" },
  ],
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="uz">
      <body>{children}</body>
    </html>
  );
}
