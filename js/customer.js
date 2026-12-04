import { fetchCustomers } from "./api.js";
import { renderCustomerTable } from "./customer/customer-ui.js";
import { openPayDebtModal } from "./pos/pos-debt-pay.js";

let allCustomers = [];
let currentTabType = "all";

const norm = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .trim();

// Nạp HTML khung giao diện
export async function loadCustomerHTML() {
  try {
    const res = await fetch("./components/customers.html");
    const html = await res.text();
    const container = document.getElementById("page-customers");
    if (container) container.innerHTML = html;
  } catch (error) {
    console.error("Lỗi tải HTML Khách hàng:", error);
  }
}

// Khởi tạo trang
export async function initCustomerPage() {
  await loadAndRenderCustomers();
  initCustomerFilters();
}

// Tải dữ liệu API
export async function loadAndRenderCustomers() {
  const tbody = document.getElementById("customer-tbody");
  if (tbody && !allCustomers.length) tbody.innerHTML = '<tr><td colspan="7" class="qp-empty">Đang tải dữ liệu...</td></tr>';
  allCustomers = (await fetchCustomers()) || [];
  filterAndRender();
}

const SORTS = {
  new: (a, b) => b.id - a.id,
  recent: (a, b) => new Date(b.last_order_at || 0) - new Date(a.last_order_at || 0),
  spent: (a, b) => Number(b.total_spent) - Number(a.total_spent),
  debt: (a, b) => Number(b.total_debt) - Number(a.total_debt) || Number(b.total_spent) - Number(a.total_spent),
  name: (a, b) => String(a.name || "").localeCompare(String(b.name || ""), "vi"),
};

// Lọc + sắp xếp + vẽ
export function filterAndRender() {
  const words = norm(document.getElementById("search-customer")?.value).split(/\s+/).filter(Boolean);
  const sort = document.getElementById("cx-sort")?.value || "new";

  const filtered = allCustomers
    .filter((c) => {
      if (currentTabType === "debt" ? !(Number(c.total_debt) > 0) : currentTabType !== "all" && c.type !== currentTabType) return false;
      if (!words.length) return true;
      const hay = norm(`${c.name} ${c.phone || ""} ${c.customer_code} ${c.address || ""} ${c.note || ""}`);
      return words.every((w) => hay.includes(w));
    })
    .sort(SORTS[sort] || SORTS.new);

  renderCustomerTable(filtered, allCustomers, filterAndRender);
}

// Xuất CSV (mở bằng Excel)
function exportCustomers() {
  const rows = allCustomers.filter((c) => c.customer_code !== "KH-LE");
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["MÃ KH", "HỌ TÊN", "SĐT", "PHÂN LOẠI", "ĐỊA CHỈ", "GHI CHÚ", "SỐ ĐƠN", "TỔNG MUA", "CÔNG NỢ", "MUA GẦN NHẤT"];
  const lines = [head, ...rows.map((c) => [
    c.customer_code, c.name, c.phone, c.type, c.address, c.note, c.order_count,
    Number(c.total_spent) || 0, Number(c.total_debt) || 0,
    c.last_order_at ? new Date(c.last_order_at).toLocaleDateString("vi-VN") : "",
  ])].map((r) => r.map(esc).join(","));
  const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `khach-hang-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// Khởi tạo sự kiện (gắn 1 lần)
export function initCustomerFilters() {
  const page = document.querySelector(".cx-page");
  if (!page || page.dataset.bound) return;
  page.dataset.bound = "1";

  let t;
  document.getElementById("search-customer")?.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(filterAndRender, 120);
  });
  document.getElementById("cx-sort")?.addEventListener("change", filterAndRender);
  document.getElementById("btn-export-customers")?.addEventListener("click", exportCustomers);

  const tabs = page.querySelector(".customer-tabs");
  tabs?.addEventListener("click", (e) => {
    const btn = e.target.closest(".tab-btn");
    if (!btn) return;
    tabs.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
    currentTabType = btn.dataset.type;
    filterAndRender();
  });

  // Thu nợ ngay trên danh sách
  page.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-cx-pay]");
    if (b) await openPayDebtModal({ customerId: Number(b.dataset.cxPay) });
  });

  window.addEventListener("refreshCustomers", () => {
    if (document.getElementById("customer-tbody")) loadAndRenderCustomers();
  });
}
