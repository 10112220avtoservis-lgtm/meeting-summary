import { NextResponse } from "next/server";
import { summarize, SummaryError } from "@/lib/llm.ts";
import { validateTranscript } from "@/lib/validate.ts";
import type { ApiErrorCode } from "@/lib/schema.ts";

export const runtime = "nodejs";
export const maxDuration = 60;

const STATUS: Record<ApiErrorCode, number> = {
  EMPTY_TEXT: 400,
  TOO_LONG: 413,
  NOT_CONFIGURED: 500,
  RATE_LIMITED: 429,
  MODEL_ERROR: 502,
  BAD_OUTPUT: 502,
};

function fail(code: ApiErrorCode) {
  return NextResponse.json({ error: code }, { status: STATUS[code] });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("EMPTY_TEXT");
  }
  const text = (body as { text?: unknown })?.text;
  const invalid = validateTranscript(text);
  if (invalid) return fail(invalid);

  try {
    const result = await summarize(text as string);
    return NextResponse.json(result);
  } catch (err) {
    const code = err instanceof SummaryError ? err.code : "MODEL_ERROR";
    console.error("[summarize]", code, err instanceof Error ? err.message : err);
    return fail(code);
  }
}
