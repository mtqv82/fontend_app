// API Kiểm kê kho (backend/controllers/stock-count.ctrl.js)
import { API_URL } from "./config.js";

// Mã riêng của cửa sổ này: máy chủ gửi kèm trong sự kiện "stock-counts:changed" để cửa sổ vừa sửa bỏ qua
export const CLIENT_ID = (crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`).slice(0, 64);

async function request(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}/stock-counts${path}`, {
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
    err.data = data;
    throw err;
  }
  return data;
}

export const fetchCounts = () => request("");
export const fetchScope = () => request("/scope");
export const createCount = (data) => request("", { method: "POST", body: data });
export const fetchCount = (id) => request(`/${id}`);
export const updateCount = (id, data) => request(`/${id}`, { method: "PUT", body: data });
export const deleteCount = (id) => request(`/${id}`, { method: "DELETE" });
/** items: [{ id | sku, counted?, note?, row? }] */
export const saveItems = (id, items, { addMissing = false } = {}) =>
  request(`/${id}/items`, { method: "PUT", body: { items, add_missing: addMissing } });
export const addItem = (id, productId) => request(`/${id}/items`, { method: "POST", body: { product_id: productId } });
export const removeItem = (id, itemId) => request(`/${id}/items/${itemId}`, { method: "DELETE" });
/** Đánh dấu / bỏ "Đã bù đơn" cho 1 dòng */
export const settleItem = (id, itemId, settled) => request(`/${id}/items/${itemId}/settle`, { method: "POST", body: { settled } });
export const resnapshot = (id) => request(`/${id}/resnapshot`, { method: "POST" });
/** uncounted: "zero" = dòng chưa nhập số coi là 0, "keep" = để chưa đếm */
export const finishCount = (id, uncounted) => request(`/${id}/finish`, { method: "POST", body: { uncounted } });
export const reopenCount = (id) => request(`/${id}/reopen`, { method: "POST" });
/** Đánh dấu serial đã thấy (found = false: bỏ đánh dấu). itemId: dòng đang xem, serial lạ tính thừa cho dòng này */
export const scanSerials = (id, serials, { itemId = null, found = true } = {}) =>
  request(`/${id}/serials`, { method: "POST", body: { serials, item_id: itemId, found } });
/** Cân bằng kho (phiếu đã chốt): sửa tồn kho + serial theo số đếm của các dòng này */
export const balanceCount = (id, itemIds) => request(`/${id}/balance`, { method: "POST", body: { item_ids: itemIds } });
export const unbalanceCount = (id) => request(`/${id}/unbalance`, { method: "POST" });
