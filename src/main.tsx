import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BackendBuilder } from "./components/backend-builder";
import { GenerationPanel } from "./components/generation-panel";
import { SchemaBuilder } from "./components/schema-builder";
import { Sidebar } from "./components/sidebar";
import { type Backend, type BackendModel, type Config, type Kind, type Schema, type SchemaDraft, type SchemaRun, type UpdateValue } from "./types";
import "./style.css";

const initialSelection: Record<Kind, string> = { schemas: "", backends: "" };
const initialExpansion: Record<Kind, boolean> = { schemas: true, backends: true };

/** Parses /schemas/<id> and /backends/<id> URLs into a kind + id selection. */
const routeFromLocation = (): { kind: Kind; id: string } | null => {
  const match = window.location.pathname.match(/^\/(schemas|backends)\/([^/]+)\/?$/);
  return match ? { kind: match[1] as Kind, id: decodeURIComponent(match[2]) } : null;
};

const routePath = (kind: Kind, id: string) => `/${kind}/${encodeURIComponent(id)}`;

/**
 * Root component. Loads the config, autosaves edits (debounced), and routes the
 * sidebar selection to the matching builder. All state lives here; children are
 * presentational and receive callbacks.
 */
function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [kind, setKind] = useState<Kind>(() => routeFromLocation()?.kind ?? "schemas");
  const [selected, setSelected] = useState<Record<Kind, string>>(() => {
    const route = routeFromLocation();
    return route ? { ...initialSelection, [route.kind]: route.id } : initialSelection;
  });
  const [expanded, setExpanded] = useState(initialExpansion);
  const [models, setModels] = useState<Record<string, BackendModel[]>>({});
  const [backendAvailability, setBackendAvailability] = useState<Record<string, boolean | undefined>>({});
  const [theme, setTheme] = useState<"light" | "dark">(() => localStorage.getItem("schema-theme") === "dark" ? "dark" : "light");
  const [genOpen, setGenOpen] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const loaded = useRef(false);
  const activeId = selected[kind];
  const active = config?.[kind][activeId];

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("schema-theme", theme);
  }, [theme]);

  useEffect(() => {
    fetch("/api/config/editor")
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then(({ config: value }: { config: Config }) => {
        setConfig(value);
        const route = routeFromLocation();
        const routed = route && value[route.kind][route.id];
        if (routed) {
          setKind(route.kind);
          setSelected({ ...initialSelection, [route.kind]: route.id });
        } else {
          setSelected({ schemas: Object.keys(value.schemas)[0] ?? "", backends: Object.keys(value.backends)[0] ?? "" });
          const first = Object.keys(value.schemas)[0];
          if (first) window.history.replaceState(null, "", routePath("schemas", first));
        }
        loaded.current = true;
      })
      .catch(() => setLoadError("Configuration could not be loaded."));
  }, []);

  // Follow browser back/forward between schema and backend routes.
  useEffect(() => {
    const onPopState = () => {
      const route = routeFromLocation();
      if (!route) return;
      setKind(route.kind);
      setSelected((current) => ({ ...current, [route.kind]: route.id }));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!config || !loaded.current) return;
    const timeout = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/config/editor", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ config }) });
        if (!response.ok) throw new Error((await response.json()).error?.message ?? "Configuration could not be saved.");
        setSaveError("");
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : "Configuration could not be saved.");
      }
    }, 700);
    return () => window.clearTimeout(timeout);
  }, [config]);

  const loadModels = async (backendId: string, force = false) => {
    if (!backendId || (models[backendId] && !force)) return;
    try {
      const response = await fetch(`/api/backends/${encodeURIComponent(backendId)}/models`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message);
      setModels((current) => ({ ...current, [backendId]: body.models }));
      setBackendAvailability((current) => ({ ...current, [backendId]: true }));
    } catch {
      // The configured backend may be offline while it is being edited.
      setBackendAvailability((current) => ({ ...current, [backendId]: false }));
    }
  };

  // Test a connection to the URL currently in the editor (not yet saved) and refresh its models.
  const probeBackend = async (backendId: string, url: string, api_key_env?: string) => {
    if (!backendId || !url.trim()) return;
    try {
      const response = await fetch("/api/backends/probe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, api_key_env: api_key_env || null }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message);
      setModels((current) => ({ ...current, [backendId]: body.models }));
      setBackendAvailability((current) => ({ ...current, [backendId]: true }));
    } catch {
      setModels((current) => { const next = { ...current }; delete next[backendId]; return next; });
      setBackendAvailability((current) => ({ ...current, [backendId]: false }));
    }
  };

  useEffect(() => {
    if (kind === "schemas" && active) void loadModels((active as Schema).backend);
  }, [kind, activeId, config]);

  const update = (field: string, value: UpdateValue) => {
    setConfig((current) => {
      if (!current) return current;
      const item = current[kind][activeId];
      if (!item) return current;
      return { ...current, [kind]: { ...current[kind], [activeId]: { ...item, [field]: value } } };
    });
  };

  const choose = (nextKind: Kind, id: string) => {
    setKind(nextKind);
    setSelected((current) => ({ ...current, [nextKind]: id }));
    window.history.pushState(null, "", routePath(nextKind, id));
  };

  const canCreate = (target: Kind) => !config || target !== "schemas" || Boolean(Object.keys(config.backends).length);

  const create = (target: Kind) => {
    if (!config) return;
    let id = `new-${target.slice(0, -1)}`;
    let suffix = 2;
    while (config[target][id]) id = `new-${target.slice(0, -1)}-${suffix++}`;
    const backend = Object.keys(config.backends)[0] ?? "";
    const item = target === "schemas"
      ? { description: "", backend, model: config.backends[backend]?.default_model || models[backend]?.[0]?.id || "model-not-selected", prompt: "", grammar: "" }
      : { url: "http://localhost:8080" };
    setConfig({ ...config, [target]: { ...config[target], [id]: item } });
    setExpanded((current) => ({ ...current, [target]: true }));
    choose(target, id);
  };



  const rename = (nextId: string) => {
    if (!config || !active || !nextId || config[kind][nextId]) return nextId === activeId;
    const entries = { ...config[kind], [nextId]: active };
    delete entries[activeId];
    const next = { ...config, [kind]: entries } as Config;
    if (kind === "backends") next.schemas = Object.fromEntries(Object.entries(next.schemas).map(([id, schema]) => [id, schema.backend === activeId ? { ...schema, backend: nextId } : schema]));
    setConfig(next);
    setSelected((current) => ({ ...current, [kind]: nextId }));
    window.history.replaceState(null, "", routePath(kind, nextId));
    return true;
  };

  const updateRun = (run: SchemaRun) => {
    if (!config || !active || kind !== "schemas") return;
    setConfig({ ...config, schemas: { ...config.schemas, [activeId]: { ...config.schemas[activeId], run } } });
  };

  // The generator's draft replaces the open schema's three editable fields.
  const applyGenerated = (draft: SchemaDraft) => {
    if (!config || !active || kind !== "schemas") return;
    setConfig({ ...config, schemas: { ...config.schemas, [activeId]: { ...config.schemas[activeId], description: draft.description, prompt: draft.prompt, grammar: draft.grammar } } });
  };

  const builderProps = { id: activeId, onRename: rename, onUpdate: update };
  return <main className={`app${genOpen ? " gen-open" : ""}`}>
    <Sidebar
      config={config}
      selected={selected}
      activeKind={kind}
      expanded={expanded}
      onToggleTree={(target) => setExpanded((current) => ({ ...current, [target]: !current[target] }))}
      onCreate={create}
      onChoose={choose}
      canCreate={canCreate}
      theme={theme}
      onToggleTheme={() => setTheme((value) => value === "light" ? "dark" : "light")}
    />
    <section className="workarea">
      {active && kind === "schemas" && <SchemaBuilder {...builderProps} schema={active as Schema} config={config!} models={models} backendAvailability={backendAvailability} onLoadModels={loadModels} onRun={updateRun} generateOpen={genOpen} onToggleGenerate={() => setGenOpen((value) => !value)} />}
      {active && kind === "backends" && <BackendBuilder {...builderProps} backend={active as Backend} models={models} backendAvailability={backendAvailability} onProbe={probeBackend} />}
      {loadError && <div className="notice error">{loadError}<button onClick={() => window.location.reload()}>Retry</button></div>}
      {saveError && <div className="notice error">{saveError}<button onClick={() => setConfig((value) => value ? { ...value } : value)}>Retry</button></div>}
      {!active && !loadError && <div className="empty">Choose an item from the sidebar.</div>}
    </section>
    {genOpen && config && <GenerationPanel key={`${kind}:${activeId}`} config={config} models={models} backendAvailability={backendAvailability} onLoadModels={loadModels} activeSchemaId={kind === "schemas" && active ? activeId : null} onApply={applyGenerated} onClose={() => setGenOpen(false)} />}
  </main>;
}

createRoot(document.getElementById("root")!).render(<App />);
