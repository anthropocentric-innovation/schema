import { useEffect, useState } from "react";

/** Split a GBNF expression into coloured tokens: strings, classes and comments. */
function highlightExpression(expression: string) {
  return expression.split(/("(?:\\.|[^"\\])*"|\[[^\]]*\]|#.*$)/g).map((part, index) => {
    if (!part) return null;
    if (part.startsWith('"')) return <span className="gbnf-string" key={index}>{part}</span>;
    if (part.startsWith("[")) return <span className="gbnf-class" key={index}>{part}</span>;
    if (part.startsWith("#")) return <span className="gbnf-comment" key={index}>{part}</span>;
    return part;
  });
}

/**
 * The grammar editor: shows a syntax-highlighted, read-only view until clicked,
 * then swaps to a plain textarea. Escape cancels; blur commits.
 */
export function GrammarSource({ value, onCommit }: { value: string; onCommit: (value: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);

  if (editing) return <textarea
    className="grammar-editor mono"
    value={draft}
    onChange={(event) => setDraft(event.target.value)}
    onBlur={() => { onCommit(draft); setEditing(false); }}
    onKeyDown={(event) => { if (event.key === "Escape") { setDraft(value); setEditing(false); } }}
    spellCheck={false}
    autoFocus
  />;

  const lines = value.split("\n");
  return <button type="button" className="grammar-highlight mono" onClick={() => setEditing(true)}>
    {value ? lines.map((line, index) => {
      const rule = line.match(/^([A-Za-z][A-Za-z0-9_-]*)(\s*::=\s*)(.*)$/);
      return <span className="gbnf-line" key={index}>
        {rule ? <><span className="gbnf-rule">{rule[1]}</span><span className="gbnf-operator">{rule[2]}</span>{highlightExpression(rule[3])}</> : line}
        {index < lines.length - 1 ? "\n" : ""}
      </span>;
    }) : "rule ::= expression"}
  </button>;
}