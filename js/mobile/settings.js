// Cài đặt hiển thị của app điện thoại: giao diện (tự động / sáng / tối) và cỡ chữ. Lưu trên chính điện thoại.
const THEME_KEY = "qvm_theme"; // auto | light | dark
const FS_KEY = "qvm_fs"; // md | lg | xl
const THEMES = [["auto", "Tự động", "fa-circle-half-stroke"], ["light", "Sáng", "fa-sun"], ["dark", "Tối", "fa-moon"]];
const SIZES = [["md", "Vừa", "A"], ["lg", "Lớn", "A"], ["xl", "Rất lớn", "A"]];

const get = (k, d) => localStorage.getItem(k) || d;
const dark = window.matchMedia?.("(prefers-color-scheme: dark)");

export function applySettings() {
  const theme = get(THEME_KEY, "auto");
  const isDark = theme === "dark" || (theme === "auto" && !!dark?.matches);
  const root = document.documentElement;
  root.classList.toggle("dark", isDark);
  root.dataset.fs = get(FS_KEY, "md");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", isDark ? "#020617" : "#0f172a");
}

function renderSheet() {
  const theme = get(THEME_KEY, "auto");
  const fs = get(FS_KEY, "md");
  const seg = (items, cur, attr) =>
    items
      .map(([v, label, icon], i) =>
        `<button type="button" role="radio" aria-checked="${v === cur}" class="${v === cur ? "on" : ""}" data-${attr}="${v}">${
          attr === "fs" ? `<span style="font-size:${13 + i * 3}px;font-weight:800">${icon}</span>` : `<i class="fa-solid ${icon}"></i>`
        } ${label}</button>`,
      )
      .join("");
  document.getElementById("set-theme").innerHTML = seg(THEMES, theme, "theme");
  document.getElementById("set-fs").innerHTML = seg(SIZES, fs, "fs");
}

export function initSettings() {
  applySettings();
  dark?.addEventListener?.("change", applySettings);
  const sheet = document.getElementById("settings");
  const open = () => {
    renderSheet();
    sheet.hidden = false;
  };
  const close = () => (sheet.hidden = true);
  document.getElementById("btn-settings").addEventListener("click", open);
  document.getElementById("set-close").addEventListener("click", close);
  sheet.addEventListener("click", (e) => {
    if (e.target === sheet) return close();
    const t = e.target.closest("[data-theme]");
    const f = e.target.closest("[data-fs]");
    if (t) localStorage.setItem(THEME_KEY, t.dataset.theme);
    if (f) localStorage.setItem(FS_KEY, f.dataset.fs);
    if (t || f) {
      applySettings();
      renderSheet();
    }
  });
}
