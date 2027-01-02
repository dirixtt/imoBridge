import {
  getProvider,
  speechHandler,
  serviceStatus,
} from "@bridge/audio/server";
export const GET = serviceStatus(getProvider);
export const POST = speechHandler(getProvider);
