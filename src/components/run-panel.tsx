import { Check, Play } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { prettyJson } from "../lib/format";
import { readSse } from "../lib/sse";
import { type SchemaRun } from "../types";

type RunState = ReturnType<typeof useSchemaRun>;

/**
 * Owns everything about testing a schema against the live model: the input text,
 * the request lifecycle (with abort), the reply, timing/tokens, and the persisted
 * last run. Re-seeds from the stored run when a different schema is opened.
 */
export function useSchemaRun(schemaId: string, signature: string, schemaModel: string, initial: SchemaRun | null, save: (run: SchemaRun) => void) {
  const [input, setInput] = useState(prettyJson(initial?.input ?? ""));
  const [status, setStatus] = useState<"idle" | "running" | "done" | "error">(initial?.output ? "done" : "idle");
  const [output, setOutput] = useState(initial?.output ?? "");
  const [error, setError] = useState("");
  const [ranAt, setRanAt] = useState(initial && initial.signature === signature ? signature : "");
  const [meta, setMeta] = useState<{ ms: number; tps: number } | null>(initial ? { ms: initial.ms, tps: initial.tps } : null);
  const [stream, setStreamState] = useState(() => localStorage.getItem("schema-run-stream") === "true");
  const pending = useRef<AbortController | null>(null);
  const initialRef = useRef(initial);
  initialRef.current = initial;

  const setStream = (value: boolean) => {
    setStreamState(value);
    localStorage.setItem("schema-run-stream", String(value));
  };

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    const restored = initialRef.current;
    setInput(prettyJson(restored?.input ?? ""));
    setStatus(restored?.output ? "done" : "idle");
    setOutput(restored?.output ?? "");
    setRanAt(restored && restored.signature === signature ? signature : "");
    setError("");
    setMeta(restored ? { ms: restored.ms, tps: restored.tps } : null);
    // Re-seed when the opened schema changes.
  }, [schemaId]);

  const run = () => {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    const started = performance.now();
    setStatus("running"); setError(""); setOutput(""); setMeta(null);
    const fail = (cause: Error) => { if (cause.name === "AbortError") return; setError(cause.message ?? "Run failed."); setStatus("error"); };
    const finish = (text: string, tokens: number) => {
      const ms = performance.now() - started;
      const tps = ms > 0 ? tokens / (ms / 1000) : 0;
      setMeta({ ms, tps });
      setOutput(text); setRanAt(signature); setStatus("done");
      save({ input, output: text, model: schemaModel, ms, tps, signature });
    };
    const body = JSON.stringify({ model: schemaId, messages: [{ role: "user", content: input }], stream, ...(stream ? { stream_options: { include_usage: true } } : {}) });
    fetch("/v1/chat/completions", { method: "POST", signal: request.signal, headers: { "Content-Type": "application/json" }, body })
      .then(async (response) => {
        if (!response.ok) {
          const failure = await response.json().catch(() => null);
          throw new Error(failure?.error?.message ?? `Request failed (${response.status}).`);
        }
        if (!stream) {
          const reply = await response.json();
          const text = reply.choices?.[0]?.message?.content;
          if (typeof text !== "string") throw new Error("The model returned no text.");
          finish(text, reply.usage?.completion_tokens ?? 0);
          return;
        }
        let text = "";
        let tokens = 0;
        await readSse(response, (payload) => {
          if (!payload || payload === "[DONE]") return;
          const chunk = JSON.parse(payload);
          if (chunk.error) throw new Error(chunk.error.message ?? "The upstream server failed.");
          const delta = chunk.choices?.[0]?.delta?.content;
          if (typeof delta === "string") { text += delta; setOutput(text); }
          if (typeof chunk.usage?.completion_tokens === "number") tokens = chunk.usage.completion_tokens;
        });
        finish(text, tokens);
      })
      .catch((cause: Error) => fail(cause));
  };

  // The stored reply no longer matches the current schema definition.
  const stale = status === "done" && ranAt !== signature;
  return { input, setInput, status, output, error, stale, meta, run, stream, setStream };
}

/**
 * The "example" panel: a fixed-height, two-column input/output tester with a run
 * button, an optional streaming mode that shows tokens as they arrive, and a
 * post-run stats line (JSON validity, tokens/s, duration).
 */
export function SchemaRunner({ run: runState }: { run: RunState }) {
  const { input, setInput, status, output, error, stale, meta, run, stream, setStream } = runState;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const outputRef = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [input]);
  // Keep the newest streamed tokens in view while a run is live.
  useEffect(() => {
    if (status === "running" && stream) outputRef.current?.scrollIntoView({ block: "end" });
  }, [output, status, stream]);

  const bodyClass = `run-out mono${status === "error" ? " error" : ""}${status === "idle" || (status === "running" && !output) ? " note" : ""}`;
  let jsonValid = false;
  try { JSON.parse(output); jsonValid = true; } catch { jsonValid = false; }

  return <section className="schema-runner">
    <div className="run-header">
      <h2>example</h2>
      <div className="run-actions">
        <button className={`run-toggle${stream ? " on" : ""}`} onClick={() => setStream(!stream)} aria-pressed={stream} title="Stream the reply token by token instead of waiting for the full answer"><span className="run-toggle-dot" aria-hidden="true" />stream</button>
        <button className="run-test" onClick={run} disabled={status === "running" || !input.trim()}><Play aria-hidden="true" /><span>{status === "running" ? "testing…" : "run example"}</span></button>
      </div>
    </div>
    <div className="run-columns">
      <div className="run-column">
        <span className="run-label">input</span>
        <textarea
          ref={inputRef}
          className="run-input mono"
          value={input}
          rows={1}
          placeholder="Send a message to this schema…"
          onChange={(event) => setInput(event.target.value)}
          onBlur={(event) => setInput(prettyJson(event.target.value))}
          onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); if (input.trim() && status !== "running") run(); } }}
        />
      </div>
      <div className="run-column">
        <span className="run-label">output{stale && <em className="run-note">out of date</em>}</span>
        <pre ref={outputRef} className={bodyClass}>{status === "running" ? (output || "…") : status === "error" ? error : status === "done" ? (prettyJson(output) || "(empty reply)") : "Test the schema to see a reply."}</pre>
      </div>
    </div>
    {status === "done" && meta && <div className="run-meta">
      {jsonValid && <span className="run-meta-ok"><Check aria-hidden="true" />valid json</span>}
      <span>{meta.tps.toFixed(1)} tok/s</span>
      <span>{(meta.ms / 1000).toFixed(2)}s</span>
    </div>}
  </section>;
}