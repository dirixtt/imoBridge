// Vercel runs this next to the static export. Same handler as the local app.
import {
  getProvider,
  speechHandler,
  speechStatus,
} from "../packages/audio/server.js";

export const GET = speechStatus(getProvider);
export const POST = speechHandler(getProvider);
