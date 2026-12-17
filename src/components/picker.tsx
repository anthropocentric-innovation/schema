import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/**
 * A dropdown that behaves like a single line of text: the current value sits on
 * the button, and clicking opens a menu of options. Used for backends and
 * reasoning; models have their own ModelPicker. Closes when you click outside.
 */
export function Picker({ value, options, onChange, label, onOpen, availability, createLabel, onCreate }: {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  label: string;
  onOpen?: () => void;
  availability?: Record<string, boolean | undefined>;
  createLabel?: string;
  onCreate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // Close the menu when a click lands anywhere outside this picker.
  useEffect(() => {
    const close = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, []);

  const toggle = () => setOpen((state) => { if (!state) onOpen?.(); return !state; });

  // A small coloured dot showing whether a backend is reachable.
  const dot = (id: string) => availability?.[id] === undefined ? null : <i className={`availability ${availability[id] ? "available" : "unavailable"}`} />;

  return <div className="picker" ref={root}>
    <button type="button" aria-label={label} aria-expanded={open} onClick={toggle}>
      <span className="picker-value">{dot(value)}<code>{value}</code></span>
      <span className="picker-chevron"><ChevronDown /></span>
    </button>
    {open && <div className="picker-menu">
      {options.map((option) => <button key={option} type="button" className={option === value ? "selected" : ""} onClick={() => { onChange(option); setOpen(false); }}>
        <span className="picker-value">{dot(option)}<code>{option}</code></span>
        {option === value && <Check />}
      </button>)}
      {createLabel && <button className="picker-create" type="button" onClick={() => { onCreate?.(); setOpen(false); }}>+ {createLabel}</button>}
    </div>}
  </div>;
}