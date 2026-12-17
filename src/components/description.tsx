import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Markdown } from "./markdown";

/**
 * The schema description: rendered as markdown when at rest, and swapped to a
 * plain auto-growing textarea while you edit it. Click (or Enter) to edit.
 */
export function MarkdownDescription({ value, onCommit }: { value: string; onCommit: (value: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);
  // Keep the textarea exactly as tall as its content while editing.
  useLayoutEffect(() => { if (editing && ref.current) { ref.current.style.height = "auto"; ref.current.style.height = `${ref.current.scrollHeight}px`; } }, [draft, editing]);

  if (editing) return <textarea
    ref={ref}
    className="schema-description-edit"
    value={draft}
    autoFocus
    placeholder="Add a description"
    onChange={(event) => setDraft(event.target.value)}
    onBlur={() => { setEditing(false); onCommit(draft); }}
    onKeyDown={(event) => { if (event.key === "Escape") { setDraft(value); setEditing(false); } }}
  />;

  return <div
    className="schema-description markdown"
    tabIndex={0}
    onClick={() => { setDraft(value); setEditing(true); }}
    onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); setDraft(value); setEditing(true); } }}
  >
    {value.trim() ? <Markdown value={value} /> : <span className="schema-description-placeholder">Add a description</span>}
  </div>;
}