import { escapeHtml, fmtMoney, parseMoney } from "../utils/utils.js";
import { showCustomAlert, showConfirm } from "../alert.js";
import { bindMoneyInput } from "./pos-debt-pay.js";

export let cart = [];
const SHOW_PROFIT = "qv_pos_show_profit";
export const COND_WARRANTY = { "Mới 100%": "24 Tháng", "Like New 99%": "12 Tháng", "Hàng Cũ (2nd)": "1 Tháng" };

const changed = () => window.dispatchEvent(new Event("posCartChanged"));

export function initCartEvents() {
  document.getElementById("cart-vat-check")?.addEventListener("change", updateCartTotals);
  bindMoneyInput(document.getElementById("cart-discount"), updateCartTotals);

  document.getElementById("btn-clear-cart")?.addEventListener("click", async () => {
    const hasData = cart.length || document.getElementById("pos-cus-name")?.value;
    if (hasData && !(await showConfirm({ title: "Làm mới đơn hàng?", message: "Xóa hết sản phẩm và thông tin khách đang nhập.", confirmText: "Làm mới", type: "warning" }))) return;
    resetOrderForm();
  });

  // Ẩn/hiện lãi (để khách đứng cạnh không thấy)
  const line = document.getElementById("cart-profit-line");
  const applyProfit = () => {
    const on = localStorage.getItem(SHOW_PROFIT) === "1";
    line?.classList.toggle("on", on);
    line?.querySelector("i")?.classList.toggle("fa-eye", on);
    line?.querySelector("i")?.classList.toggle("fa-eye-slash", !on);
  };
  line?.addEventListener("click", () => {
    localStorage.setItem(SHOW_PROFIT, localStorage.getItem(SHOW_PROFIT) === "1" ? "0" : "1");
    applyProfit();
  });
  applyProfit();

  // Sự kiện trong giỏ (gắn 1 lần, dùng ủy quyền)
  const body = document.getElementById("pos-cart-body");
  body?.addEventListener("click", (e) => {
    const row = e.target.closest(".qp-ci");
    if (!row) return;
    const item = cart[Number(row.dataset.idx)];
    if (!item) return;
    if (e.target.closest(".qp-ci-remove")) {
      cart.splice(Number(row.dataset.idx), 1);
      renderCart();
    } else if (e.target.closest(".qp-minus")) {
      if (item.qty > 1) item.qty--;
      else cart.splice(Number(row.dataset.idx), 1);
      renderCart();
    } else if (e.target.closest(".qp-plus")) {
      if (item.qty < item.stock) {
        item.qty++;
        renderCart();
      } else showCustomAlert(`Chỉ còn ${item.stock} sản phẩm trong kho!`);
    } else if (e.target.closest(".qp-sn-pick")) {
      const sn = e.target.closest(".qp-sn-pick").dataset.sn;
      const list = splitSerials(item.serial_note);
      const i = list.indexOf(sn);
      if (i >= 0) list.splice(i, 1);
      else list.push(sn);
      item.serial_note = list.join(", ");
      if (list.length > item.qty && list.length <= item.stock) item.qty = list.length;
      renderCart();
    }
  });
  body?.addEventListener("change", (e) => {
    const row = e.target.closest(".qp-ci");
    const item = row && cart[Number(row.dataset.idx)];
    if (!item) return;
    if (e.target.classList.contains("qp-ci-qty")) {
      let v = parseInt(e.target.value) || 1;
      if (v > item.stock) {
        v = item.stock;
        showCustomAlert(`Chỉ còn ${item.stock} sản phẩm trong kho!`);
      }
      item.qty = Math.max(v, 1);
      renderCart();
    } else if (e.target.classList.contains("qp-ci-price")) {
      item.price = parseMoney(e.target.value);
      renderCart();
    }
  });
  body?.addEventListener("input", (e) => {
    const row = e.target.closest(".qp-ci");
    const item = row && cart[Number(row.dataset.idx)];
    if (!item) return;
    if (e.target.classList.contains("qp-ci-sn")) item.serial_note = e.target.value;
    if (e.target.classList.contains("qp-ci-warranty")) item.warranty = e.target.value;
  });
  body?.addEventListener("focusin", (e) => {
    if (e.target.classList.contains("qp-ci-price")) e.target.select();
  });
}

const splitSerials = (s) =>
  String(s || "")
    .split(/[\n,;]+/)
    .map((x) => x.trim())
    .filter(Boolean);

export function addToCart(product, salePrice) {
  const existing = cart.find((i) => !i.is_service && i.sku === product.sku);
  if (existing) {
    if (existing.qty < Number(product.stock)) existing.qty += 1;
    else return showCustomAlert(`"${product.name}" chỉ còn ${product.stock} trong kho!`);
  } else {
    let rawSerials = product.serial_numbers || "";
    if (rawSerials === "null" || rawSerials === "undefined") rawSerials = "";
    cart.push({
      id: product.id,
      sku: product.sku,
      name: product.name,
      price: salePrice,
      cost: Number(product.cost_price) || 0,
      qty: 1,
      stock: Number(product.stock) || 0,
      serial_note: "",
      available_serials: String(rawSerials),
      warranty: product.warranty || COND_WARRANTY[product.item_condition] || "",
    });
  }
  renderCart();
  // Cuộn tới món vừa thêm
  const idx = cart.findIndex((i) => !i.is_service && i.sku === product.sku);
  const el = document.querySelector(`#pos-cart-body .qp-ci[data-idx="${idx}"]`);
  el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  el?.classList.add("flash");
}

/** Đổi giá lẻ/thợ: cập nhật giá các món trong giỏ */
export function refreshCartPrices(getPriceForSku) {
  let any = false;
  cart.forEach((i) => {
    const p = getPriceForSku(i.sku, i);
    if (p !== null && p !== undefined) {
      i.price = p;
      any = true;
    }
  });
  if (any) renderCart();
}

export function resetOrderForm() {
  cart.length = 0;
  ["pos-cus-name", "pos-cus-phone", "pos-cus-address", "cart-note", "cart-discount", "cart-amount-paid", "cart-cash-given"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const vat = document.getElementById("cart-vat-check");
  if (vat) vat.checked = false;
  const type = document.getElementById("pos-cus-type");
  if (type && type.value !== "Khách lẻ") {
    type.value = "Khách lẻ";
    type.dispatchEvent(new Event("change"));
  }
  window.dispatchEvent(new Event("posOrderReset"));
  renderCart();
}

export function renderCart() {
  const body = document.getElementById("pos-cart-body");
  if (!body) return;

  if (!cart.length) {
    body.innerHTML = `<div class="qp-cart-empty">
      <i class="fa-solid fa-cart-arrow-down"></i>
      <p>Chưa có sản phẩm</p>
      <small>Bấm vào sản phẩm bên trái, hoặc gõ mã / quét mã vạch rồi Enter</small>
    </div>`;
    updateCartTotals();
    changed();
    return;
  }

  body.innerHTML = cart
    .map((item, idx) => {
      const serials = splitSerials(item.available_serials);
      const picked = splitSerials(item.serial_note);
      const snChips = serials.length
        ? `<div class="qp-sn-chips">${serials
            .slice(0, 30)
            .map((s) => `<button type="button" class="qp-sn-pick ${picked.includes(s) ? "on" : ""}" data-sn="${escapeHtml(s)}">${escapeHtml(s)}</button>`)
            .join("")}</div>`
        : "";
      const needSn = serials.length && picked.length < item.qty;
      const svc = !!item.is_service; // dịch vụ: không giới hạn theo tồn kho, không serial
      return `<div class="qp-ci${svc ? " is-svc" : ""}" data-idx="${idx}">
        <div class="qp-ci-top">
          <span class="qp-ci-no">${idx + 1}</span>
          <span class="qp-ci-name">${svc ? `<span class="qp-svc-tag" title="Dịch vụ: không trừ kho"><i class="fa-solid fa-screwdriver-wrench"></i> DV</span> ` : ""}${escapeHtml(item.name)}</span>
          <button class="qp-ci-remove" title="Bỏ khỏi đơn"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="qp-ci-mid">
          <input class="qp-ci-price" value="${fmtMoney(item.price)}" inputmode="numeric" title="Sửa giá bán" />
          <div class="qp-qty">
            <button class="qp-minus" type="button">−</button>
            <input type="number" class="qp-ci-qty" value="${item.qty}" min="1"${svc ? "" : ` max="${item.stock}"`} />
            <button class="qp-plus" type="button">+</button>
          </div>
          <b class="qp-ci-total">${fmtMoney(item.price * item.qty)} ₫</b>
        </div>
        <div class="qp-ci-bot">
          <input class="qp-ci-sn ${needSn ? "need" : ""}" value="${escapeHtml(item.serial_note)}" placeholder="${svc ? "Ghi chú (vd: Win 11 Pro, thay keo MX4)" : serials.length ? `Serial (chọn bên dưới, cần ${item.qty})` : "Serial / ghi chú"}" />
          <input class="qp-ci-warranty" value="${escapeHtml(item.warranty)}" placeholder="BH" title="Bảo hành" />
        </div>
        ${snChips}
      </div>`;
    })
    .join("");

  updateCartTotals();
  changed();
}

/** Tính tổng đơn hiện tại (dùng cho thanh toán) */
export function getCartTotals() {
  let count = 0, subTotal = 0, cost = 0;
  cart.forEach((i) => {
    count += i.qty;
    subTotal += i.price * i.qty;
    cost += i.cost * i.qty;
  });
  const discount = Math.min(parseMoney(document.getElementById("cart-discount")?.value), subTotal);
  const vat = document.getElementById("cart-vat-check")?.checked ? Math.round((subTotal - discount) * 0.015) : 0;
  const finalTotal = subTotal - discount + vat;
  const profit = subTotal - discount - cost;
  return { count, subTotal, discount, vatAmount: vat, finalTotal, cost, profit };
}

export function updateCartTotals() {
  const t = getCartTotals();
  const set = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };
  set("cart-count", t.count);
  set("cart-subtotal", fmtMoney(t.subTotal) + " ₫");
  set("cart-vat-amount", fmtMoney(t.vatAmount) + " ₫");
  set("cart-final-total", fmtMoney(t.finalTotal) + " ₫");
  set("cart-profit", fmtMoney(t.profit) + " ₫");
  set("cart-margin-percent", (t.finalTotal > 0 ? ((t.profit / (t.subTotal - t.discount || 1)) * 100).toFixed(1) : 0) + "%");
  const btn = document.getElementById("btn-checkout");
  if (btn) btn.disabled = !cart.length;
  window.dispatchEvent(new Event("posTotalsChanged"));
}
