import { API_URL } from "./config.js";
import { streamSse } from "./ai.js";

async function call(path, opts = {}) {
  const res = await fetch(`${API_URL}/news${path}`, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Lỗi máy chủ (${res.status})`);
  return data;
}

export const getNewsStatus = (fresh = false) => call(`/status${fresh ? "?fresh=1" : ""}`);
export const getNewsHistory = () => call("/history");
export const getNewsItem = (id) => call(`/history/${encodeURIComponent(id)}`);
export const deleteNewsItem = (id) => call(`/history/${encodeURIComponent(id)}`, { method: "DELETE" });

/** Phân tích mới { kind, ...input } hoặc hỏi thêm { id, question }; trả lời stream như Trợ lý AI */
export const runNews = (body, onEvent, signal) => streamSse("/news/run", body, onEvent, signal);
