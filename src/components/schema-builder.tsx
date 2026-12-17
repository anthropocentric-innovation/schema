import { Bot, TriangleAlert } from "lucide-react";
import { useFavourites } from "../lib/favourites";
import { MarkdownDescription } from "./description";
import { ModelPicker } from "./model-picker";
import { Picker } from "./picker";
import { ResourceCard } from "./resource-card";
import { ResourceIdentity } from "./resource-identity";
import { SchemaRunner, useSchemaRun } from "./run-panel";
import { type BackendModel, type CommonProps, type Config, type ReasoningLevel, type Schema, type SchemaRun } from "../types";

const REASONING_LEVELS: ReasoningLevel[] = ["off", "low", "medium", "high"];

/**
 * The full schema editor: identity, description, runtime controls (backend /
 * model / reasoning), the example tester, and the bound prompt + grammar.
 */
export function SchemaBuilder({ schema, config, models, backendAvailability, onLoadModels, onRun, generateOpen, onToggleGenerate, ...common }: CommonProps & {
  schema: Schema;
  config: Config;
  models: Record<string, BackendModel[]>;
  backendAvailability: Record<string, boolean | undefined>;
  onLoadModels: (backendId: string, force?: boolean) => void;
  onRun: (run: SchemaRun) => void;
  generateOpen: boolean;
  onToggleGenerate: () => void;
}) {
  // Everything that changes what the schema actually does; used to detect staleness.
  const signature = JSON.stringify([schema.backend, schema.model, schema.reasoning ?? "off", schema.prompt, schema.grammar]);
  const { favourites, toggleFavourite } = useFavourites(schema.backend);
  // Only restore a stored run when it was produced by the currently selected model.
  const storedRun = schema.run && schema.run.model === schema.model ? schema.run : null;
  const runState = useSchemaRun(common.id, signature, schema.model, storedRun, onRun);

  return <section className="builder schema-builder"><div className="schema-container">
    <div className="schema-title-line">
      <ResourceIdentity id={common.id} onRename={common.onRename} placeholder="schema-id" />
      <button type="button" className={`generate-toggle${generateOpen ? " active" : ""}`} onClick={onToggleGenerate} aria-pressed={generateOpen} title={generateOpen ? "Close the schema generator" : "Generate a schema with an LLM"}><Bot aria-hidden="true" />{generateOpen ? "close generator" : "generate"}</button>
    </div>
    <div className="schema-toolbar">
      <div className="runtime-control">
        <h2>backend</h2>
        <Picker label="Backend" value={schema.backend} options={Object.keys(config.backends)} availability={backendAvailability} onOpen={() => Object.keys(config.backends).forEach((id) => onLoadModels(id, true))} onChange={(value) => { common.onUpdate("backend", value); onLoadModels(value); const fallback = config.backends[value]?.default_model; if (fallback) common.onUpdate("model", fallback); }} />
      </div>
      <div className="runtime-control">
        <h2>model</h2>
        <ModelPicker label="Model" value={schema.model} models={models[schema.backend] ?? []} favourites={favourites} onToggleFavourite={toggleFavourite} onSelect={(value) => common.onUpdate("model", value)} onOpen={() => onLoadModels(schema.backend, true)} />
      </div>
      <div className="runtime-control">
        <h2>reasoning</h2>
        <Picker label="Reasoning" value={schema.reasoning ?? "off"} options={REASONING_LEVELS} onChange={(value) => common.onUpdate("reasoning", value)} />
        {(schema.reasoning ?? "off") !== "off" && <span className="warning-hint" tabIndex={0} aria-describedby="reasoning-warning"><TriangleAlert aria-hidden="true" /><span role="tooltip" id="reasoning-warning" className="warning-tip">Reasoning is on — unless the grammar is written for the thinking template, constrained generation will fail or loop.</span></span>}
      </div>
    </div>
    <MarkdownDescription value={schema.description ?? ""} onCommit={(value) => common.onUpdate("description", value)} />
    <SchemaRunner run={runState} />
    <section className="binding-grid">
      <ResourceCard label="System prompt" field="prompt" value={schema.prompt} onChange={(value) => common.onUpdate("prompt", value)} schemas={config.schemas} currentId={common.id} />
      <ResourceCard label="GBNF grammar" field="grammar" value={schema.grammar} onChange={(value) => common.onUpdate("grammar", value)} schemas={config.schemas} currentId={common.id} />
    </section>
  </div></section>;
}