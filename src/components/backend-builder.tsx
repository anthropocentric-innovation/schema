import { useEffect, useState } from "react";
import { RefreshCw, Star } from "lucide-react";
import { useFavourites } from "../lib/favourites";
import { ModelPicker } from "./model-picker";
import { type Backend, type BackendModel, type CommonProps } from "../types";
import { Field } from "./form-field";
import { ResourceIdentity } from "./resource-identity";

/** Standalone editor for a backend record, standardized to the schema editor with a live model list. */
export function BackendBuilder({ backend, id, onRename, onUpdate, models, backendAvailability, onProbe }: CommonProps & {
  backend: Backend;
  models: Record<string, BackendModel[]>;
  backendAvailability: Record<string, boolean | undefined>;
  onProbe: (backendId: string, url: string, api_key_env?: string) => Promise<void> | void;
}) {
  const available = backendAvailability[id];
  const list = models[id] ?? [];
  const { favourites, toggleFavourite } = useFavourites(id);
  const [testing, setTesting] = useState(false);

  const test = async () => {
    setTesting(true);
    try { await onProbe(id, backend.url, backend.api_key_env); } finally { setTesting(false); }
  };

  useEffect(() => { void test(); }, [id]);

  return <section className="builder schema-builder"><div className="schema-container">
    <ResourceIdentity id={id} onRename={onRename} placeholder="backend-id" />
    <div className="backend-connection">
      <div className="identity-fields">
        <Field label="Server URL"><input className="mono" value={backend.url} onChange={(event) => onUpdate("url", event.target.value)} onBlur={() => void test()} /></Field>
        <Field label="API key environment variable (optional)"><input className="mono" value={backend.api_key_env ?? ""} placeholder="LLAMACPP_API_KEY" onChange={(event) => onUpdate("api_key_env", event.target.value)} onBlur={() => void test()} /></Field>
        <div className="wide">
          <span>Default model (optional)</span>
          <ModelPicker label="Default model" value={backend.default_model ?? ""} models={list} favourites={favourites} onToggleFavourite={toggleFavourite} allowEmpty emptyLabel="none" onSelect={(value) => onUpdate("default_model", value)} onOpen={() => void test()} />
        </div>
      </div>
    </div>
    <section className="editor-section"><div className="models-head">
      <h2>Models</h2>
      <i className={`availability ${testing ? "" : available === true ? "available" : available === false ? "unavailable" : ""}`} aria-hidden="true" />
      <button type="button" className="models-refresh" onClick={() => void test()} title="Test the connection and reload the models this backend serves"><RefreshCw aria-hidden="true" />test</button>
    </div>
      {testing
        ? <p className="field-help">Testing connection…</p>
        : list.length > 0
          ? <ul className="model-list">{list.map((model) => <li key={model.id}>
              <button type="button" className={`model-fav${favourites.includes(model.id) ? " on" : ""}`} title={favourites.includes(model.id) ? "Remove from favourites" : "Add to favourites"} aria-pressed={favourites.includes(model.id)} onClick={() => toggleFavourite(model.id)}><Star aria-hidden="true" /></button>
              <code>{model.id}</code>
              {model.id === backend.default_model && <span className="model-default-tag">default</span>}
              {model.status && model.status !== "unknown" && <span className="model-status">{model.status}</span>}
            </li>)}</ul>
          : <p className="field-help">{available === false ? "Backend unreachable — check the URL, then test." : available === true ? "This backend reported no models." : "Testing the connection…"}</p>}
    </section>
  </div></section>;
}