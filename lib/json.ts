/**
 * Reads a JSON object from model text. Free models sometimes wrap the JSON
 * in ```json fences or add a sentence around it, so take the outermost {...}.
 * Throws SyntaxError when there is no valid object.
 */
export function extractJson(raw: string): unknown {
  const text = raw.trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) throw new SyntaxError("No JSON object in model output");
    return JSON.parse(text.slice(start, end + 1));
  }
}
