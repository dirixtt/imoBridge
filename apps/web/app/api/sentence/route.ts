import { serviceStatus, textHandler } from "@bridge/audio/server";
import { getTranslator, respond } from "@bridge/sentence/server";

export const GET = serviceStatus(getTranslator);
export const POST = textHandler(getTranslator, respond, 30);
