// DỊCH VỤ Ở QUẦY BÁN HÀNG: thẻ dịch vụ (sửa máy, cài Win...) bán chung hóa đơn với linh kiện, không trừ kho.
// + tính tiền cho phiếu nhận máy sửa (trang "Sửa chữa & Dịch vụ" -> nút "Tính tiền" -> quầy này).
import { escapeHtml as e, fmtMoney, parseMoney } from "../utils/utils.js";
import { showCustomAlert, showConfirm } from "../alert.js";
import { fetchServices, CUSTOM_CODE } from "../api/services.js";
import { cart, renderCart, resetOrderForm } from "./pos-cart.js";
import { bindMoneyInput } from "./pos-debt-pay.js";

export const SVC_CAT = "__dich_vu__"; // giá trị chip "Dịch vụ"
export { CUSTOM_CODE };

let services = [];
export const getServices = () => services;

/** Nạp dịch vụ đang làm. Máy chủ cũ chưa có API dịch vụ -> danh sách rỗng, quầy vẫn bán hàng bình thường */
export async function loadServices() {
  try {
    services = (await fetchServices()).filter((s) => s.active);
  } catch {
    services = [];
  }
  return services;
}

export function servicePrice(s, type) {
  const retail = Number(s.retail_price) || 0;
  return type === "dealer" ? Number(s.dealer_price) || retail : retail;
}

export function serviceCardHtml(s, price, qty) {
  return `<button class="qp-prod qp-svc ${qty ? "in-cart" : ""}" data-svc="${e(s.code)}" title="${e(s.name)}${s.note ? ` · ${e(s.note)}` : ""}">
    <div class="qp-prod-main">
      <div class="qp-prod-name">${e(s.name)}</div>
      <div class="qp-prod-sub">
        <span class="qp-svc-tag"><i class="fa-solid fa-screwdriver-wrench"></i> Dịch vụ</span>
        <span class="qp-sku">${e(s.code)}</span>
      </div>
    </div>
    ${qty ? `<span class="qp-incart"><i class="fa-solid fa-cart-shopping"></i> ${qty}</span>` : ""}
    <span class="qp-price">${fmtMoney(price)} <small>₫</small></span>
    <span class="qp-add"><i class="fa-solid fa-plus"></i></span>
  </button>`;
}

export const customCardHtml = () =>
  `<button class="qp-prod qp-svc qp-svc-custom" data-svc="${CUSTOM_CODE}" title="Dịch vụ chưa có trong danh sách: tự nhập tên và giá">
    <div class="qp-prod-main">
      <div class="qp-prod-name"><i class="fa-solid fa-pen-to-square"></i> Dịch vụ khác...</div>
      <div class="qp-prod-sub"><span class="qp-muted">Tự nhập tên, giá (vd: thay bản lề, hàn chân sạc)</span></div>
    </div>
    <span class="qp-add"><i class="fa-solid fa-plus"></i></span>
  </button>`;

/** Thêm dịch vụ vào giỏ (dịch vụ có sẵn bấm lại thì tăng số lượng; dịch vụ tự nhập luôn là dòng mới) */
export function addServiceToCart(s, price, { name, custom = false } = {}) {
  const existing = !custom && cart.find((i) => i.is_service && i.sku === s.code);
  if (existing) existing.qty += 1;
  else {
    cart.push({
      id: null,
      sku: custom ? CUSTOM_CODE : s.code,
      name: custom ? name : s.name,
      price,
      cost: custom ? 0 : Number(s.cost_price) || 0,
      qty: 1,
      stock: Infinity,
      is_service: true,
      serial_note: "",
      available_serials: "",
      warranty: custom ? "" : s.warranty || "",
    });
  }
  renderCart();
  const idx = existing ? cart.indexOf(existing) : cart.length - 1;
  const el = document.querySelector(`#pos-cart-body .qp-ci[data-idx="${idx}"]`);
  el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  el?.classList.add("flash");
}

/** Hộp nhập dịch vụ tự nhập: { name, price } hoặc null nếu hủy */
export function askCustomService() {
  return new Promise((resolve) => {
    document.getElementById("qp-svc-modal")?.remove();
    const wrap = document.createElement("div");
    wrap.id = "qp-svc-modal";
    wrap.className = "qp-modal";
    wrap.innerHTML = `
      <form class="qp-modal-box qp-svc-box" role="dialog" aria-modal="true" aria-labelledby="qp-svc-h" autocomplete="off">
        <div class="qp-modal-head">
          <div id="qp-svc-h"><i class="fa-solid fa-screwdriver-wrench"></i> Dịch vụ khác</div>
          <button type="button" class="qp-x" data-close aria-label="Đóng">&times;</button>
        </div>
        <div class="qp-modal-body qp-svc-form">
          <label>Tên dịch vụ<input type="text" id="qp-svc-name" maxlength="255" placeholder="vd: Thay bản lề laptop" /></label>
          <label>Giá (₫)<input type="text" id="qp-svc-price" class="qp-money-input" inputmode="numeric" placeholder="0" /></label>
          <small class="qp-muted">Dịch vụ hay làm thì thêm vào danh sách ở mục "Sửa chữa & Dịch vụ" để lần sau chọn nhanh.</small>
          <div class="qp-svc-err" id="qp-svc-err" role="alert"></div>
        </div>
        <div class="qp-modal-foot">
          <button type="button" class="qp-btn qp-btn-ghost" data-close>Hủy</button>
          <button type="submit" class="qp-btn qp-btn-primary"><i class="fa-solid fa-plus"></i> Thêm vào đơn</button>
        </div>
      </form>`;
    document.body.appendChild(wrap);
    const nameIn = wrap.querySelector("#qp-svc-name");
    const priceIn = wrap.querySelector("#qp-svc-price");
    bindMoneyInput(priceIn);
    requestAnimationFrame(() => wrap.classList.add("show"));
    setTimeout(() => nameIn.focus(), 30);

    const close = (val) => {
      document.removeEventListener("keydown", onKey, true);
      wrap.classList.remove("show");
      setTimeout(() => wrap.remove(), 200);
      resolve(val);
    };
    const onKey = (ev) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        close(null);
      }
    };
    document.addEventListener("keydown", onKey, true);
    wrap.addEventListener("click", (ev) => {
      if (ev.target === wrap || ev.target.closest("[data-close]")) close(null);
    });
    wrap.querySelector("form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const name = nameIn.value.trim().replace(/\s+/g, " ");
      if (!name) {
        wrap.querySelector("#qp-svc-err").textContent = "Nhập tên dịch vụ";
        return nameIn.focus();
      }
      close({ name: name.slice(0, 255), price: parseMoney(priceIn.value) });
    });
  });
}

// ================= TÍNH TIỀN PHIẾU SỬA =================
let repair = null; // { id, code, device, customer_name, customer_phone }
export const getLinkedRepair = () => repair;

function renderRepairBar() {
  const bar = document.getElementById("pos-repair-link");
  if (!bar) return;
  bar.hidden = !repair;
  if (!repair) return;
  bar.innerHTML = `<i class="fa-solid fa-screwdriver-wrench"></i>
    <div><b>Tính tiền phiếu sửa ${e(repair.code)}</b><small>${e(repair.device)} · ${e(repair.customer_name)}</small></div>
    <button type="button" class="qp-x" id="pos-repair-unlink" title="Bỏ liên kết (đơn này không gắn với phiếu sửa)">&times;</button>`;
}

export function clearLinkedRepair() {
  repair = null;
  renderRepairBar();
}

/**
 * Trang Sửa chữa bấm "Tính tiền": đơn mới với khách của phiếu, gắn phiếu vào đơn,
 * mở chip "Dịch vụ" để chọn dịch vụ / linh kiện đã thay. Thanh toán xong phiếu tự chuyển "Đã trả máy".
 */
export async function startRepairCheckout(t, { openServices } = {}) {
  const busy = cart.length || document.getElementById("pos-cus-name")?.value.trim();
  if (busy && (!repair || repair.id !== t.id)) {
    const ok = await showConfirm({
      title: "Làm mới đơn đang nhập?",
      message: `Quầy đang có đơn chưa thanh toán (${cart.length} món). Làm mới để tính tiền phiếu sửa ${t.code}?`,
      confirmText: "Làm mới & tính tiền",
      cancelText: "Giữ đơn đang nhập",
      type: "warning",
    });
    if (!ok) return false;
  }
  if (!repair || repair.id !== t.id) resetOrderForm();
  repair = { id: t.id, code: t.code, device: t.device, customer_name: t.customer_name, customer_phone: t.customer_phone };
  renderRepairBar();
  const name = document.getElementById("pos-cus-name");
  const phone = document.getElementById("pos-cus-phone");
  const note = document.getElementById("cart-note");
  if (name) name.value = t.customer_name || "";
  if (phone) {
    phone.value = t.customer_phone || "";
    phone.dispatchEvent(new Event("input")); // đúng SĐT khách quen -> tự chọn khách (hiện nợ cũ)
  }
  document.querySelectorAll("#pos-sell-view .qp-suggest").forEach((u) => (u.hidden = true));
  if (note && !note.value) note.value = `Sửa ${t.device} (phiếu ${t.code})`;
  openServices?.();
  // Tự điền dòng tiền sửa theo báo giá của phiếu (sửa lại giá trong giỏ nếu thực tế khác); bấm lần 2 không thêm trùng
  const price = Number(t.estimate) || 0;
  const lineName = `Sửa ${t.device || "máy"} (phiếu ${t.code})`.slice(0, 255);
  if (price > 0 && !cart.some((i) => i.is_service && i.name === lineName)) {
    addServiceToCart({ code: CUSTOM_CODE }, price, { name: lineName, custom: true });
    showCustomAlert(
      `Đã điền sẵn "${lineName}" = ${fmtMoney(price)} ₫ theo báo giá lúc nhận máy. Giá thực tế khác thì sửa trong giỏ, thêm linh kiện / dịch vụ nếu cần.`,
      "info",
      `Phiếu ${t.code}`,
    );
  } else if (price <= 0) {
    showCustomAlert("Phiếu chưa có báo giá: chọn dịch vụ / linh kiện đã thay để tính tiền.", "warning", `Phiếu ${t.code}`);
  }
  return true;
}

export function initRepairBar() {
  document.getElementById("pos-repair-link")?.addEventListener("click", (ev) => {
    if (ev.target.closest("#pos-repair-unlink")) clearLinkedRepair();
  });
  window.addEventListener("posOrderReset", clearLinkedRepair);
}
