import type { Metadata } from "next";
import { Recorder } from "@/components/recorder";

// Reached only through a link that the project owner shares.
export const metadata: Metadata = {
  title: "imoBridge · Ishoralarni yozib olish",
  robots: { index: false },
};
export default function Page() {
  return <Recorder />;
}
