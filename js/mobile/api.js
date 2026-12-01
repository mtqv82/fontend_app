import { io } from "https://cdn.socket.io/4.7.5/socket.io.esm.min.js";

const BASE_URL = "http://192.168.1.186:3456";
const API_URL = `${BASE_URL}/api`;
const mobileSocket = io(BASE_URL);

export async function fetchWarrantiesAPI() {
  const res = await fetch(`${API_URL}/warranties`);
  if (!res.ok) throw new Error("Mất kết nối tới PC");
  return res.json();
}

export async function updateTextAPI(id, payload) {
  const res = await fetch(`${API_URL}/warranties/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error("Lỗi Backend:", errText);
    throw new Error("Lỗi API: PC chưa hỗ trợ lưu Note/Text!");
  }
  return res;
}

export async function uploadImageAPI(ticketCode, file) {
  const formData = new FormData();
  formData.append("image", file);
  formData.append("ticket_code", ticketCode);

  const res = await fetch(`${API_URL}/warranties/upload-image`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) throw new Error("Lỗi tải ảnh");
  return res;
}

export async function getWarrantyByIdAPI(id) {
  const res = await fetch(`${API_URL}/warranties/${id}`);
  if (!res.ok) throw new Error("Không thể tải thông tin chi tiết");
  return res.json();
}

export function subscribeMobileWarrantyEvents(onEvent) {
  const handleCreated = (payload) => onEvent("warranty-created", payload);
  const handleUpdated = (payload) => onEvent("warranty-updated", payload);
  const handleNewImage = (payload) => onEvent("new-warranty-image", payload);

  mobileSocket.on("warranty-created", handleCreated);
  mobileSocket.on("warranty-updated", handleUpdated);
  mobileSocket.on("new-warranty-image", handleNewImage);

  return () => {
    mobileSocket.off("warranty-created", handleCreated);
    mobileSocket.off("warranty-updated", handleUpdated);
    mobileSocket.off("new-warranty-image", handleNewImage);
  };
}