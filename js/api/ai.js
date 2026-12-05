import { API_URL } from "./config.js";

async function call(path, opts = {}) {
  const res = await fetch(`${API_URL}/ai${path}`, {
    ...opts,
    headers: opts.body ? { "Content-Type": "application/json" } : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Lỗi máy chủ AI");
  return data;
}

export const getAiConfig = () => call("/config");
export const saveAiConfig = (data) => call("/config", { method: "PUT", body: JSON.stringify(data) });
export const testAi = (provider) => call("/test", { method: "POST", body: JSON.stringify({ provider }) });
export const getOpenAiModels = () => call("/models");

/**
 * Gửi hội thoại, nhận trả lời dạng stream.
 * onEvent({t:"text"|"tool"|"note"|"done"|"error", ...})
 */
export async function streamChat(messages, onEvent, signal) {
  const res = await fetch(`${API_URL}/ai/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Lỗi máy chủ (${res.status})`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const line = chunk.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      try {
        onEvent(JSON.parse(line.slice(6)));
      } catch {
        /* bỏ qua dòng hỏng */
      }
    }
  }
}
