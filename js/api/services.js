// API Dịch vụ + Phiếu nhận máy sửa (backend/controllers/service.ctrl.js, repair.ctrl.js)
import { API_URL } from "./config.js";
import { CLIENT_ID } from "./stock-counts.js";

export { CLIENT_ID };
/** Mã dịch vụ tự nhập ở Bán hàng (không có trong danh sách) */
export const CUSTOM_CODE = "DV-KHAC";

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

// ---- Danh sách dịch vụ ----
/** all = cả dịch vụ đã ngừng làm */
export const fetchServices = (all = false) => request(`/services${all ? "?all=1" : ""}`);
export const createService = (data) => request("/services", { method: "POST", body: data });
export const updateService = (id, data) => request(`/services/${id}`, { method: "PUT", body: data });
export const deleteService = (id) => request(`/services/${id}`, { method: "DELETE" });
export const fetchServiceReport = (from, to) => request(`/services/report?from=${from}&to=${to}`);

// ---- Phiếu nhận máy sửa ----
/** status: open | closed | late | all | RECEIVED | REPAIRING | DONE | RETURNED | CANCELLED */
export const fetchRepairs = (status = "open", q = "") =>
  request(`/repairs?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`);
export const fetchRepair = (id) => request(`/repairs/${id}`);
export const createRepair = (data) => request("/repairs", { method: "POST", body: data });
export const updateRepair = (id, data) => request(`/repairs/${id}`, { method: "PUT", body: data });
export const deleteRepair = (id) => request(`/repairs/${id}`, { method: "DELETE" });
