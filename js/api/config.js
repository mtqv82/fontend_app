// Xác định địa chỉ máy chủ API/Socket.
//
// - Trang được chính backend phục vụ (mở qua cổng API_PORT, vd. mobile.html trên điện thoại):
//   dùng luôn origin của trang -> không bao giờ sai IP.
// - Các trường hợp khác (Electron file://, Live Server :5500, ...): đọc địa chỉ đã lưu
//   trong Cài đặt (localStorage), nếu chưa lưu thì dùng DEFAULT_SERVER_URL.

const STORAGE_KEY = "qv_server_url";
const API_PORT = "3456";
export const DEFAULT_SERVER_URL = `http://192.168.1.2:${API_PORT}`;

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

// ================== XÁC THỰC ==================
// PC: mã kết nối (pc_key) nhập trong Cài đặt. Mobile: token nhận được sau khi nhập PIN.
// Máy chủ (127.0.0.1) không cần mã.
const AUTH_KEY = "qv_auth";
export const AUTH_HEADER = "X-QV-Auth";

export function getAuthCredential() {
  try {
    return localStorage.getItem(AUTH_KEY) || "";
  } catch {
    return "";
  }
}

export function saveAuthCredential(value) {
  const v = String(value || "").trim();
  if (v) localStorage.setItem(AUTH_KEY, v);
  else localStorage.removeItem(AUTH_KEY);
}

// ================== MÃ RIÊNG TỪNG MÁY (xem js/api/device.js) ==================
export const VERSION_HEADER = "X-QV-Version";
const DEVICE_KEY = "qv_device";
/** Mã riêng của máy dạng "d1." + 64 ký tự; mã chung (pc_key) thì không */
export const isDeviceToken = (v) => /^d1\.[0-9a-f]{64}$/.test(String(v || ""));
/** Phiên bản giao diện máy này (main.js tính rồi gửi qua ?v=), tên máy (?host=) */
const query = new URLSearchParams(window.location.search);
export const APP_VERSION = /^[0-9a-f]{6,20}$/.test(query.get("v") || "") ? query.get("v") : "";
export const HOST_NAME = (query.get("host") || "").slice(0, 60);

/** { uid, token } của máy này, null nếu chưa có */
export function getDevice() {
  try {
    const d = JSON.parse(localStorage.getItem(DEVICE_KEY) || "null");
    return d?.uid && isDeviceToken(d.token) ? d : null;
  } catch {
    return null;
  }
}
export function saveDevice(d) {
  if (d) localStorage.setItem(DEVICE_KEY, JSON.stringify({ uid: d.uid, token: d.token }));
  else localStorage.removeItem(DEVICE_KEY);
}

/** Link ảnh /uploads cho thẻ <img> (không gửi được header): gắn mã kết nối vào ?qv_auth= */
export function withAuth(url) {
  const cred = getAuthCredential();
  if (!cred || !String(url).startsWith(BASE_URL)) return url;
  return `${url}${String(url).includes("?") ? "&" : "?"}qv_auth=${encodeURIComponent(cred)}`;
}

// Câu lỗi máy chủ trả về gần nhất (vd "Mã SKU này đã bị trùng"): showCustomAlert(…, "error") tự ghép vào
// thay cho câu chung chung "Có lỗi xảy ra…" ở những chỗ chưa hiện lỗi của máy chủ.
let lastServerError = null; // { msg, at }
export function takeServerError(maxAgeMs = 5000) {
  const e = lastServerError;
  lastServerError = null;
  return e && Date.now() - e.at <= maxAgeMs ? e.msg : "";
}
async function rememberServerError(res) {
  try {
    const data = await res.clone().json();
    const msg = String(data?.error || data?.message || "").trim();
    if (msg) lastServerError = { msg, at: Date.now() };
  } catch {
    /* không phải JSON */
  }
}

// Tự gắn header xác thực cho mọi request gửi tới máy chủ, không phải sửa từng file API.
// Khi máy chủ trả 401 -> phát sự kiện "qv-auth-required" để giao diện hỏi mã.
if (!window.__qvFetchPatched) {
  window.__qvFetchPatched = true;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input?.url || "";
    const toServer = url.startsWith(`${BASE_URL}/api`);
    if (toServer) {
      const cred = getAuthCredential();
      if (cred || APP_VERSION) {
        const headers = new Headers(
          init.headers ||
            (input instanceof Request ? input.headers : undefined),
        );
        if (cred && !headers.has(AUTH_HEADER)) headers.set(AUTH_HEADER, cred);
        if (APP_VERSION) headers.set(VERSION_HEADER, APP_VERSION);
        init = { ...init, headers };
      }
    }
    let res;
    try {
      res = await nativeFetch(input, init);
    } catch (err) {
      if (toServer) lastServerError = { msg: "Không kết nối được máy chủ.", at: Date.now() };
      throw err;
    }
    if (toServer && res.status === 401 && !url.includes("/api/auth/")) {
      window.dispatchEvent(new CustomEvent("qv-auth-required"));
    }
    if (toServer && res.status >= 400 && res.status !== 401) await rememberServerError(res);
    // Máy bị chặn / chờ duyệt (403): báo cho màn hình đang mở (điện thoại hiện thông báo bị chặn)
    if (toServer && res.status === 403) {
      res.clone().json().then((d) => {
        if (/^DEVICE_/.test(d?.code || "")) window.dispatchEvent(new CustomEvent("qv-device-state", { detail: d.code }));
      }).catch(() => {});
    }
    // Thao tác ghi thành công -> lỗi cũ không còn liên quan
    else if (toServer && res.ok && (init.method || "GET").toUpperCase() !== "GET") lastServerError = null;
    return res;
  };
}
