import { escapeHtml, fmtMoney } from "./utils/utils.js";
import { fetchProducts, fetchCustomers } from "./api.js";
import { initCheckout } from "./pos/pos-checkout.js";
import { initPosHistory } from "./pos/pos-history.js";
import { initPosDebt } from "./pos/pos-debt.js";
import { initPosTabs } from "./pos/pos-ui.js";
import { initCartEvents, renderCart, cart, addToCart, refreshCartPrices } from "./pos/pos-cart.js";
import { initCustomerSuggest } from "./pos/pos-customer.js";
import {
  SVC_CAT, CUSTOM_CODE, loadServices, getServices, servicePrice, serviceCardHtml, customCardHtml,
  addServiceToCart, askCustomService, startRepairCheckout, initRepairBar,
} from "./pos/pos-service.js";

let allPosProducts = [];
export let currentPriceType = "retail";
let currentCat = "all";
let bound = false;
const PAGE = 120; // số thẻ vẽ mỗi lần (cuộn xuống để xem thêm)
let shown = PAGE;

const norm = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .trim();

const COND = {
  "Mới 100%": ["new", "Mới"],
  "Like New 99%": ["likenew", "Like New"],
  "Hàng Cũ (2nd)": ["old", "Cũ"],
};

/** Gọi lại được nhiều lần (sau khi thêm SP / nhập Excel): chỉ gắn sự kiện 1 lần */
export async function initPosPage() {
  if (!document.getElementById("pos-sell-view")) return;
  if (!bound || !document.getElementById("pos-product-list")?.dataset.bound) {
    bound = true;
    document.getElementById("pos-product-list").dataset.bound = "1";
    initPosTabs();
    initFilters();
    initCartEvents();
    initPosHistory();
    initPosDebt();
    initCheckout(
      () => cart,
      () => {
        cart.length = 0;
        renderCart();
      },
    );
    initCustomerSuggest(await fetchCustomers());
    initRepairBar();
    renderCart();
  }
  await loadPosProducts();
}

async function loadPosProducts({ keepPage = false } = {}) {
  const [prods] = await Promise.all([fetchProducts(), loadServices()]);
  allPosProducts = prods || [];
  renderCategoryChips();
  applyFilters({ resetPage: !keepPage });
}

/**
 * Mở trang Bán hàng: nạp lại danh sách hàng từ máy chủ để thấy ngay hàng vừa Nhập hàng / Thu mua
 * (hoặc máy khác trong LAN vừa bán / nhập). Giỏ hàng và ô tìm kiếm giữ nguyên.
 */
export async function refreshPosPage() {
  if (!document.getElementById("pos-product-list")?.dataset.bound) return; // trang chưa khởi tạo xong
  await loadPosProducts({ keepPage: true });
}

function inStock() {
  return allPosProducts.filter((p) => Number(p.stock) > 0);
}

function renderCategoryChips() {
  const box = document.getElementById("pos-cat-chips");
  if (!box) return;
  const counts = new Map();
  for (const p of inStock()) {
    const c = p.category || "Khác";
    counts.set(c, (counts.get(c) || 0) + 1);
  }
  const cats = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (currentCat !== "all" && currentCat !== SVC_CAT && !counts.has(currentCat)) currentCat = "all";
  const chip = (v, label, n, cls = "") =>
    `<button data-cat="${escapeHtml(v)}" class="${v === currentCat ? "active" : ""} ${cls}">${label} <span>${n}</span></button>`;
  box.innerHTML =
    chip("all", "Tất cả", inStock().length) +
    chip(SVC_CAT, `<i class="fa-solid fa-screwdriver-wrench"></i> Dịch vụ`, getServices().length, "qp-chip-svc") +
    cats.map(([c, n]) => chip(c, escapeHtml(c), n)).join("");
}

/** Mở chip "Dịch vụ" (tính tiền phiếu sửa) */
function showServices() {
  currentCat = SVC_CAT;
  renderCategoryChips();
  applyFilters();
}

function applyFilters({ resetPage = true } = {}) {
  if (resetPage) shown = PAGE;
  const words = norm(document.getElementById("pos-search")?.value).split(/\s+/).filter(Boolean);
  const cond = document.getElementById("pos-cond-filter")?.value || "";
  // Dịch vụ: hiện ở chip "Dịch vụ", hoặc khi gõ tìm ở "Tất cả" (đứng trước hàng hóa)
  const svcs = () =>
    getServices()
      .filter((s) => !words.length || words.every((w) => norm(`${s.name} ${s.code} ${s.note || ""}`).includes(w)))
      .map((s) => ({ ...s, _svc: true }));
  if (currentCat === SVC_CAT) return renderPosProducts(svcs());
  const list = inStock().filter((p) => {
    if (currentCat !== "all" && (p.category || "Khác") !== currentCat) return false;
    if (cond && p.item_condition !== cond) return false;
    if (words.length) {
      const hay = norm(`${p.name} ${p.sku} ${p.brand || ""} ${p.serial_numbers || ""}`);
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
  renderPosProducts(words.length && currentCat === "all" ? [...svcs(), ...list] : list);
}

export function getPrice(p, type = currentPriceType) {
  const retail = Number(p.retail_price) || 0;
  const dealer = Number(p.dealer_price) || 0;
  return type === "dealer" ? dealer || retail : retail;
}

let lastList = [];
export function renderPosProducts(data) {
  const grid = document.getElementById("pos-product-list");
  if (!grid) return;
  lastList = data;
  const foot = document.getElementById("pos-product-foot");
  const svcView = currentCat === SVC_CAT;
  if (svcView) {
    // Chip "Dịch vụ": thẻ dịch vụ + thẻ "Dịch vụ khác" (tự nhập)
    const inCartSvc = new Map(cart.filter((i) => i.is_service).map((i) => [i.sku, i.qty]));
    grid.innerHTML =
      data.map((s) => serviceCardHtml(s, servicePrice(s, currentPriceType), inCartSvc.get(s.code))).join("") + customCardHtml();
    if (foot) {
      foot.innerHTML = getServices().length
        ? `${data.length} dịch vụ · sửa danh sách, giá ở mục <b>Sửa chữa & Dịch vụ</b>`
        : `Chưa có dịch vụ nào trong danh sách: thêm ở mục <b>Sửa chữa & Dịch vụ</b> (hoặc bấm "Dịch vụ khác" để tự nhập)`;
    }
    return;
  }
  if (!data.length) {
    grid.innerHTML = `<div class="qp-empty"><i class="fa-solid fa-box-open"></i><p>Không có sản phẩm phù hợp (chỉ hiện hàng còn tồn)</p></div>`;
    if (foot) foot.textContent = "";
    return;
  }
  const inCart = new Map(cart.filter((i) => !i.is_service).map((i) => [i.sku, i.qty]));
  const inCartSvc = new Map(cart.filter((i) => i.is_service).map((i) => [i.sku, i.qty]));
  grid.innerHTML = data
    .slice(0, shown)
    .map((p) => {
      if (p._svc) return serviceCardHtml(p, servicePrice(p, currentPriceType), inCartSvc.get(p.code));
      const price = getPrice(p);
      const [condCls, condLabel] = COND[p.item_condition] || ["", ""];
      const stock = Number(p.stock) || 0;
      const qty = inCart.get(p.sku);
      return `<button class="qp-prod ${qty ? "in-cart" : ""}" data-sku="${escapeHtml(p.sku)}" title="${escapeHtml(p.name)}">
        <div class="qp-prod-main">
          <div class="qp-prod-name">${escapeHtml(p.name)}</div>
          <div class="qp-prod-sub">
            ${p.brand ? `<span class="qp-brand">${escapeHtml(p.brand)}</span>` : ""}
            ${condLabel ? `<span class="qp-cond ${condCls}">${condLabel}</span>` : ""}
            <span class="qp-sku">${escapeHtml(p.sku)}</span>
          </div>
        </div>
        ${qty ? `<span class="qp-incart"><i class="fa-solid fa-cart-shopping"></i> ${qty}</span>` : ""}
        <span class="qp-stock ${stock <= 2 ? "low" : ""}">Tồn ${stock}</span>
        <span class="qp-price">${fmtMoney(price)} <small>₫</small></span>
        <span class="qp-add"><i class="fa-solid fa-plus"></i></span>
      </button>`;
    })
    .join("");
  if (foot) {
    foot.innerHTML =
      data.length > shown
        ? `Đang hiện ${shown}/${data.length} sản phẩm · <a href="#" id="pos-show-more">Xem thêm</a>`
        : `${data.length} sản phẩm còn hàng`;
  }
}

function initFilters() {
  const search = document.getElementById("pos-search");
  const clear = document.getElementById("pos-search-clear");
  let t;
  search?.addEventListener("input", () => {
    clear.hidden = !search.value;
    clearTimeout(t);
    t = setTimeout(applyFilters, 120);
  });
  // Enter: nếu chỉ còn 1 sản phẩm (vd quét mã vạch / gõ đúng SKU) -> thêm luôn vào giỏ
  search?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    clearTimeout(t);
    applyFilters();
    const q = norm(search.value);
    const exact = lastList.find((p) => (p._svc ? norm(p.code) === q : norm(p.sku) === q || norm(p.serial_numbers).split(/[\s,;]+/).includes(q)));
    const pick = exact || (lastList.length === 1 ? lastList[0] : null);
    if (pick) {
      if (pick._svc) addServiceToCart(pick, servicePrice(pick, currentPriceType));
      else addToCart(pick, getPrice(pick));
      search.select();
    }
  });
  clear?.addEventListener("click", () => {
    search.value = "";
    clear.hidden = true;
    applyFilters();
    search.focus();
  });
  document.getElementById("pos-cond-filter")?.addEventListener("change", () => applyFilters());

  document.getElementById("pos-cat-chips")?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-cat]");
    if (!b) return;
    currentCat = b.dataset.cat;
    b.parentElement.querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    applyFilters();
  });

  const grid = document.getElementById("pos-product-list");
  grid?.addEventListener("click", async (e) => {
    const sv = e.target.closest("[data-svc]");
    if (sv) {
      if (sv.dataset.svc === CUSTOM_CODE) {
        const c = await askCustomService();
        if (c) addServiceToCart(null, c.price, { name: c.name, custom: true });
        return;
      }
      const s = getServices().find((x) => x.code === sv.dataset.svc);
      if (s) addServiceToCart(s, servicePrice(s, currentPriceType));
      return;
    }
    const card = e.target.closest(".qp-prod");
    if (!card) return;
    const p = allPosProducts.find((x) => x.sku === card.dataset.sku);
    if (p) addToCart(p, getPrice(p));
  });
  document.getElementById("pos-product-foot")?.addEventListener("click", (e) => {
    if (e.target.id !== "pos-show-more") return;
    e.preventDefault();
    shown += PAGE;
    renderPosProducts(lastList);
  });
  grid?.addEventListener("scroll", () => {
    if (lastList.length > shown && grid.scrollTop + grid.clientHeight > grid.scrollHeight - 200) {
      shown += PAGE;
      renderPosProducts(lastList);
    }
  });

  // Giá lẻ / giá thợ (khách thợ tự chuyển sang giá thợ)
  const btnRetail = document.getElementById("price-retail");
  const btnDealer = document.getElementById("price-dealer");
  const setType = (type) => {
    currentPriceType = type;
    btnRetail?.classList.toggle("active", type === "retail");
    btnDealer?.classList.toggle("active", type === "dealer");
    refreshCartPrices((sku, item) => {
      if (item?.is_service) {
        const s = getServices().find((x) => x.code === sku); // dịch vụ tự nhập: giữ giá đã gõ
        return s ? servicePrice(s, type) : null;
      }
      const p = allPosProducts.find((x) => x.sku === sku);
      return p ? getPrice(p, type) : null;
    });
    renderPosProducts(lastList);
  };
  btnRetail?.addEventListener("click", () => setType("retail"));
  btnDealer?.addEventListener("click", () => setType("dealer"));
  document.getElementById("pos-cus-type")?.addEventListener("change", (e) =>
    setType(e.target.value === "Khách thợ" ? "dealer" : "retail"),
  );

  // Cập nhật huy hiệu "đã trong giỏ"
  window.addEventListener("posCartChanged", () => renderPosProducts(lastList));

  // Phím tắt
  document.addEventListener("keydown", (e) => {
    const sell = document.getElementById("pos-sell-view");
    if (!sell || !sell.offsetParent || !sell.classList.contains("active-view")) return;
    if (document.querySelector(".qp-modal.show, #invoice-modal.active")) return;
    if (e.key === "F2") {
      e.preventDefault();
      search?.focus();
      search?.select();
    }
  });
}

export function setCurrentPriceType(type) {
  currentPriceType = type;
}

window.addEventListener("refreshPosProducts", () => {
  if (document.getElementById("pos-product-list")) loadPosProducts();
});

// Danh sách dịch vụ đổi (trang Sửa chữa & Dịch vụ / máy khác) -> nạp lại thẻ dịch vụ
window.addEventListener("refreshPosServices", async () => {
  if (!document.getElementById("pos-product-list")?.dataset.bound) return;
  await loadServices();
  renderCategoryChips();
  applyFilters({ resetPage: false });
});

// Trang Sửa chữa bấm "Tính tiền" (detail = phiếu sửa): đơn mới cho khách của phiếu, mở chip Dịch vụ
window.addEventListener("posStartRepair", async (ev) => {
  if (!document.getElementById("pos-sell-view")) return;
  document.getElementById("tab-pos-sell")?.click();
  if (await startRepairCheckout(ev.detail, { openServices: showServices })) document.getElementById("pos-search")?.focus();
});
