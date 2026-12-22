import { test } from "node:test";
import assert from "node:assert/strict";
import { validateTranscript } from "../lib/validate.ts";
import { SummarySchema } from "../lib/schema.ts";

test("empty and whitespace-only text is rejected", () => {
  assert.equal(validateTranscript(""), "EMPTY_TEXT");
  assert.equal(validateTranscript("   \n\t "), "EMPTY_TEXT");
  assert.equal(validateTranscript(undefined), "EMPTY_TEXT");
});

test("too long text is rejected", () => {
  assert.equal(validateTranscript("a".repeat(60_001)), "TOO_LONG");
});

test("normal text passes", () => {
  assert.equal(validateTranscript("Аня подготовит макет."), null);
});

test("schema accepts tasks without owner or due date", () => {
  const ok = SummarySchema.safeParse({
    summary: ["Договорились выпустить версию в пятницу."],
    tasks: [{ title: "Подготовить макет", owner: "Аня", due: null }],
  });
  assert.ok(ok.success);
  const empty = SummarySchema.safeParse({ summary: ["Ничего не решили."], tasks: [] });
  assert.ok(empty.success);
});
