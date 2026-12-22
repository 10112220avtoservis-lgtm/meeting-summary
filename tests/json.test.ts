import { test } from "node:test";
import assert from "node:assert/strict";
import { extractJson } from "../lib/json.ts";

test("plain JSON", () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
});

test("JSON inside code fences and prose", () => {
  assert.deepEqual(extractJson('Вот ответ:\n```json\n{"a":[1,2]}\n```'), { a: [1, 2] });
});

test("no JSON throws SyntaxError", () => {
  assert.throws(() => extractJson("нет данных"), SyntaxError);
});
