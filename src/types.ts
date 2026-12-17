export type Backend = { url: string; api_key_env?: string; default_model?: string };
export type ReasoningLevel = "off" | "low" | "medium" | "high";
export type SchemaRun = { input: string; output: string; model: string; ms: number; tps: number; signature: string };
/** The two editable text fields a schema carries inline (system prompt, GBNF grammar). */
export type SchemaField = "prompt" | "grammar";
export type Schema = { description?: string; backend: string; model: string; prompt: string; grammar: string; reasoning?: ReasoningLevel; run?: SchemaRun };
/** A schema draft produced by the generator: the three editable schema fields. */
export type SchemaDraft = { description: string; prompt: string; grammar: string };
export type Config = { backends: Record<string, Backend>; schemas: Record<string, Schema> };
export type Kind = "schemas" | "backends";
export type BackendModel = { id: string; status: string };
export type UpdateValue = string | boolean;

/** Props every builder screen shares: which record is open and how to edit it. */
export type CommonProps = { id: string; onRename: (id: string) => boolean; onUpdate: (field: string, value: UpdateValue) => void };

export const kindLabels: Record<Kind, string> = {
  schemas: "Schemas",
  backends: "Backends",
};