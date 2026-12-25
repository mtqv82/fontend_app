import { API_URL } from "./config.js";

// Gọi API, lỗi thì ném Error với thông báo tiếng Việt từ máy chủ
async function request(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Mất kết nối tới máy chủ");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Lỗi máy chủ (${res.status})`);
  return data;
}

const qs = (params) => {
  const p = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return p.length ? "?" + new URLSearchParams(p).toString() : "";
};

export const fetchPurchases = (filters = {}) => request(`/purchases${qs(filters)}`);
export const fetchPurchaseDetail = (id) => request(`/purchases/${id}`);
export const createPurchase = (data) => request("/purchases", { method: "POST", body: data });
export const updatePurchase = (id, data) => request(`/purchases/${id}`, { method: "PUT", body: data });
export const payPurchase = (id, data) => request(`/purchases/${id}/pay`, { method: "POST", body: data });
export const paySupplier = (id, data) => request(`/suppliers/${id}/pay`, { method: "POST", body: data });
export const cancelPurchase = (id) => request(`/purchases/${id}/cancel`, { method: "POST" });
export const fetchStockMovements = (filters = {}) => request(`/purchases/stock-movements${qs(filters)}`);

export const fetchSellers = () => request("/purchases/sellers");
export const fetchSuppliers =() => request("/suppliers");
export const addSupplier = (data) => request("/suppliers", { method: "POST", body: data });
export const updateSupplierField = (id, field, value) =>
  request(`/suppliers/${id}/field`, { method: "PUT", body: { field, value } });
export const deleteSupplier = (id) => request(`/suppliers/${id}`, { method: "DELETE" });
