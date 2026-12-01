import { io } from "https://cdn.socket.io/4.7.5/socket.io.esm.min.js";
import { API_URL, BASE_URL } from "./config.js";

const warrantySocket = io(BASE_URL);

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
  formData.append("image", file);
  formData.append("ticket_code", ticketCode);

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

  warrantySocket.on("warranty-updated", handleUpdated);
  warrantySocket.on("new-warranty-image", handleNewImage);

  return () => {
    warrantySocket.off("warranty-updated", handleUpdated);
    warrantySocket.off("new-warranty-image", handleNewImage);
  };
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