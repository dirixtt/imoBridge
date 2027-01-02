// Vercel runs this next to the static export. Same handler as the local app.
import { serviceStatus, textHandler } from "../packages/audio/server.js";
import { getTranslator, respond } from "../packages/sentence/server.js";

export const GET = serviceStatus(getTranslator);
export const POST = textHandler(getTranslator, respond, 30);
