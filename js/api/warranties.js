import { API_URL } from "./config.js";
import { onSocketEvents } from "./socket.js";

export async function fetchWarranties() {
  try {
    const res = await fetch(`${API_URL}/warranties`);
    if (!res.ok) throw new Error("Lỗi tải danh sách bảo hành");
    return await res.json();
  } catch (error) {
    console.error(error);
    return [];
  }
}

export async function getWarrantyById(id) {
  try {
    const res = await fetch(`${API_URL}/warranties/${id}`);
    if (!res.ok) throw new Error("Lỗi tải chi tiết phiếu bảo hành");
    return await res.json();
  } catch (error) {
    console.error(error);
    return null;
  }
}

export async function createWarranty(data) {
  try {
    const res = await fetch(`${API_URL}/warranties`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    return await res.json();
  } catch (error) {
    console.error(error);
    throw error;
  }
}

export async function updateWarranty(id, data) {
  try {
    const res = await fetch(`${API_URL}/warranties/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error("Lỗi cập nhật thông tin phiếu bảo hành");
    return await res.json();
  } catch (error) {
    console.error(error);
    throw error;
  }
}

export async function updateWarrantyStatus(id, status) {
  try {
    const res = await fetch(`${API_URL}/warranties/${id}/status`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    return await res.json();
  } catch (error) {
    console.error(error);
    return false;
  }
}

export async function uploadWarrantyImage(ticketCode, file) {
  const formData = new FormData();
  // ticket_code phải đứng TRƯỚC ảnh: máy chủ đặt tên file theo mã phiếu ngay khi nhận ảnh (sai thứ tự -> tên "UNK")
  formData.append("ticket_code", ticketCode);
  formData.append("image", file);

  const res = await fetch(`${API_URL}/warranties/upload-image`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) throw new Error("Lỗi tải ảnh phiếu bảo hành");
  return await res.json();
}

export function subscribeWarrantyEvents(onUpdate) {
  const handleUpdated = (payload) => onUpdate("warranty-updated", payload);
  const handleNewImage = (payload) => onUpdate("new-warranty-image", payload);

  return onSocketEvents({
    "warranty-updated": handleUpdated,
    "new-warranty-image": handleNewImage,
  });
}

export async function getSettings() {
  try {
    const res = await fetch(`${API_URL}/settings`, { method: "GET" });
    return await res.json();
  } catch (error) {
    console.error(error);
    return false;
  }
}

export async function updateSettings(data) {
  try {
    const res = await fetch(`${API_URL}/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    return await res.json();
  } catch (error) {
    console.error(error);
    return false;
  }
}
/** Tra cứu hạn bảo hành hàng đã bán theo serial / SĐT / mã HĐ */
export async function lookupWarranty(q) {
  const res = await fetch(`${API_URL}/warranties/lookup?q=${encodeURIComponent(q)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Lỗi tra cứu bảo hành");
  return data.items || [];
}

export async function deleteWarranty(id) {
  const res = await fetch(`${API_URL}/warranties/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error("Lỗi xóa phiếu bảo hành");
  return await res.json();
}
