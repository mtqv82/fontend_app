// MÃ RIÊNG CỦA MÁY NÀY (máy chủ: backend/services/devices.js)
// Lần đầu mở app (hoặc vừa nhập mã kết nối chung): tự tạo mã riêng rồi xin kết nối.
// - Kèm mã chung (máy cũ đã có sẵn / vừa nhập) hoặc đây là máy chủ -> được duyệt ngay.
// - Không có -> chờ duyệt trong Cài đặt → Thiết bị (app-lock.js hiện màn chờ và tự hỏi lại).
// Máy chủ chưa cập nhật (không có /api/auth/register): giữ mã chung như cũ.
import {
  API_URL,
  IS_SERVED_BY_BACKEND,
  HOST_NAME,
  getAuthCredential,
  saveAuthCredential,
  getDevice,
  saveDevice,
  isDeviceToken,
} from "./config.js";

const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const newUid = () => (crypto.randomUUID ? crypto.randomUUID() : hex(16));

/**
 * Đảm bảo máy có mã riêng.
 * @param {{ force?: boolean }} opt force: xin lại bằng mã đang có (máy chủ đã xóa máy này)
 * @returns {Promise<"ready"|"approved"|"pending"|"blocked"|"legacy"|"offline"|"error">}
 */
export async function ensureDevice({ force = false } = {}) {
  if (IS_SERVED_BY_BACKEND) return "legacy"; // điện thoại: đăng nhập bằng PIN (mobile/auth.js)
  const cred = getAuthCredential();
  let dev = getDevice();
  if (dev && cred === dev.token && !force) return "ready";
  const shared = cred && !isDeviceToken(cred) ? cred : "";
  if (!dev) dev = { uid: newUid(), token: `d1.${hex(32)}` };
  let res;
  try {
    res = await fetch(`${API_URL}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device_uid: dev.uid, token: dev.token, name: HOST_NAME, shared_key: shared }),
    });
  } catch {
    return "offline";
  }
  if (res.status === 404) return "legacy";
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return "error";
  saveDevice(dev);
  saveAuthCredential(dev.token);
  return data.status;
}

/** Trạng thái máy này trên máy chủ: { status: approved|pending|blocked|none, name } */
export async function deviceStatus() {
  try {
    const res = await fetch(`${API_URL}/auth/me`);
    return await res.json();
  } catch {
    return { status: "offline" };
  }
}
