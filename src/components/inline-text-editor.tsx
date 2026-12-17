import { useEffect, useRef } from "react";

/**
 * An inline editable text surface (contentEditable div). Click to type, blur or
 * Enter to commit. `onCommit` returning false rejects the edit and restores the
 * previous value (used for invalid IDs). Pasting is flattened to plain text.
 */
export function InlineTextEditor({ value, multiline = false, className, placeholder, onCommit }: {
  value: string;
  multiline?: boolean;
  className: string;
  placeholder?: string;
  onCommit: (value: string) => boolean | void;
}) {
  const editor = useRef<HTMLDivElement>(null);

  // Sync the DOM text with props only when we're not the one being edited.
  useEffect(() => { if (document.activeElement !== editor.current && editor.current?.innerText !== value) editor.current!.innerText = value; }, [value]);

  const restore = () => { if (editor.current) editor.current.innerText = value; };
  const commit = () => { const next = editor.current?.innerText.trim() ?? ""; if (onCommit(next) === false) restore(); };

  return <div
    ref={editor}
    className={className}
    contentEditable
    role="textbox"
    aria-multiline={multiline}
    data-placeholder={placeholder}
    suppressContentEditableWarning
    onPaste={(event) => { event.preventDefault(); document.execCommand("insertText", false, event.clipboardData.getData("text/plain")); }}
    onBlur={commit}
    onKeyDown={(event) => {
      if (!multiline && event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
      if (event.key === "Escape") { event.preventDefault(); restore(); event.currentTarget.blur(); }
    }}
  />;
}