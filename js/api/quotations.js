import { API_URL } from "./config.js";

async function call(path, opts = {}) {
  const res = await fetch(`${API_URL}/quotations${path}`, {
    ...opts,
    headers: opts.body ? { "Content-Type": "application/json" } : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Lỗi máy chủ báo giá");
  return data;
}

export const fetchQuotations = (q = "") => call(q ? `?q=${encodeURIComponent(q)}` : "");
export const getQuotation = (id) => call(`/${id}`);
export const createQuotation = (data) => call("", { method: "POST", body: JSON.stringify(data) });
export const updateQuotation = (id, data) => call(`/${id}`, { method: "PUT", body: JSON.stringify(data) });
export const deleteQuotation = (id) => call(`/${id}`, { method: "DELETE" });
