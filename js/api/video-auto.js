// API Video làm theo mẫu (backend/controllers/video-template.ctrl.js): mẫu video + dự án làm theo mẫu
import { API_URL, getAuthCredential } from "./config.js";

// Mã riêng của cửa sổ này: máy chủ gửi kèm trong sự kiện "video:changed" để cửa sổ vừa sửa bỏ qua
export const CLIENT_ID = (crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`).slice(0, 64);

async function request(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}/video${path}`, {
      method,
      headers: { "X-QV-Client": CLIENT_ID, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Mất kết nối tới máy chủ");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Lỗi máy chủ (${res.status})`), { status: res.status, data });
  return data;
}

// ---- Mẫu ----
export const listTemplates = () => request("/templates");
export const getTemplate = (id) => request(`/templates/${id}`);
export const createTemplate = (data) => request("/templates", { method: "POST", body: data });
export const updateTemplate = (id, data) => request(`/templates/${id}`, { method: "PUT", body: data });
export const deleteTemplate = (id) => request(`/templates/${id}`, { method: "DELETE" });
export const copyTemplate = (id) => request(`/templates/${id}/copy`, { method: "POST" });

// ---- AI phân tích video mẫu -> mẫu (chạy nền trên máy chủ) ----
export const getAnalyze = () => request("/analyze");
export const startAnalyze = (data) => request("/analyze", { method: "POST", body: data });
export const cancelAnalyze = () => request("/analyze/cancel", { method: "POST" });

// ---- Dự án ----
export const listProjects = () => request("/projects");
export const getProject = (id) => request(`/projects/${id}`);
export const createProject = (data) => request("/projects", { method: "POST", body: data });
export const updateProject = (id, data) => request(`/projects/${id}`, { method: "PUT", body: data });
export const deleteProject = (id) => request(`/projects/${id}`, { method: "DELETE" });
export const addSlot = (pid, data) => request(`/projects/${pid}/slots`, { method: "POST", body: data });
export const updateSlot = (pid, sid, data) => request(`/projects/${pid}/slots/${sid}`, { method: "PUT", body: data });
export const deleteSlot = (pid, sid) => request(`/projects/${pid}/slots/${sid}`, { method: "DELETE" });
export const moveSlot = (pid, sid, dir) => request(`/projects/${pid}/slots/${sid}/move`, { method: "POST", body: { dir } });
export const undoSlot = (pid, sid) => request(`/projects/${pid}/slots/${sid}/undo`, { method: "POST" });
export const queuePreviews = (pid, slotIds) => request(`/projects/${pid}/previews`, { method: "POST", body: slotIds ? { slot_ids: slotIds } : {} });
export const requestDraft = (pid) => request(`/projects/${pid}/draft`, { method: "POST" });
export const exportProject = (pid, opts = {}) => request(`/projects/${pid}/export`, { method: "POST", body: opts });

// ---- AI làm giúp dự án: sản phẩm -> chữ, kho clip, AI xếp clip vào cảnh ----
export const searchProducts = (q) => request(`/products?q=${encodeURIComponent(q || "")}`);
export const setProduct = (pid, productId) => request(`/projects/${pid}/product`, { method: "PUT", body: { product_id: productId || null } });
export const setPool = (pid, files) => request(`/projects/${pid}/pool`, { method: "PUT", body: { files } });
export const getAssist = () => request("/assist");
export const startAssist = (pid, data) => request(`/projects/${pid}/assist`, { method: "POST", body: data });
export const cancelAssist = () => request("/assist/cancel", { method: "POST" });

/** Link cho thẻ <video>: thẻ không gửi được header nên gắn mã kết nối vào link (máy chủ thì không cần) */
function mediaUrl(path, key) {
  const cred = getAuthCredential();
  const q = [key ? `k=${encodeURIComponent(key)}` : "", cred ? `qv_auth=${encodeURIComponent(cred)}` : ""].filter(Boolean).join("&");
  return `${API_URL}/video${path}${q ? `?${q}` : ""}`;
}
export const slotPreviewUrl = (pid, sid, key) => mediaUrl(`/projects/${pid}/slots/${sid}/preview`, key);
export const draftUrl = (pid, key) => mediaUrl(`/projects/${pid}/draft`, key);

// ---- Duyệt video thô (AI xem video quay thô, báo lỗi + hướng dẫn quay lại) ----
export const getReview = () => request("/review");
export const startReview = (data) => request("/review", { method: "POST", body: data });
export const cancelReview = () => request("/review/cancel", { method: "POST" });

// ---- AI làm video (video thô + mẫu + yêu cầu -> bản dựng) ----
export const getCompose = () => request("/compose");
export const startCompose = (data) => request("/compose", { method: "POST", body: data });
export const cancelCompose = () => request("/compose/cancel", { method: "POST" });

// ---- Phụ đề + cắt khoảng lặng ----
export const getSubsStatus = () => request("/subs/status");
export const startSubs = (data) => request("/subs/start", { method: "POST", body: data });
export const cancelSubs = () => request("/subs/cancel", { method: "POST" });
export const listSubs = () => request("/subs");
export const getSubs = (id) => request(`/subs/${id}`);
export const updateSubs = (id, data) => request(`/subs/${id}`, { method: "PUT", body: data });
export const deleteSubs = (id) => request(`/subs/${id}`, { method: "DELETE" });
export const subsSilence = (id, noise) => request(`/subs/${id}/silence`, { method: "POST", body: { noise } });
export const polishSubs = (id, emphasize) => request(`/subs/${id}/polish`, { method: "POST", body: { emphasize } });
export const exportSubs = (id) => request(`/subs/${id}/export`, { method: "POST" });
export const getSubsFonts = () => request("/subs/fonts");
export const subsFontUrl = (name) => {
  const cred = getAuthCredential();
  return `${API_URL}/video/subs/fontfile/${encodeURIComponent(name)}${cred ? `?qv_auth=${encodeURIComponent(cred)}` : ""}`;
};
