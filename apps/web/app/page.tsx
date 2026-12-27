import { getProvider } from "@bridge/audio/server";
import { Translator } from "@/components/translator";
export const dynamic = "force-dynamic";
export default function Home() {
  return <Translator speech={!!getProvider()} />;
}
