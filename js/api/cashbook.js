// API Sổ quỹ thu chi (backend/controllers/cashbook.ctrl.js)
import { API_URL } from "./config.js";
import { CLIENT_ID } from "./stock-counts.js";

async function request(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: { "X-QV-Client": CLIENT_ID, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Mất kết nối tới máy chủ");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Lỗi máy chủ (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const qs = (o) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");

/** fund: ALL | CASH | BANK; dir: ALL | IN | OUT */
export const fetchCashbook = ({ from, to, fund, dir, q }) => request(`/cashbook?${qs({ from, to, fund, dir, q })}`);
export const fetchCashReport = (from, to) => request(`/cashbook/report?${qs({ from, to })}`);
export const createCashEntry = (data) => request("/cashbook", { method: "POST", body: data });
export const updateCashEntry = (id, data) => request(`/cashbook/${id}`, { method: "PUT", body: data });
export const deleteCashEntry = (id) => request(`/cashbook/${id}`, { method: "DELETE" });
export const transferFund = (data) => request("/cashbook/transfer", { method: "POST", body: data });
export const countFund = (data) => request("/cashbook/count", { method: "POST", body: data });
