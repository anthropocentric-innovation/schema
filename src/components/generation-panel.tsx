import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Sparkles, X } from "lucide-react";
import { useFavourites } from "../lib/favourites";
import { ModelPicker } from "./model-picker";
import { Picker } from "./picker";
import { readSse } from "../lib/sse";
import { type BackendModel, type Config, type SchemaDraft } from "../types";

/**
 * Right-hand panel that generates a schema draft from an intent message using a
 * configured llama.cpp backend, previews it, and applies it to the open schema.
 */
export function GenerationPanel({ config, models, backendAvailability, onLoadModels, activeSchemaId, onApply, onClose }: {
  config: Config;
  models: Record<string, BackendModel[]>;
  backendAvailability: Record<string, boolean | undefined>;
  onLoadModels: (backendId: string, force?: boolean) => void;
  activeSchemaId: string | null;
  onApply: (draft: SchemaDraft) => void;
  onClose: () => void;
}) {
  const backends = Object.keys(config.backends);
  const [backend, setBackend] = useState(backends[0] ?? "");
  const [model, setModel] = useState(config.backends[backends[0] ?? ""]?.default_model ?? "");
  const [message, setMessage] = useState("");
  const [useContext, setUseContext] = useState(true);
  const schema = activeSchemaId ? config.schemas[activeSchemaId] : undefined;
  const hasContext = schema && [schema.description, schema.prompt, schema.grammar].some((value) => value?.trim());
  const currentSchema = hasContext && useContext
    ? { description: schema.description, prompt: schema.prompt, grammar: schema.grammar }
    : undefined;
  const [draft, setDraft] = useState<SchemaDraft | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [errorDetail, setErrorDetail] = useState("");
  const [attempt, setAttempt] = useState<{ n: number; of: number; error: string } | null>(null);
  const [applied, setApplied] = useState(false);
  const backendModels = models[backend] ?? [];
  const { favourites, toggleFavourite } = useFavourites(backend);
  const pending = useRef<AbortController | null>(null);

  // Closing the panel aborts an in-flight generation.
  useEffect(() => () => pending.current?.abort(), []);

  // Load the selected backend's models on mount and whenever the selection changes.
  useEffect(() => { if (backend) onLoadModels(backend); }, [backend]);

  // Keep the selected model valid; prefer the backend's default model, then the first reported.
  useEffect(() => {
    if (!backendModels.length) return;
    if (backendModels.some((entry) => entry.id === model)) return;
    setModel(config.backends[backend]?.default_model || backendModels[0].id);
  }, [backendModels, model]);

  const generate = async () => {
    if (!backend || !model || !message.trim()) return;
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    setLoading(true); setDraft(null); setError(""); setErrorDetail(""); setAttempt(null); setApplied(false);
    let finished = false;
    try {
      const response = await fetch("/api/schema/generate", {
        method: "POST",
        signal: request.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: message.trim(),
          current_schema: currentSchema,
          schema_backend: "gbnf",
          generator_backend: { url: config.backends[backend].url, model, api_key_env: config.backends[backend].api_key_env ?? null },
        }),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        throw new Error(failure?.error?.message ?? `Request failed (${response.status}).`);
      }
      await readSse(response, (payload) => {
        if (!payload || payload === "[DONE]") return;
        const event = JSON.parse(payload);
        if (event.type === "attempt" && event.attempt > 1) {
          setAttempt({ n: event.attempt, of: event.attempts, error: event.error ?? "" });
        } else if (event.type === "draft") {
          finished = true;
          setDraft({ description: event.draft?.description ?? "", prompt: event.draft?.prompt ?? "", grammar: event.draft?.grammar ?? "" });
        } else if (event.type === "error") {
          finished = true;
          setError(event.error ?? "Generation failed.");
          setErrorDetail(event.detail ?? "");
        }
      });
      if (!finished) throw new Error("The generator ended without a result.");
    } catch (caught) {
      if (caught instanceof Error && caught.name === "AbortError") return;
      setDraft(null);
      setError(caught instanceof Error ? caught.message : "Generation failed.");
    } finally {
      setLoading(false);
    }
  };

  const apply = () => {
    if (!draft || !activeSchemaId) return;
    onApply(draft);
    setApplied(true);
  };

  return <aside className="gen-panel">
    <div className="gen-head">
      <h2>generate</h2>
      <button type="button" className="gen-close" onClick={onClose} title="Close the generator" aria-label="Close the generator"><X aria-hidden="true" /></button>
    </div>
    {backends.length === 0
      ? <p className="field-help">No backends configured — add one in the sidebar.</p>
      : <>
        <div className="gen-field">
          <span>backend</span>
          <Picker label="Backend" value={backend} options={backends} availability={backendAvailability} onOpen={() => backends.forEach((id) => onLoadModels(id, true))} onChange={(value) => { setBackend(value); setModel(config.backends[value]?.default_model ?? ""); setDraft(null); }} />
        </div>
        <div className="gen-field">
          <span>model</span>
          <ModelPicker label="Model" value={model} models={backendModels} favourites={favourites} onToggleFavourite={toggleFavourite} emptyLabel="select model" onSelect={setModel} onOpen={() => onLoadModels(backend, true)} />
        </div>
        <div className="gen-field">
          <span>{currentSchema ? "requested changes" : "intent"}</span>
          <textarea className="gen-intent" rows={4} value={message} placeholder={currentSchema ? "What should change? e.g. Add an optional phone number field…" : "Describe the schema you want, e.g. extract contact details from support emails…"} onChange={(event) => setMessage(event.target.value)} />
          {hasContext && <label className="gen-context" title="Include the current description, system prompt and grammar">
            <input type="checkbox" checked={useContext} disabled={loading} onChange={(event) => setUseContext(event.target.checked)} />
            use current schema as context
          </label>}
        </div>
        <button type="button" className="gen-run" disabled={loading || !backend || !model || !message.trim()} onClick={() => void generate()}>
          {loading ? <Loader2 className="spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
          {loading ? (attempt ? "retrying…" : "generating…") : "generate"}
        </button>
        {loading && attempt && <div className="gen-retry">
          <p className="gen-retry-line">attempt {attempt.n} of {attempt.of} — retrying after an invalid response</p>
          {attempt.error && <pre className="gen-retry-error">{attempt.error}</pre>}
        </div>}
        {error && <div className="gen-failure">
          <p className="gen-error">{error}</p>
          {errorDetail && <pre className="gen-error-detail">{errorDetail}</pre>}
        </div>}
        {draft && <div className="gen-draft">
          <section><h3>description</h3><p>{draft.description}</p></section>
          <section><h3>system prompt</h3><pre>{draft.prompt}</pre></section>
          <section><h3>gbnf grammar</h3><pre>{draft.grammar}</pre></section>
        </div>}
        <button type="button" className="gen-apply" disabled={!draft || loading || !activeSchemaId} onClick={apply}>{!activeSchemaId ? "open a schema to apply" : applied ? <><Check aria-hidden="true" />applied</> : <>apply to {activeSchemaId}</>}</button>
      </>}
  </aside>;
}
