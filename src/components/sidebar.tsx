import { useEffect, useRef, useState } from "react";
import { ChevronRight, Moon, Plus, Sun } from "lucide-react";
import { type Config, type Kind, kindLabels } from "../types";

const kinds: Kind[] = ["schemas", "backends"];
const WORD = "schema";
const GLYPHS = "abcdefghijklmnopqrstuvwxyz";

/**
 * The sidebar mark. As the rail widens on hover, letters of "schema" scramble
 * into place; a ResizeObserver tracks width and a ticker animates the reveal.
 */
function Logo() {
  const ref = useRef<HTMLDivElement>(null);
  const revealedRef = useRef(0);
  const lastRollRef = useRef(0);
  const [revealed, setRevealed] = useState(0);
  const [locked, setLocked] = useState(0);
  const [roll, setRoll] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const styles = getComputedStyle(document.documentElement);
    // The vars are in rem; resolve them to px so the reveal maths matches the
    // pixel width the ResizeObserver reports.
    const rootFontSize = parseFloat(styles.fontSize) || 16;
    const toPx = (value: string) => {
      const num = parseFloat(value);
      if (Number.isNaN(num)) return 0;
      return value.trim().endsWith("rem") ? num * rootFontSize : num;
    };
    const rail = toPx(styles.getPropertyValue("--sidebar-rail")) || 42;
    const max = toPx(styles.getPropertyValue("--sidebar-max")) || 240;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.borderBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
      const progress = Math.min(1, Math.max(0, (width - rail) / (max - rail)));
      const next = Math.round(progress * WORD.length);
      if (next === revealedRef.current) return;
      revealedRef.current = next;
      setRevealed(next);
      setLocked((l) => Math.min(l, next));
      const now = performance.now();
      if (now - lastRollRef.current > 45) { lastRollRef.current = now; setRoll((r) => r + 1); }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (locked >= revealed) return;
    const id = setInterval(() => { setLocked((l) => Math.min(l + 1, revealed)); setRoll((r) => r + 1); }, 60);
    return () => clearInterval(id);
  }, [revealed, locked]);
  const text = Array.from({ length: revealed }, (_, i) => i < locked ? WORD[i] : GLYPHS[(roll * 17 + i * 29) % GLYPHS.length]).join("");
  return <div className="logo" ref={ref} role="img" aria-label="schema"><span aria-hidden="true">{"{"}<span className="logo-word">{text}</span>{"}"}</span></div>;
}

type SidebarProps = {
  config: Config | null;
  selected: Record<Kind, string>;
  activeKind: Kind;
  expanded: Record<Kind, boolean>;
  onToggleTree: (kind: Kind) => void;
  onCreate: (kind: Kind) => void;
  onChoose: (kind: Kind, id: string) => void;
  canCreate: (kind: Kind) => boolean;
  theme: "light" | "dark";
  onToggleTheme: () => void;
};

export function Sidebar({ config, selected, activeKind, expanded, onToggleTree, onCreate, onChoose, canCreate, theme, onToggleTheme }: SidebarProps) {
  return <aside className="sidebar">
    <Logo />
    <nav className="tree" aria-label="Resource explorer">{kinds.map((kind) => <section key={kind}>
      <div className="tree-heading">
        <button aria-expanded={expanded[kind]} onClick={() => onToggleTree(kind)}><ChevronRight aria-hidden="true" /><span>{kindLabels[kind]}</span></button>
        <button title={canCreate(kind) ? `New ${kind}` : "Create dependencies first"} disabled={!canCreate(kind)} onClick={() => onCreate(kind)}><Plus /></button>
      </div>
      {expanded[kind] && <div className="tree-items">{Object.keys(config?.[kind] ?? {}).map((id) => <button key={id} aria-current={activeKind === kind && selected[kind] === id || undefined} onClick={() => onChoose(kind, id)}>{id}</button>)}</div>}
    </section>)}</nav>
    <button className="theme-toggle" title={`Use ${theme === "light" ? "dark" : "light"} theme`} onClick={onToggleTheme}>{theme === "light" ? <Moon /> : <Sun />}<span>{theme === "light" ? "Dark mode" : "Light mode"}</span></button>
  </aside>;
}
