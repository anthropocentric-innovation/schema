import { useEffect, useRef, useState } from "react";
import { formatGrammar } from "../lib/format";
import { type Schema, type SchemaField } from "../types";
import { GrammarSource } from "./grammar-source";
import { InlineTextEditor } from "./inline-text-editor";

/**
 * One inline schema field (the system prompt or the grammar): an editable code
 * fence plus a "copy from" menu that pulls the same field out of another schema.
 */
export function ResourceCard({ label, field, value, onChange, schemas, currentId }: {
  label: string;
  field: SchemaField;
  value: string;
  onChange: (value: string) => void;
  schemas: Record<string, Schema>;
  currentId: string;
}) {
  const grammar = field === "grammar";
  const [grammarError, setGrammarError] = useState("");
  const [copyOpen, setCopyOpen] = useState(false);
  const copyRoot = useRef<HTMLDivElement>(null);
  useEffect(() => setGrammarError(""), [currentId, field]);

  // Close the copy menu on any outside click.
  useEffect(() => {
    const close = (event: MouseEvent) => { if (!copyRoot.current?.contains(event.target as Node)) setCopyOpen(false); };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, []);

  const commit = (content: string) => {
    if (!grammar) { onChange(content); return; }
    const next = formatGrammar(content);
    setGrammarError(next.error ?? "");
    onChange(next.content);
  };

  const others = Object.keys(schemas).filter((id) => id !== currentId);

  return <div className="resource-card">
    <div className="resource-picker-row">
      <h2>{label.toLowerCase()}</h2>
      <div className="copy-from" ref={copyRoot}>
        <button type="button" disabled={others.length === 0} onClick={() => setCopyOpen((open) => !open)}>copy from…</button>
        {copyOpen && <div className="picker-menu">
          {others.map((id) => <button key={id} type="button" onClick={() => { onChange(schemas[id][field]); setCopyOpen(false); }}><code>{id}</code></button>)}
        </div>}
      </div>
    </div>
    <div className="code-fence">
      <span>{grammar ? "gbnf" : "markdown"}</span>
      {grammar
        ? <GrammarSource value={value} onCommit={commit} />
        : <InlineTextEditor multiline className="resource-content mono" value={value} placeholder="Write the system prompt" onCommit={commit} />}
    </div>
    {grammarError && <small className="grammar-error">{grammarError}</small>}
  </div>;
}