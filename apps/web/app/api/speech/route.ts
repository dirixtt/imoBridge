import { getProvider, speechHandler, speechStatus } from "@bridge/audio/server";
export const GET = speechStatus(getProvider);
export const POST = speechHandler(getProvider);
