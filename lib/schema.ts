import { z } from "zod";

/** One action item agreed at the meeting. */
export const TaskSchema = z.object({
  title: z.string().describe("What needs to be done, short imperative phrase in Russian"),
  owner: z
    .string()
    .nullable()
    .describe("Person responsible, only if named in the transcript; otherwise null"),
  due: z
    .string()
    .nullable()
    .describe("Deadline for THIS task, only if explicitly stated for it; otherwise null"),
});

export const SummarySchema = z.object({
  summary: z
    .array(z.string())
    .describe("2-5 short sentences: decisions and key agreements of the meeting"),
  tasks: z.array(TaskSchema).describe("Action items; empty array if none were discussed"),
});

export type Task = z.infer<typeof TaskSchema>;
export type MeetingSummary = z.infer<typeof SummarySchema>;

/** Error codes shared by the API route and the UI. */
export type ApiErrorCode =
  | "EMPTY_TEXT"
  | "TOO_LONG"
  | "NOT_CONFIGURED"
  | "RATE_LIMITED"
  | "MODEL_ERROR"
  | "BAD_OUTPUT";

export const MAX_CHARS = 60_000;
