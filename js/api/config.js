// Xác định địa chỉ máy chủ API/Socket.
//
// - Trang được chính backend phục vụ (mở qua cổng API_PORT, vd. mobile.html trên điện thoại):
//   dùng luôn origin của trang -> không bao giờ sai IP.
// - Các trường hợp khác (Electron file://, Live Server :5500, ...): đọc địa chỉ đã lưu
//   trong Cài đặt (localStorage), nếu chưa lưu thì dùng DEFAULT_SERVER_URL.

const STORAGE_KEY = "qv_server_url";
const API_PORT = "3456";
export const DEFAULT_SERVER_URL = `http://192.168.1.186:${API_PORT}`;

export const IS_SERVED_BY_BACKEND =
  /^https?:$/.test(window.location.protocol) &&
  window.location.port === API_PORT;

export function normalizeServerUrl(input) {
  let url = String(input || "").trim();
  if (!url) return "";
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  try {
    const u = new URL(url);
    if (!u.port) u.port = API_PORT;
    return u.origin;
  } catch {
    return "";
  }
}

export function getSavedServerUrl() {
  try {
    return normalizeServerUrl(localStorage.getItem(STORAGE_KEY));
  } catch {
    return "";
  }
}

/** Lưu địa chỉ máy chủ cho máy này. Truyền rỗng để quay về mặc định. */
export function saveServerUrl(input) {
  const url = normalizeServerUrl(input);
  if (url) localStorage.setItem(STORAGE_KEY, url);
  else localStorage.removeItem(STORAGE_KEY);
  return url;
}

// 1. URL gốc để gọi ảnh & socket
export const BASE_URL = IS_SERVED_BY_BACKEND
  ? window.location.origin
  : getSavedServerUrl() || DEFAULT_SERVER_URL;

// 2. URL gọi dữ liệu
export const API_URL = `${BASE_URL}/api`;
