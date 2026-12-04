// Trang "Nhập hàng & Thu mua": phiếu nhập NCC, thu mua đồ cũ, nhà cung cấp, thẻ kho
import { initPurchaseForm, loadLookups } from "./purchase/form.js";
import { initPurchaseHistory, loadPurchaseHistory, openPurchaseDetail } from "./purchase/history.js";
import { initSuppliers, loadSuppliers } from "./purchase/suppliers.js";
import { initStockCard, loadStockCard } from "./purchase/stock-card.js";
import { loadAndRenderTable } from "./product.js";

let activeTab = "new";

export async function loadPurchaseHTML() {
  try {
    const res = await fetch("./components/purchase.html");
    if (!res.ok) throw new Error(res.statusText);
    const container = document.getElementById("page-purchases");
    if (!container) return;
    container.innerHTML = await res.text();
    initPurchasePage();
  } catch (err) {
    console.error("Lỗi tải trang Nhập hàng:", err);
  }
}

function initPurchasePage() {
  initPurchaseForm({
    onSavedCallback: (res) => {
      loadAndRenderTable(); // cập nhật bảng kho
      openPurchaseDetail(res.id); // xem lại + in phiếu ngay
    },
  });
  initPurchaseHistory({ onChangedCallback: () => loadAndRenderTable() });
  initSuppliers();
  initStockCard();

  document.querySelector(".po-tabs").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-po-tab]");
    if (btn) showTab(btn.dataset.poTab);
  });
}

function showTab(tab) {
  activeTab = tab;
  document.querySelectorAll("[data-po-tab]").forEach((b) => b.classList.toggle("active", b.dataset.poTab === tab));
  document.querySelectorAll("[data-po-panel]").forEach((p) => p.classList.toggle("active", p.dataset.poPanel === tab));
  refreshPurchasePage();
}

/** Gọi khi mở trang hoặc đổi tab: tải lại dữ liệu của tab đang xem */
export function refreshPurchasePage() {
  if (activeTab === "new") loadLookups();
  else if (activeTab === "history") loadPurchaseHistory();
  else if (activeTab === "suppliers") loadSuppliers();
  else if (activeTab === "stock") loadStockCard();
}
