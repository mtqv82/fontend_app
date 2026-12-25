// ẢNH NỀN VÙNG LÀM VIỆC (Cài đặt → Dịp lễ & hình nền), lưu riêng từng máy.
// Ảnh được thu nhỏ rồi cất trong localStorage; phủ một lớp trắng mờ lên trên để vẫn đọc được số liệu.
import { showCustomAlert } from "./alert.js";

const KEY = "qv-app-bg";
const SHOW_KEY = "qv-app-bg-show"; // độ rõ của ảnh, %
const DEFAULT_SHOW = 25;
const MAX_W = 1920;
const MAX_H = 1200;

const showOf = () => Number(localStorage.getItem(SHOW_KEY)) || DEFAULT_SHOW;

function apply() {
  const main = document.querySelector(".main-content");
  if (!main) return;
  const data = localStorage.getItem(KEY);
  if (!data) {
    main.style.background = "";
    return;
  }
  const veil = `rgba(241, 245, 249, ${1 - showOf() / 100})`; // #f1f5f9 = màu nền gốc
  main.style.background = `linear-gradient(${veil}, ${veil}), url("${data}") center / cover no-repeat`;
}

async function shrink(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, MAX_W / img.width, MAX_H / img.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * k);
  canvas.height = Math.round(img.height * k);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; // ảnh PNG trong suốt không bị đen
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export const initAppBackground = apply;

/** Nút chọn ảnh trong trang Cài đặt (gọi sau khi trang Cài đặt đã tải) */
export function initBackgroundSetting() {
  const pick = document.getElementById("bg-pick");
  const file = document.getElementById("bg-file");
  const clear = document.getElementById("bg-clear");
  const range = document.getElementById("bg-show");
  if (!pick || !file || !clear || !range) return;

  range.value = showOf();
  const refresh = () => {
    const has = !!localStorage.getItem(KEY);
    clear.hidden = !has;
    range.disabled = !has;
  };
  refresh();

  // Không tính vào form cài đặt cửa hàng
  [file, range].forEach((el) => el.addEventListener("change", (e) => e.stopPropagation()));
  pick.addEventListener("click", () => file.click());
  range.addEventListener("input", (e) => {
    e.stopPropagation();
    localStorage.setItem(SHOW_KEY, range.value);
    apply();
  });
  file.addEventListener("input", (e) => e.stopPropagation());
  file.addEventListener("change", async () => {
    const f = file.files[0];
    file.value = "";
    if (!f) return;
    try {
      localStorage.setItem(KEY, await shrink(f));
    } catch {
      showCustomAlert("Không dùng được ảnh này. Hãy chọn ảnh JPG hoặc PNG khác.", "error", "Ảnh nền");
    }
    apply();
    refresh();
  });
  clear.addEventListener("click", () => {
    localStorage.removeItem(KEY);
    apply();
    refresh();
  });
}
