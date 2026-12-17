import { API_URL, AUTH_HEADER, getAuthCredential } from "./config.js";

async function call(path, opts = {}) {
  const res = await fetch(`${API_URL}/video${path}`, {
    ...opts,
    headers: opts.body ? { "Content-Type": "application/json" } : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Lỗi máy chủ (${res.status})`), { data, status: res.status });
  return data;
}

export const getVideoStatus = () => call("/status");
export const saveVideoConfig = (dir) => call("/config", { method: "PUT", body: JSON.stringify({ dir }) });
export const listVideos = () => call("/list");
export const deleteVideoFile = (kind, name) => call(`/file/${kind}/${encodeURIComponent(name)}`, { method: "DELETE" });
export const renderVideo = (spec) => call("/render", { method: "POST", body: JSON.stringify(spec) });
export const getVideoJob = (id) => call(id ? `/job?id=${encodeURIComponent(id)}` : "/job");
export const cancelVideoJob = (id) => call("/job/cancel", { method: "POST", body: JSON.stringify({ id: id || undefined }) });

/** Link cho thẻ <video>/<img>/tải về: thẻ không gửi được header nên gắn mã kết nối vào link (máy chủ thì không cần) */
export function videoUrl(type, kind, name, extra = "") {
  const cred = getAuthCredential();
  const q = [extra, cred ? `qv_auth=${encodeURIComponent(cred)}` : ""].filter(Boolean).join("&");
  return `${API_URL}/video/${type}/${kind}/${encodeURIComponent(name)}${q ? `?${q}` : ""}`;
}

/** Tải file lên (có % tiến độ). kind: "goc" (video) | "nhac" */
export function uploadVideoFiles(kind, files, onProgress) {
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    for (const f of files) fd.append("files", f, f.name);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}/video/upload?kind=${kind}`);
    const cred = getAuthCredential();
    if (cred) xhr.setRequestHeader(AUTH_HEADER, cred);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.error || `Tải lên lỗi (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("Mất kết nối tới máy chủ khi tải lên."));
    xhr.send(fd);
  });
}
