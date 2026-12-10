import { escapeHtml } from "../utils/utils.js";
import { fetchCategories, fetchBrands } from "../api.js";
import { allProducts } from "../product.js";
import { renderTableData, setRefilter } from "./product-ui.js";
import { fetchSuppliers } from "../api/purchases.js";

export let allCategories = [];
export let allBrands = [];

export async function loadCategoriesAndTabs() {
  allCategories = await fetchCategories();
  allBrands = await fetchBrands();

  renderCategoryTabs();

  const categorySelect = document.getElementById("add-category");
  if (categorySelect) {
    categorySelect.innerHTML = "";
    allCategories.forEach(
      (c) =>
        (categorySelect.innerHTML += `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`),
    );
  }

  fillDatalist("inv-brand-list", allBrands.map((b) => b.name));
  await refreshSupplierList();

  setupAutocomplete("brand-filter", "brand-list-filter", allBrands);
  setupAutocomplete("add-brand", "brand-list-add", allBrands);
}

// <datalist> dùng chung cho ô gợi ý (sửa nhanh trong bảng, form thêm sản phẩm)
function fillDatalist(id, names) {
  let dl = document.getElementById(id);
  if (!dl) {
    dl = document.createElement("datalist");
    dl.id = id;
    document.body.appendChild(dl);
  }
  dl.innerHTML = [...new Set(names.filter(Boolean))].map((n) => `<option value="${escapeHtml(n)}">`).join("");
}

/** Tải lại danh sách NCC cho ô gợi ý (sau khi thêm NCC mới) */
export async function refreshSupplierList() {
  try {
    const sups = await fetchSuppliers();
    fillDatalist("inv-supplier-list", sups.map((s) => s.name));
  } catch {
    fillDatalist("inv-supplier-list", []);
  }
}

function setupAutocomplete(inputId, listId, dataArray) {
  const input = document.getElementById(inputId);
  const list = document.getElementById(listId);
  if (!input || !list) return;

  const renderList = (filterText) => {
    list.innerHTML = "";
    
    // BƯỚC 1: Lọc dữ liệu theo chữ gõ vào (giữ nguyên của bạn)
    const filtered = dataArray.filter((item) =>
      item.name.toLowerCase().includes(filterText.toLowerCase()),
    );

    if (filtered.length === 0) {
      list.style.display = "none";
      return;
    }

    // ==========================================
    // FIX LỖI NHÂN BẢN: XÓA CÁC THƯƠNG HIỆU TRÙNG NHAU TRONG MẢNG
    // ==========================================
    // BƯỚC 2: Dùng Map để nhóm lại, chỉ lấy những tên thương hiệu duy nhất (Unique)
    const uniqueBrands = [];
    const map = new Map();
    for (const item of filtered) {
        if(!map.has(item.name)){
            map.set(item.name, true);    
            uniqueBrands.push(item);  
        }
    }

    uniqueBrands.forEach((item) => {
      const li = document.createElement("li");
      li.textContent = item.name;

      li.addEventListener("mousedown", (e) => {
        e.preventDefault();
        input.value = item.name;
        list.style.display = "none";
        input.dispatchEvent(new Event("input"));
      });

      list.appendChild(li);
    });
    list.style.display = "block";
  };

  input.addEventListener("focus", () => renderList(input.value));
  input.addEventListener("input", () => renderList(input.value));

  input.addEventListener("blur", () => {
    setTimeout(() => {
      list.style.display = "none";
    }, 150);
  });
}

// ================== THANH DANH MỤC ==================
let currentCategory = "all";
const norm = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .trim();

const getTabs = () => document.getElementById("inv-category-tabs");

function renderCategoryTabs() {
  const tabs = getTabs();
  if (!tabs) return;
  const btn = (value, label) =>
    `<button class="tab-btn ${norm(value) === norm(currentCategory) ? "active" : ""}" data-cat="${escapeHtml(value)}">
      ${escapeHtml(label)}<span class="inv-cat-count" data-count-for="${escapeHtml(value)}">0</span></button>`;
  tabs.innerHTML = btn("all", "Tất cả") + allCategories.map((c) => btn(c.name, c.name)).join("");
  updateCategoryCounts();
}

// Số sản phẩm mỗi danh mục (theo các bộ lọc khác, trừ danh mục)
function updateCategoryCounts(baseList = allProducts) {
  const tabs = getTabs();
  if (!tabs) return;
  const counts = new Map();
  for (const p of baseList) {
    const k = norm(p.category);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  tabs.querySelectorAll(".tab-btn").forEach((b) => {
    const cat = b.dataset.cat;
    const n = cat === "all" ? baseList.length : counts.get(norm(cat)) || 0;
    const badge = b.querySelector(".inv-cat-count");
    if (badge) badge.textContent = n;
    b.classList.toggle("is-empty", n === 0);
  });
  updateArrows();
}

function updateArrows() {
  const tabs = getTabs();
  if (!tabs) return;
  const bar = tabs.parentElement;
  const [left, right] = bar.querySelectorAll(".inv-cat-arrow");
  if (!left || !right) return;
  left.disabled = tabs.scrollLeft <= 2;
  right.disabled = tabs.scrollLeft + tabs.clientWidth >= tabs.scrollWidth - 2;
}

// ================== LỌC SẢN PHẨM ==================
const val = (id) => document.getElementById(id)?.value ?? "";

// Mức "sắp hết hàng" (Cài đặt > Tồn kho). Trang Tổng quan / Cài đặt cập nhật khi tải số liệu.
let lowStockLimit = 3;
const LOW_OPTION = '#inv-filter-stock option[value="low"]';
export function setLowStockLimit(n) {
  const v = Number(n);
  if (!Number.isInteger(v) || v < 0) return;
  const changed = v !== lowStockLimit;
  lowStockLimit = v;
  const opt = document.querySelector(LOW_OPTION);
  if (opt) opt.textContent = `Sắp hết (tồn ≤ ${v})`;
  if (changed && val("inv-filter-stock") === "low") applyInventoryFilters({ keepPage: true });
}

/** Lọc lại theo các bộ lọc đang chọn. keepPage: giữ trang hiện tại (sau khi sửa / tải lại) */
export function applyInventoryFilters({ keepPage = false } = {}) {
  const words = norm(val("search-inventory")).split(/\s+/).filter(Boolean);
  const brand = norm(val("brand-filter"));
  const condition = val("inv-filter-condition");
  const stock = val("inv-filter-stock");

  // Lọc theo mọi thứ trừ danh mục -> dùng để đếm số trên tab
  const base = allProducts.filter((p) => {
    if (brand && !norm(p.brand).includes(brand)) return false;
    if (condition && (p.item_condition || "") !== condition) return false;
    const s = Number(p.stock) || 0;
    if (stock === "in" && s <= 0) return false;
    if (stock === "out" && s > 0) return false;
    if (stock === "low" && s > lowStockLimit) return false;
    if (words.length) {
      const hay = norm(`${p.name} ${p.sku} ${p.serial_numbers || ""} ${p.note || ""} ${p.supplier_name || ""}`);
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
  const target = norm(currentCategory);
  const filtered = target === "all" ? base.slice() : base.filter((p) => norm(p.category) === target);

  // Hết hàng (tồn <= 0) xuống cuối, còn lại giữ thứ tự cũ (sort ổn định)
  const isOut = (p) => ((Number(p.stock) || 0) <= 0 ? 1 : 0);
  filtered.sort((a, b) => isOut(a) - isOut(b));

  updateCategoryCounts(base);
  const clearBtn = document.getElementById("inv-clear-filter");
  if (clearBtn) {
    clearBtn.style.display = words.length || brand || condition || stock || target !== "all" ? "" : "none";
  }
  renderTableData(filtered, { keepPage });
}

export function initFilters() {
  setRefilter(applyInventoryFilters);
  const lowOpt = document.querySelector(LOW_OPTION);
  if (lowOpt) lowOpt.textContent = `Sắp hết (tồn ≤ ${lowStockLimit})`;
  const run = () => applyInventoryFilters();

  let t;
  document.getElementById("search-inventory")?.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(run, 150);
  });
  document.getElementById("brand-filter")?.addEventListener("input", run);
  document.getElementById("inv-filter-condition")?.addEventListener("change", run);
  document.getElementById("inv-filter-stock")?.addEventListener("change", run);

  document.getElementById("inv-clear-filter")?.addEventListener("click", () => {
    ["search-inventory", "brand-filter", "inv-filter-condition", "inv-filter-stock"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    currentCategory = "all";
    getTabs()?.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.cat === "all"));
    run();
  });

  const tabs = getTabs();
  if (!tabs) return;
  tabs.addEventListener("click", (e) => {
    const tabBtn = e.target.closest(".tab-btn");
    if (!tabBtn) return;
    // Chỉ đổi trạng thái các tab trong thanh danh mục kho (không đụng tab ở trang khác)
    tabs.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b === tabBtn));
    tabBtn.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    currentCategory = tabBtn.dataset.cat;
    run();
  });
  // Lăn chuột dọc -> cuộn ngang thanh danh mục
  tabs.addEventListener(
    "wheel",
    (e) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      tabs.scrollLeft += e.deltaY;
    },
    { passive: false },
  );
  tabs.addEventListener("scroll", updateArrows);
  window.addEventListener("resize", updateArrows);
  tabs.parentElement.querySelectorAll(".inv-cat-arrow").forEach((a) =>
    a.addEventListener("click", () => {
      tabs.scrollLeft += Number(a.dataset.scroll) * tabs.clientWidth * 0.7;
    }),
  );
}

