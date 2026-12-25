// GIAO DIỆN THEO DỊP LỄ (chỉ app máy tính): đổi màu thanh menu, lời chúc trên đầu trang, hình rơi nhẹ.
// Lịch lễ: js/utils/holiday-calendar.js. Màu: css/holiday.css.
// Chọn ở Cài đặt → Giao diện dịp lễ, lưu riêng từng máy: "auto" | "off" | id một dịp (xem thử / dùng luôn).
import { HOLIDAYS, holidayOf } from "./utils/holiday-calendar.js";

const KEY = "qv-holiday-theme";
const FALL_KEY = "qv-holiday-fall"; // mặc định tắt, "on" = có hình rơi
const PIECES = 14; // số hình rơi: ít để không che số liệu, không nặng máy
let shown = ""; // dịp đang hiện, để không dựng lại mỗi lần kiểm tra

const read = () => localStorage.getItem(KEY) || "auto";

function current() {
  const mode = read();
  if (mode === "off") return null;
  if (mode === "auto") return holidayOf(new Date());
  return HOLIDAYS.find((h) => h.id === mode) || null;
}

function apply() {
  const h = current();
  const fall = localStorage.getItem(FALL_KEY) === "on";
  const key = `${h?.id || ""}|${fall}`;
  if (key === shown) return;
  shown = key;

  document.getElementById("hl-greet")?.remove();
  document.getElementById("hl-fall")?.remove();
  delete document.body.dataset.holiday;
  if (!h) return;

  document.body.dataset.holiday = h.style;

  const greet = document.createElement("div");
  greet.id = "hl-greet";
  greet.textContent = `${h.icons[0] || "🕯️"} ${h.greet}`;
  greet.title = h.name;
  document.querySelector(".header-right")?.prepend(greet);

  if (!fall || !h.icons.length) return;
  const layer = document.createElement("div");
  layer.id = "hl-fall";
  layer.setAttribute("aria-hidden", "true");
  for (let i = 0; i < PIECES; i++) {
    const s = document.createElement("span");
    s.textContent = h.icons[i % h.icons.length];
    s.style.left = `${(i * 100) / PIECES + Math.random() * 5}%`;
    s.style.fontSize = `${11 + Math.random() * 9}px`;
    s.style.animationDuration = `${11 + Math.random() * 10}s`;
    s.style.animationDelay = `-${Math.random() * 20}s`;
    layer.appendChild(s);
  }
  document.body.appendChild(layer);
}

export function initHolidayTheme() {
  apply();
  setInterval(apply, 10 * 60 * 1000); // app mở qua đêm vẫn đổi đúng ngày
}

/** Ô chọn trong trang Cài đặt (gọi sau khi trang Cài đặt đã tải) */
export function initHolidaySetting() {
  const sel = document.getElementById("hl-mode");
  if (!sel) return;
  const today = holidayOf(new Date());
  sel.add(new Option(`Tự động theo lịch (hôm nay: ${today ? today.name : "không có dịp lễ"})`, "auto"));
  sel.add(new Option("Tắt", "off"));
  const group = document.createElement("optgroup");
  group.label = "Luôn dùng một dịp (để xem thử)";
  HOLIDAYS.forEach((h) => group.appendChild(new Option(h.name, h.id)));
  sel.appendChild(group);
  sel.value = read();
  if (!sel.value) sel.value = "auto";

  const box = document.getElementById("hl-fall-on");
  if (box) {
    box.checked = localStorage.getItem(FALL_KEY) === "on";
    box.addEventListener("input", (e) => e.stopPropagation());
    box.addEventListener("change", (e) => {
      e.stopPropagation();
      localStorage.setItem(FALL_KEY, box.checked ? "on" : "off");
      apply();
    });
  }

  // Lưu ngay trên máy này, không tính vào form cài đặt cửa hàng
  sel.addEventListener("input", (e) => e.stopPropagation());
  sel.addEventListener("change", (e) => {
    e.stopPropagation();
    localStorage.setItem(KEY, sel.value);
    apply();
  });
}
