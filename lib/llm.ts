import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import OpenAI from "openai";
import { SummarySchema, type ApiErrorCode, type MeetingSummary } from "./schema.ts";
import { SYSTEM_PROMPT } from "./prompt.ts";
import { extractJson } from "./json.ts";

/** An error the API route turns into a clear message for the user. */
export class SummaryError extends Error {
  constructor(
    public code: ApiErrorCode,
    message: string,
  ) {
    super(message);
  }
}

type Provider = "anthropic" | "deepseek" | "openrouter";

function pickProvider(): Provider {
  const p = (process.env.LLM_PROVIDER ?? "").toLowerCase();
  if (p === "anthropic" || p === "deepseek" || p === "openrouter") return p;
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.DEEPSEEK_API_KEY) return "deepseek";
  if (process.env.OPENROUTER_API_KEY) return "openrouter";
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

/** Settings for an OpenAI-compatible provider (DeepSeek, OpenRouter). */
type CompatConfig = {
  name: string;
  apiKey: string | undefined;
  keyVar: string;
  baseURL: string;
  model: string;
};

function compatConfig(provider: "deepseek" | "openrouter"): CompatConfig {
  if (provider === "deepseek") {
    return {
      name: "DeepSeek",
      apiKey: process.env.DEEPSEEK_API_KEY,
      keyVar: "DEEPSEEK_API_KEY",
      baseURL: "https://api.deepseek.com",
      model: process.env.DEEPSEEK_MODEL || "deepseek-chat",
    };
  }
  return {
    name: "OpenRouter",
    apiKey: process.env.OPENROUTER_API_KEY,
    keyVar: "OPENROUTER_API_KEY",
    baseURL: "https://openrouter.ai/api/v1",
    // Free router: picks one of OpenRouter's free models for each request.
    model: process.env.OPENROUTER_MODEL || "openrouter/free",
  };
}

/** OpenAI-compatible API in JSON mode, validated with Zod. */
async function summarizeCompat(
  transcript: string,
  provider: "deepseek" | "openrouter",
): Promise<MeetingSummary> {
  const cfg = compatConfig(provider);
  if (!cfg.apiKey) {
    throw new SummaryError("NOT_CONFIGURED", `${cfg.keyVar} is not set`);
  }
  const client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL, timeout: 45_000, maxRetries: 0 });
  const format = `Ответ строго в JSON без пояснений: {"summary": ["предложение", ...], "tasks": [{"title": "...", "owner": "имя или null", "due": "срок или null"}]}`;
  try {
    const completion = await client.chat.completions.create({
      model: cfg.model,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: `${SYSTEM_PROMPT}\n\n${format}` },
        { role: "user", content: `Расшифровка встречи:\n\n${transcript}` },
      ],
    });
    const raw = completion.choices[0]?.message?.content ?? "";
    const parsed = SummarySchema.safeParse(extractJson(raw));
    if (!parsed.success) throw new SummaryError("BAD_OUTPUT", parsed.error.message);
    return parsed.data;
  } catch (err) {
    if (err instanceof SummaryError) throw err;
    if (err instanceof SyntaxError) throw new SummaryError("BAD_OUTPUT", "Model returned invalid JSON");
    if (err instanceof OpenAI.AuthenticationError) {
      throw new SummaryError("NOT_CONFIGURED", `${cfg.name} key rejected`);
    }
    if (err instanceof OpenAI.RateLimitError) {
      throw new SummaryError("RATE_LIMITED", `${cfg.name} rate limit`);
    }
    throw new SummaryError("MODEL_ERROR", String(err));
  }
}

export async function summarize(transcript: string): Promise<MeetingSummary> {
  if (process.env.MOCK_LLM === "1") return mockSummary(transcript);
  const provider = pickProvider();
  if (provider === "anthropic") return summarizeWithClaude(transcript);
  if (provider === "deepseek") return summarizeCompat(transcript, provider);
  // The free OpenRouter router sometimes lands on a model that fails or returns
  // broken JSON; one more try usually gets a working model.
  try {
    return await summarizeCompat(transcript, provider);
  } catch (err) {
    if (err instanceof SummaryError && (err.code === "MODEL_ERROR" || err.code === "BAD_OUTPUT")) {
      return summarizeCompat(transcript, provider);
    }
    throw err;
  }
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
