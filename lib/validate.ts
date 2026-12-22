import { MAX_CHARS, type ApiErrorCode } from "./schema.ts";

/** Returns an error code if the transcript can't be sent, or null if it is fine. */
export function validateTranscript(text: unknown): ApiErrorCode | null {
  if (typeof text !== "string" || text.trim().length === 0) return "EMPTY_TEXT";
  if (text.length > MAX_CHARS) return "TOO_LONG";
  return null;
}
