// Gọi máy chủ cho app kỹ thuật trên điện thoại.
import { API_URL } from "../api/config.js";
import { getSocket } from "../api/socket.js";

async function errorOf(res, fallback) {
  const data = await res.json().catch(() => ({}));
  return new Error(data.error || fallback);
}

export async function fetchWarrantiesAPI() {
  const res = await fetch(`${API_URL}/warranties`);
  if (!res.ok) throw await errorOf(res, "Mất kết nối tới máy tính");
  return res.json();
}

export async function getWarrantyByIdAPI(id) {
  const res = await fetch(`${API_URL}/warranties/${id}`);
  if (!res.ok) throw await errorOf(res, res.status === 404 ? "Phiếu không còn trên máy tính" : "Không tải được phiếu");
  return res.json();
}

/** Lưu thông tin kỹ thuật + trạng thái. Trả về phiếu sau khi lưu. */
export async function updateTicketAPI(id, payload) {
  const res = await fetch(`${API_URL}/warranties/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await errorOf(res, "Không lưu được phiếu");
  const data = await res.json().catch(() => ({}));
  return data.data || null;
}

/** Gửi 1 ảnh. Trả về tên file máy chủ đã lưu. */
export async function uploadImageAPI(ticketCode, file) {
  const formData = new FormData();
  // ticket_code phải đứng TRƯỚC ảnh: máy chủ đặt tên file theo mã phiếu ngay khi nhận ảnh
  formData.append("ticket_code", ticketCode);
  formData.append("image", file, file.name || "anh.jpg");
  const res = await fetch(`${API_URL}/warranties/upload-image`, { method: "POST", body: formData });
  if (!res.ok) throw await errorOf(res, "Lỗi gửi ảnh");
  const data = await res.json().catch(() => ({}));
  return data.fileName || "";
}

/**
 * Nghe thay đổi tức thời từ máy tính.
 * handlers: { onTicket(ticket), onImage({ ticket_code, fileName }), onConnection(state: "on" | "off" | "wait") }
 */
export function subscribeWarrantyEvents({ onTicket, onImage, onConnection }) {
  onConnection?.("wait");
  getSocket()
    .then((socket) => {
      const on = () => onConnection?.("on");
      const off = () => onConnection?.("off");
      socket.on("connect", on);
      socket.on("disconnect", off);
      socket.on("connect_error", off);
      socket.on("update-warranty-info", (t) => t?.ticket_code && onTicket?.(t));
      socket.on("new-warranty-image", (d) => {
        if (!d?.ticket_code || !d.image_url) return;
        onImage?.({ ticket_code: d.ticket_code, fileName: String(d.image_url).split("/").pop() });
      });
      if (socket.connected) on();
    })
    .catch(() => onConnection?.("off"));
}
