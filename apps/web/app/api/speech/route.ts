import { getProvider, speechHandler } from "@bridge/audio/server";
export const POST = speechHandler(getProvider);
