// Vercel runs this next to the static export. Same handler as the local app.
import {
  getProvider,
  speechHandler,
  serviceStatus,
} from "../packages/audio/server.js";

export const GET = serviceStatus(getProvider);
export const POST = speechHandler(getProvider);
