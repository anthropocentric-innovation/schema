/**
 * Reads a server-sent event stream, invoking the callback for every `data:`
 * payload; resolves when the stream ends. Payload filtering (e.g. `[DONE]`)
 * belongs to the caller.
 */
export async function readSse(response: Response, onPayload: (payload: string) => void): Promise<void> {
  if (!response.body) throw new Error("The response stream was empty.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const consume = (line: string) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("data:")) onPayload(trimmed.slice(5).trim());
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    lines.forEach(consume);
  }
  if (buffer.trim()) consume(buffer);
}