import { Check, ChevronDown, Search, Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { splitModelId } from "../lib/format";
import { type BackendModel } from "../types";

/** A model ID as a readable name with size/quant badges, the way the llama.cpp UI renders it. */
function ModelName({ id }: { id: string }) {
  const { name, badges, rest } = splitModelId(id);
  return <span className="model-name">
    <span className="model-name-text">{name}</span>
    {badges.map((badge) => <span className="model-badge" key={badge}>{badge}</span>)}
    {rest.length > 0 && <span className="model-rest">{rest.join("-")}</span>}
  </span>;
}

/**
 * The one model dropdown, used wherever a model is chosen: schema editor,
 * generation panel, and the backend's default model. Search, favourites first,
 * readable names with badges, status and a check on the selection.
 */
export function ModelPicker({ value, models, favourites, onSelect, onToggleFavourite, onOpen, allowEmpty = false, emptyLabel = "none", label }: {
  value: string;
  models: BackendModel[];
  favourites: string[];
  onSelect: (modelId: string) => void;
  onToggleFavourite: (modelId: string) => void;
  onOpen?: () => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  // Close the menu on outside clicks, as every other picker does.
  useEffect(() => {
    const close = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, []);

  // A fresh, focused search field each time the menu opens.
  useEffect(() => { if (open) { setQuery(""); search.current?.focus(); } }, [open]);

  const toggle = () => setOpen((state) => { if (!state) onOpen?.(); return !state; });

  const needle = query.trim().toLowerCase();
  const rows = models.filter((model) => model.id.toLowerCase().includes(needle));
  const starred = rows.filter((model) => favourites.includes(model.id));
  const plain = rows.filter((model) => !favourites.includes(model.id));
  // A stored model the backend no longer reports stays visible and selectable.
  const orphan = value && !models.some((model) => model.id === value) && value.toLowerCase().includes(needle) ? value : "";

  const row = (model: BackendModel) => {
    const selected = model.id === value;
    const fav = favourites.includes(model.id);
    return <div className={`model-row${selected ? " selected" : ""}`} key={model.id} title={model.id}>
      <button type="button" className={`model-fav${fav ? " on" : ""}`} title={fav ? "Remove from favourites" : "Add to favourites"} aria-pressed={fav} onClick={() => onToggleFavourite(model.id)}><Star aria-hidden="true" /></button>
      <button type="button" className="model-row-main" onClick={() => { onSelect(model.id); setOpen(false); }}>
        <ModelName id={model.id} />
        <span className="model-side">
          {model.status && model.status !== "unknown" && <span className={`model-state${model.status === "loaded" ? " loaded" : ""}`}>{model.status}</span>}
          {selected && <Check aria-hidden="true" />}
        </span>
      </button>
    </div>;
  };

  return <div className="picker" ref={root}>
    <button type="button" aria-label={label} aria-expanded={open} onClick={toggle} title={value || emptyLabel}>
      <span className="picker-value">{value ? <ModelName id={value} /> : <span className="model-trigger-empty">{emptyLabel}</span>}</span>
      <span className="picker-chevron"><ChevronDown /></span>
    </button>
    {open && <div className="model-menu" onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}>
      <div className="model-search">
        <Search aria-hidden="true" />
        <input ref={search} type="search" aria-label={`Search ${label}`} placeholder="Search models" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      <div className="model-scroll">
        {allowEmpty && <div className={`model-row${value ? "" : " selected"}`}>
          <span className="model-fav-spacer" aria-hidden="true" />
          <button type="button" className="model-row-main" onClick={() => { onSelect(""); setOpen(false); }}>
            <span className="model-name"><span className="model-name-text">{emptyLabel}</span></span>
            {!value && <span className="model-side"><Check aria-hidden="true" /></span>}
          </button>
        </div>}
        {orphan && <div className="model-row selected" title={orphan}>
          <span className="model-fav-spacer" aria-hidden="true" />
          <button type="button" className="model-row-main" onClick={() => { onSelect(orphan); setOpen(false); }}>
            <ModelName id={orphan} />
            <span className="model-side"><span className="model-state">not reported</span></span>
          </button>
        </div>}
        {starred.length > 0 && <><p className="model-section">favourites</p>{starred.map(row)}</>}
        {plain.length > 0 && <><p className="model-section">{starred.length > 0 ? "models" : "all models"}</p>{plain.map(row)}</>}
        {models.length === 0 && !orphan && <p className="field-help">No models reported — test the connection in the backend editor.</p>}
        {models.length > 0 && rows.length === 0 && !orphan && <p className="field-help">No models match “{query.trim()}”.</p>}
      </div>
    </div>}
  </div>;
}