import "@fontsource-variable/manrope";
import "./globals.css";
import type { ReactNode } from "react";
export const metadata = {
  title: "imoBridge · Jonli tarjimon",
  description: "O‘zbek imo-ishora tili uchun brauzer prototipi",
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="uz">
      <body>{children}</body>
    </html>
  );
}
