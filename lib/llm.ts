import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import OpenAI from "openai";
import { SummarySchema, type ApiErrorCode, type MeetingSummary } from "./schema.ts";
import { SYSTEM_PROMPT } from "./prompt.ts";

/** An error the API route turns into a clear message for the user. */
export class SummaryError extends Error {
  constructor(
    public code: ApiErrorCode,
    message: string,
  ) {
    super(message);
  }
}

type Provider = "anthropic" | "deepseek";

function pickProvider(): Provider {
  const p = (process.env.LLM_PROVIDER ?? "").toLowerCase();
  if (p === "anthropic" || p === "deepseek") return p;
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.DEEPSEEK_API_KEY) return "deepseek";
  throw new SummaryError("NOT_CONFIGURED", "No LLM API key configured");
}

/** Claude via the official Anthropic SDK with structured output. */
async function summarizeWithClaude(transcript: string): Promise<MeetingSummary> {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new SummaryError("NOT_CONFIGURED", "ANTHROPIC_API_KEY is not set");
  }
  const client = new Anthropic({ timeout: 90_000 });
  try {
    const response = await client.beta.messages.parse({
      model: process.env.ANTHROPIC_MODEL || "claude-opus-5-6",
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: `Расшифровка встречи:\n\n${transcript}` }],
      output_config: { effort: "low", format: betaZodOutputFormat(SummarySchema) },
      // If Claude declines on safety grounds, the API retries on a fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    if (response.stop_reason !== "end_turn" || !response.parsed_output) {
      throw new SummaryError("BAD_OUTPUT", `Unusable model output: ${response.stop_reason}`);
    }
    return response.parsed_output;
  } catch (err) {
    if (err instanceof SummaryError) throw err;
    if (err instanceof Anthropic.AuthenticationError) {
      throw new SummaryError("NOT_CONFIGURED", "Anthropic key rejected");
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new SummaryError("RATE_LIMITED", "Anthropic rate limit");
    }
    if (err instanceof Anthropic.APIConnectionError || err instanceof Anthropic.APIError) {
      throw new SummaryError("MODEL_ERROR", err.message);
    }
    // parse() throws a plain error when the JSON can't be read
    throw new SummaryError("BAD_OUTPUT", String(err));
  }
}

/** DeepSeek via its OpenAI-compatible API in JSON mode, validated with Zod. */
async function summarizeWithDeepSeek(transcript: string): Promise<MeetingSummary> {
  if (!process.env.DEEPSEEK_API_KEY) {
    throw new SummaryError("NOT_CONFIGURED", "DEEPSEEK_API_KEY is not set");
  }
  const client = new OpenAI({
    apiKey: process.env.DEEPSEEK_API_KEY,
    baseURL: "https://api.deepseek.com",
    timeout: 90_000,
  });
  const format = `Ответ строго в JSON: {"summary": ["предложение", ...], "tasks": [{"title": "...", "owner": "имя или null", "due": "срок или null"}]}`;
  try {
    const completion = await client.chat.completions.create({
      model: process.env.DEEPSEEK_MODEL || "deepseek-chat",
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: `${SYSTEM_PROMPT}\n\n${format}` },
        { role: "user", content: `Расшифровка встречи:\n\n${transcript}` },
      ],
    });
    const raw = completion.choices[0]?.message?.content ?? "";
    const parsed = SummarySchema.safeParse(JSON.parse(raw));
    if (!parsed.success) throw new SummaryError("BAD_OUTPUT", parsed.error.message);
    return parsed.data;
  } catch (err) {
    if (err instanceof SummaryError) throw err;
    if (err instanceof SyntaxError) throw new SummaryError("BAD_OUTPUT", "Model returned invalid JSON");
    if (err instanceof OpenAI.AuthenticationError) {
      throw new SummaryError("NOT_CONFIGURED", "DeepSeek key rejected");
    }
    if (err instanceof OpenAI.RateLimitError) {
      throw new SummaryError("RATE_LIMITED", "DeepSeek rate limit");
    }
    throw new SummaryError("MODEL_ERROR", String(err));
  }
}

export async function summarize(transcript: string): Promise<MeetingSummary> {
  if (process.env.MOCK_LLM === "1") return mockSummary(transcript);
  const provider = pickProvider();
  return provider === "anthropic"
    ? summarizeWithClaude(transcript)
    : summarizeWithDeepSeek(transcript);
}

/** Offline mode for local UI work and tests (MOCK_LLM=1). Not used in production. */
async function mockSummary(transcript: string): Promise<MeetingSummary> {
  await new Promise((r) => setTimeout(r, 1200));
  if (transcript.includes("#error")) throw new SummaryError("MODEL_ERROR", "mock failure");
  if (transcript.includes("#notasks")) {
    return { summary: ["Обсудили общие планы, конкретных решений не приняли."], tasks: [] };
  }
  return {
    summary: ["Команда договорилась выпустить первую версию в пятницу."],
    tasks: [
      { title: "Подготовить макет", owner: "Аня", due: null },
      { title: "Проверить форму", owner: "Борис", due: null },
    ],
  };
}
