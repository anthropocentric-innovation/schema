// Small text helpers shared by more than one component.

/** Pretty-print JSON for display; leave the string untouched when it isn't valid JSON. */
export function prettyJson(text: string) {
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
}

const MODEL_SIZE = /^(?:\d+(?:\.\d+)?[BbMm]|[Ee]\d+[Bb])$/;
const MODEL_MOE = /^[Aa]\d+[Bb]$/;
const MODEL_QUANT = /^(?:IQ|[QFT]|BF|TQ)\d[\w]*$/i;

/**
 * Split a model ID into a readable name, size/quant badges, and trailing tokens
 * that are neither — the way the llama.cpp UI renders them.
 * "Qwen4-35B-A3B-UD-Q4_K_XL" → name "Qwen4", badges ["35B-A3B", "UD-Q4_K_XL"].
 */
export function splitModelId(id: string): { name: string; badges: string[]; rest: string[] } {
  const tokens = id.split("-");
  const startsBadge = (index: number) => MODEL_SIZE.test(tokens[index]) || MODEL_QUANT.test(tokens[index]) || (tokens[index].toUpperCase() === "UD" && MODEL_QUANT.test(tokens[index + 1] ?? ""));
  const first = tokens.findIndex((_, index) => startsBadge(index));
  if (first <= 0) return { name: id, badges: [], rest: [] };
  const name = tokens.slice(0, first).join("-");
  const badges: string[] = [];
  const rest: string[] = [];
  for (let index = first; index < tokens.length; index++) {
    const token = tokens[index];
    if (badges.length && MODEL_MOE.test(token)) { badges[badges.length - 1] += `-${token}`; continue; }
    if (token.toUpperCase() === "UD" && MODEL_QUANT.test(tokens[index + 1] ?? "")) { badges.push(`UD-${tokens[index + 1]}`); index++; continue; }
    if (MODEL_SIZE.test(token) || MODEL_QUANT.test(token)) { badges.push(token); continue; }
    rest.push(token);
  }
  return { name, badges, rest };
}

/**
 * Normalise GBNF source so every rule reads `name ::= expression`, and collapse
 * runs of blank lines. Returns the cleaned source plus the first parse error,
 * if any line was malformed.
 */
export function formatGrammar(source: string) {
  const errors: string[] = [];
  const content = source.split("\n").map((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) return "";
    const rule = trimmed.match(/^([A-Za-z][A-Za-z0-9_-]*)\s*::=\s*(.+)$/);
    if (!rule) errors.push(`Line ${index + 1} needs a rule name and ::= expression.`);
    return rule ? `${rule[1]} ::= ${rule[2].trim()}` : trimmed;
  }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { content, error: errors[0] };
}