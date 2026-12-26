import { API_URL, BASE_URL, withAuth } from "./config.js";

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
export const getGeminiModels = () => call("/models?provider=gemini");

/**
 * POST rồi đọc trả lời dạng stream (text/event-stream, mỗi sự kiện "data: {json}").
 * onEvent({t:"text"|"tool"|"note"|"switch"|"reset"|"done"|"error", ...})
 */
export async function streamSse(path, body, onEvent, signal) {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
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

/** Gửi hội thoại Trợ lý AI, nhận trả lời dạng stream. messages: [{ role, content, images?: [tên ảnh] }] */
export const streamChat = (messages, onEvent, signal) => streamSse("/ai/chat", { messages }, onEvent, signal);

// ---------- Ảnh gửi kèm + Fanpage Facebook ----------
/** Tải ảnh (Blob JPEG đã thu nhỏ) lên máy chủ -> [tên ảnh] */
export async function uploadAiImages(blobs) {
  const fd = new FormData();
  blobs.forEach((b, i) => fd.append("images", b, `anh-${i + 1}.jpg`));
  const res = await fetch(`${API_URL}/ai/images`, { method: "POST", body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Không tải được ảnh (${res.status})`);
  return data.names || [];
}
export const deleteAiImages = (names) => call("/images", { method: "DELETE", body: JSON.stringify({ names }) });
export const aiImageUrl = (name) => withAuth(`${BASE_URL}/uploads/ai-posts/${encodeURIComponent(name)}`);

export const getFb = () => call("/fb");
export const connectFb = (body) => call("/fb/connect", { method: "POST", body: JSON.stringify(body) });
export const selectFbPage = (page_id) => call("/fb/select", { method: "POST", body: JSON.stringify({ page_id }) });
export const disconnectFb = () => call("/fb/disconnect", { method: "POST", body: "{}" });
export const saveFbTemplate = (template) => call("/fb/template", { method: "PUT", body: JSON.stringify({ template }) });
export const saveFbTemplates = (templates, use) => call("/fb/templates", { method: "PUT", body: JSON.stringify({ templates, use }) });
export const postFb = (message, images) => call("/fb/post", { method: "POST", body: JSON.stringify({ message, images }) });
