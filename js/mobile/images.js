// Ảnh chờ gửi của phiếu đang mở + thu nhỏ ảnh trước khi gửi.
// Ảnh điện thoại thường 3–12 MB: thu về cạnh dài 1920px (JPEG) -> gửi qua WiFi nhanh hơn nhiều, vẫn đủ nét để xem lỗi.

let pending = []; // { id, file, url, state: "" | "uploading" | "failed" }
let seq = 0;

export const getPending = () => pending;

export function addFiles(fileList) {
  const files = [...(fileList || [])].filter((f) => !f.type || f.type.startsWith("image/"));
  for (const file of files) pending.push({ id: ++seq, file, url: URL.createObjectURL(file), state: "" });
  return files.length;
}

export function removePending(id) {
  const item = pending.find((p) => p.id === id);
  if (item) URL.revokeObjectURL(item.url);
  pending = pending.filter((p) => p.id !== id);
}

export function clearPending() {
  pending.forEach((p) => URL.revokeObjectURL(p.url));
  pending = [];
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Không đọc được ảnh"));
    };
    img.src = url;
  });
}

/** Thu nhỏ ảnh (giữ đúng chiều xoay của ảnh chụp). Lỗi hoặc không nhỏ hơn thì trả lại file gốc. */
export async function shrinkImage(file, maxSide = 1920, quality = 0.85) {
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type || "")) return file;
  if (file.size < 350 * 1024) return file;
  try {
    const img = await loadImage(file);
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; // ảnh PNG nền trong -> nền trắng
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", quality));
    if (!blob || blob.size >= file.size) return file;
    const base = (file.name || "anh").replace(/\.[^.]+$/, "");
    return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
  } catch {
    return file;
  }
}
