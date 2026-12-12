// File: src/js/ui.js
// Menu trái: chuyển trang, nhớ trang đang mở khi tải lại, phím tắt Alt + số.
import { loadAndRenderTable } from "./product.js";
import { loadAndRenderCustomers } from "./customer.js";
import { refreshPurchasePage } from "./purchase.js";
import { refreshDashboard } from "./dashboard.js";
import { refreshQuotePage } from "./quote.js";
import { refreshAiPage } from "./ai.js";
import { refreshNewsPage } from "./news.js";
import { refreshPosPage } from "./pos.js";
import { refreshVideoPage } from "./video.js";
import { refreshStockCountPage } from "./stock-count.js";
import { refreshServicesPage } from "./services.js";
import { refreshCashbookPage } from "./cashbook.js";

// Trang đang mở lưu trong phiên (sessionStorage): F5 / Ctrl+R mở lại đúng trang đó.
// Tắt hẳn app rồi mở lại thì về trang mặc định (Tổng quan).
const PAGE_KEY = "qv_page";
const menuItems = () => [...document.querySelectorAll(".sidebar .menu-item[data-target]")];
// Mục có phím tắt Alt + số: theo thứ tự menu, bỏ qua mục ít dùng có data-no-key (vd. Kiểm kê kho, tháng 1 lần)
// để thêm mục đó không làm đổi phím quen tay của các mục khác.
const keyItems = () => menuItems().filter((i) => !i.hasAttribute("data-no-key"));
const itemFor = (targetId) => menuItems().find((i) => i.dataset.target === targetId) || null;

/** Hiện trang (chưa nạp số liệu) */
function showPage(item) {
  const targetId = item.dataset.target;
  menuItems().forEach((btn) => btn.classList.toggle("active", btn === item));
  document.querySelectorAll(".page-section").forEach((page) => page.classList.toggle("active", page.id === targetId));
  const title = document.getElementById("header-title");
  if (title) title.textContent = item.dataset.label || item.textContent.trim();
  const icon = document.getElementById("header-icon");
  const ic = item.querySelector("i");
  if (icon && ic) icon.innerHTML = `<i class="${ic.className}"></i>`; // ô biểu tượng cạnh tiêu đề = biểu tượng mục menu
  try {
    sessionStorage.setItem(PAGE_KEY, targetId);
  } catch {}
}

/** Nạp lại số liệu khi mở trang */
async function refreshPage(targetId) {
  if (targetId === "page-inventory") await loadAndRenderTable();
  else if (targetId === "page-customers") await loadAndRenderCustomers();
  else if (targetId === "page-purchases") refreshPurchasePage();
  else if (targetId === "page-dashboard") refreshDashboard();
  else if (targetId === "page-quotes") refreshQuotePage();
  else if (targetId === "page-ai") refreshAiPage();
  else if (targetId === "page-news") refreshNewsPage();
  else if (targetId === "page-pos") refreshPosPage();
  else if (targetId === "page-video") refreshVideoPage();
  else if (targetId === "page-stockcount") refreshStockCountPage();
  else if (targetId === "page-services") refreshServicesPage();
  else if (targetId === "page-cashbook") refreshCashbookPage();
}

export function initMenuNavigation() {
  const keyed = keyItems();
  menuItems().forEach((item) => {
    item.dataset.label = item.textContent.trim();
    const i = keyed.indexOf(item);
    if (i >= 0 && i < 10) {
      const key = (i + 1) % 10; // mục thứ 10 -> Alt+0
      item.title = `${item.dataset.label} (Alt+${key})`;
      item.insertAdjacentHTML("beforeend", `<kbd class="menu-key" aria-hidden="true">${key}</kbd>`);
    }
    item.addEventListener("click", async (e) => {
      e.preventDefault();
      showPage(item);
      await refreshPage(item.dataset.target);
    });
  });

  // Mở lại trang đang xem trước khi tải lại; cũng đặt đúng tiêu đề trên cùng ngay từ đầu
  let saved = null;
  try {
    saved = itemFor(sessionStorage.getItem(PAGE_KEY));
  } catch {}
  const first = saved || document.querySelector(".sidebar .menu-item.active") || menuItems()[0];
  if (first) showPage(first);

  initShortcuts();
}

/**
 * Gọi khi khung các trang đã tải xong: nạp số liệu cho trang vừa mở lại (như bấm vào menu).
 * Tổng quan và Kho tự nạp lúc khởi động nên bỏ qua.
 */
export function reopenSavedPage() {
  const item = document.querySelector(".sidebar .menu-item.active");
  if (item && !["page-dashboard", "page-inventory"].includes(item.dataset.target)) item.click();
}

// ================== PHÍM TẮT: Alt + 1..9 theo thứ tự menu ==================
// Giữ Alt một chút -> hiện số trên menu. Đang mở hộp thoại / màn hình khóa thì không chuyển trang.
// Chỉ nhận hàng số trên bàn phím (Alt + số bên phải là gõ ký tự đặc biệt của Windows).
const DIALOG_SEL = "#app-lock, .modal-overlay, .qp-modal, .po-modal, .wv-modal, #wr-lightbox, .vd-modal, [aria-modal='true']";

function isShown(el) {
  if (!el.getClientRects().length) return false;
  const s = getComputedStyle(el);
  return s.visibility !== "hidden" && s.pointerEvents !== "none" && Number(s.opacity) > 0.05;
}
const dialogOpen = () => [...document.querySelectorAll(DIALOG_SEL)].some(isShown);

function initShortcuts() {
  const sidebar = document.querySelector(".sidebar");
  let altTimer = null;
  const hideKeys = () => {
    clearTimeout(altTimer);
    sidebar?.classList.remove("show-keys");
  };

  document.addEventListener("keydown", (e) => {
    if (e.key === "Alt") {
      if (!e.repeat) {
        clearTimeout(altTimer);
        altTimer = setTimeout(() => !dialogOpen() && sidebar?.classList.add("show-keys"), 350);
      }
      return;
    }
    const m = /^Digit([0-9])$/.exec(e.code || "");
    if (!m || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return hideKeys();
    const d = Number(m[1]);
    const item = keyItems()[d === 0 ? 9 : d - 1]; // Alt+0 = mục thứ 10
    if (!item || dialogOpen()) return;
    e.preventDefault();
    if (!item.classList.contains("active")) item.click();
  });
  document.addEventListener("keyup", (e) => e.key === "Alt" && hideKeys());
  window.addEventListener("blur", hideKeys);
}

export function initCategoryTabs() {
  const tabs = document.querySelectorAll(".tab-btn");
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      tabs.forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");

      const category = tab.getAttribute("data-cat");
    });
  });
}
