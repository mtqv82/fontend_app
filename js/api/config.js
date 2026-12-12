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

// ================== HTTPS NỘI BỘ ==================
// Máy chủ nghe cả http và https trên cùng cổng. App máy tính (file://) đang dùng http:// thì thử https://
// cùng địa chỉ: được thì lưu lại + tải lại trang (từ đó mọi dữ liệu đi qua kênh mã hóa).
// Chứng chỉ tự ký được main.js ghi nhớ lần đầu (giống SSH). Mỗi phiên thử tối đa 1 lần (trừ khi máy chủ đòi).
export const IS_HTTPS = BASE_URL.startsWith("https://");
const HTTPS_TRY_KEY = "qv_https_try";
export async function tryUpgradeHttps({ force = false } = {}) {
  if (IS_SERVED_BY_BACKEND || IS_HTTPS || window.location.protocol !== "file:") return false;
  try {
    const last = Number(sessionStorage.getItem(HTTPS_TRY_KEY) || 0);
    if (last && (!force || Date.now() - last < 15000)) return false;
    sessionStorage.setItem(HTTPS_TRY_KEY, String(Date.now()));
  } catch { /* không có sessionStorage */ }
  const target = BASE_URL.replace(/^http:/, "https:");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const r = await fetch(`${target}/api/auth/info`, { signal: ctl.signal, cache: "no-store" });
    // Có phản hồi (kể cả 403 vì máy này không phải máy chủ) = kênh https chạy được
    if (r.status >= 500) return false;
    saveServerUrl(target);
    window.location.reload();
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
if (!IS_HTTPS && window.location.protocol === "file:") setTimeout(() => tryUpgradeHttps(), 300);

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

// Máy chủ nghi tạo trùng (backend/middlewares/dup-guard.js): hỏi người dùng, "Vẫn tạo" thì gửi lại kèm X-QV-Force-Dup.
// Làm chung ở đây nên mọi trang (bán hàng, báo giá, sửa chữa, bảo hành, nhập hàng, sổ quỹ, sản phẩm, khách) đều có.
export const FORCE_DUP_HEADER = "X-QV-Force-Dup";
async function askDuplicate(d) {
  const list = (d.matches || []).slice(0, 5).map((m) => `• ${m.label}${m.at_text ? ` (${m.at_text})` : ""}`).join("\n");
  const { showConfirm } = await import("../alert.js");
  return showConfirm({
    title: `Có thể trùng ${d.kind || "đơn"}`,
    message: `${d.error}${list ? `\n\n${list}` : ""}\n\nVẫn tạo mới?`,
    confirmText: "Vẫn tạo",
    cancelText: "Không tạo",
    type: "danger",
  });
}

// KHÔNG GHI ĐÈ ÂM THẦM (backend/middlewares/stale-guard.js): nhớ updated_at của từng đơn lúc tải về,
// khi lưu (PUT /api/<loại>/<id>) gửi kèm X-QV-Base. Máy khác đã sửa trước -> máy chủ trả 409 STALE -> hỏi có lưu đè không.
const LOCKABLE = /^\/api\/(products|quotations|services|repairs|cashbook|warranties)(?:\/(\d+))?(\/[^?]*)?(?:\?|$)/;
const versions = new Map(); // "loại:id" -> updated_at
function rememberVersions(seg, data, depth = 0) {
  if (!data || typeof data !== "object" || depth > 3) return;
  if (Array.isArray(data)) {
    for (const x of data) rememberVersions(seg, x, depth + 1);
    return;
  }
  if ((typeof data.id === "number" || /^\d+$/.test(data.id || "")) && typeof data.updated_at === "string") {
    versions.set(`${seg}:${data.id}`, data.updated_at);
  }
  if (depth < 2) for (const v of Object.values(data)) if (v && typeof v === "object") rememberVersions(seg, v, depth + 1);
}
async function askOverwrite(d) {
  const { showConfirm } = await import("../alert.js");
  return showConfirm({
    title: "Đơn vừa bị máy khác sửa",
    message: `${d.error}\n\nChọn "Không lưu" rồi mở lại đơn để xem bản mới (an toàn hơn).`,
    confirmText: "Vẫn lưu đè",
    cancelText: "Không lưu",
    type: "danger",
  });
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
    const method = (init.method || (input instanceof Request ? input.method : "GET") || "GET").toUpperCase();
    const lock = toServer ? url.slice(BASE_URL.length).match(LOCKABLE) : null;
    const vKey = lock && lock[2] ? `${lock[1]}:${lock[2]}` : null;
    if (vKey && method === "PUT" && !lock[3] && versions.has(vKey)) {
      const headers = new Headers(init.headers || undefined);
      if (!headers.has("X-QV-Base") && !headers.has("X-QV-Force-Stale")) headers.set("X-QV-Base", versions.get(vKey));
      init = { ...init, headers };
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
        // Máy chủ bật "chỉ HTTPS" mà máy này còn http -> chuyển sang https ngay
        if (d?.code === "HTTPS_REQUIRED") tryUpgradeHttps({ force: true });
      }).catch(() => {});
    }
    // Nhớ phiên bản đơn: tải về (GET) hoặc vừa lưu xong. Ghi thành công mà không trả về đơn -> quên (lần sau không kiểm tra)
    if (lock && res.ok) {
      if (method !== "GET" && vKey) versions.delete(vKey);
      if (method === "GET" || method === "PUT" || method === "POST") {
        res.clone().json().then((d) => rememberVersions(lock[1], d)).catch(() => {});
      }
    }
    // Máy khác vừa sửa đơn này: hỏi có lưu đè không
    if (toServer && res.status === 409 && vKey && method === "PUT") {
      const d = await res.clone().json().catch(() => null);
      if (d?.code === "STALE") {
        if (await askOverwrite(d)) {
          const headers = new Headers(init.headers || undefined);
          headers.delete("X-QV-Base");
          headers.set("X-QV-Force-Stale", "1");
          return window.fetch(input, { ...init, headers });
        }
        const msg = "Chưa lưu: đơn vừa được máy khác sửa. Mở lại đơn để xem bản mới rồi sửa lại.";
        lastServerError = { msg, at: Date.now() };
        return new Response(JSON.stringify({ ok: false, error: msg, message: msg, code: "STALE_CANCELLED" }), {
          status: 409,
          headers: { "Content-Type": "application/json" },
        });
      }
    }
    // Nghi trùng: hỏi rồi gửi lại (vẫn tạo) hoặc trả lỗi "không tạo"
    if (toServer && res.status === 409) {
      const d = await res.clone().json().catch(() => null);
      if (d?.code === "DUP_SUSPECT") {
        if (await askDuplicate(d)) {
          const headers = new Headers(init.headers || undefined);
          headers.set(FORCE_DUP_HEADER, "1");
          return window.fetch(input, { ...init, headers });
        }
        const msg = "Chưa tạo: bạn đã chọn không tạo vì nghi trùng.";
        lastServerError = { msg, at: Date.now() };
        return new Response(JSON.stringify({ ok: false, error: msg, message: msg, code: "DUP_CANCELLED" }), {
          status: 409,
          headers: { "Content-Type": "application/json" },
        });
      }
    }
    // Thao tác ghi thành công -> lỗi cũ không còn liên quan
    else if (toServer && res.ok && method !== "GET") lastServerError = null;
    return res;
  };
}
