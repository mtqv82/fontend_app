// THANH TOÁN: chọn hình thức (tiền mặt / chuyển khoản / ghi nợ) -> xem trước hóa đơn -> lưu & in
import { checkoutOrder } from "../api.js";
import { showCustomAlert } from "../alert.js";
import { openInvoiceModal } from "../invoice.js";
import { fmtMoney, parseMoney } from "../utils/utils.js";
import { getCartTotals, resetOrderForm } from "./pos-cart.js";
import { getSelectedCustomer } from "./pos-customer.js";
import { getLinkedRepair } from "./pos-service.js";
import { bindMoneyInput } from "./pos-debt-pay.js";

const val = (id) => document.getElementById(id)?.value?.trim() || "";
const isDebtMethod = (m) => m.toLowerCase().includes("nợ");

function currentMethod() {
  return val("cart-payment-method") || "Tiền mặt";
}

/** Cập nhật ô "Khách đưa / trả lại" và "Trả trước / còn nợ" theo tổng đơn */
function syncPayUi() {
  const method = currentMethod();
  const debtMode = isDebtMethod(method);
  const t = getCartTotals();
  const cashRow = document.getElementById("cart-cash-row");
  const debtRow = document.getElementById("cart-debt-row");
  if (cashRow) cashRow.hidden = method !== "Tiền mặt";
  if (debtRow) debtRow.hidden = !debtMode;

  const given = parseMoney(val("cart-cash-given"));
  const change = document.getElementById("cart-cash-change");
  if (change) {
    const diff = given - t.finalTotal;
    change.textContent = given ? (diff >= 0 ? fmtMoney(diff) + " ₫" : "thiếu " + fmtMoney(-diff) + " ₫") : "0 ₫";
    change.classList.toggle("qp-red", given > 0 && diff < 0);
  }

  const paidEl = document.getElementById("cart-amount-paid");
  const paid = parseMoney(paidEl?.value);
  paidEl?.classList.toggle("invalid", paid > t.finalTotal);
  const debt = Math.max(t.finalTotal - paid, 0);
  const debtEl = document.getElementById("cart-debt-amount");
  if (debtEl) debtEl.textContent = fmtMoney(debt) + " ₫";

  const prev = Number(getSelectedCustomer()?.total_debt) || 0;
  const totalLine = document.getElementById("cart-debt-total-line");
  if (totalLine) totalLine.hidden = !prev;
  const totalEl = document.getElementById("cart-debt-total");
  if (totalEl) totalEl.textContent = fmtMoney(prev + debt) + " ₫";

  const btn = document.getElementById("btn-checkout");
  const label = btn?.querySelector("span");
  if (label) label.textContent = debtMode ? "Ghi nợ & xuất hóa đơn" : "Thanh toán";
  btn?.classList.toggle("is-debt", debtMode);
}

function setMethod(method) {
  const hidden = document.getElementById("cart-payment-method");
  if (hidden) hidden.value = method;
  document.querySelectorAll("#pos-pay-methods button").forEach((b) => b.classList.toggle("active", b.dataset.method === method));
  if (!isDebtMethod(method)) {
    const paid = document.getElementById("cart-amount-paid");
    if (paid) paid.value = "";
  }
  syncPayUi();
  if (isDebtMethod(method)) setTimeout(() => document.getElementById("cart-amount-paid")?.focus(), 30);
}

export function initCheckout(getCart, clearCart) {
  document.getElementById("pos-pay-methods")?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-method]");
    if (b) setMethod(b.dataset.method);
  });
  bindMoneyInput(document.getElementById("cart-cash-given"), syncPayUi);
  bindMoneyInput(document.getElementById("cart-amount-paid"), syncPayUi);
  ["posTotalsChanged", "posCustomerChanged"].forEach((ev) => window.addEventListener(ev, syncPayUi));
  window.addEventListener("posOrderReset", () => setMethod("Tiền mặt"));

  const btn = document.getElementById("btn-checkout");
  btn?.addEventListener("click", () => startCheckout(getCart, clearCart));

  document.addEventListener("keydown", (e) => {
    if (e.key !== "F9") return;
    const sell = document.getElementById("pos-sell-view");
    if (!sell?.classList.contains("active-view") || !sell.offsetParent) return;
    if (document.querySelector(".qp-modal.show, #invoice-modal.active")) return;
    e.preventDefault();
    startCheckout(getCart, clearCart);
  });
  syncPayUi();
}

async function startCheckout(getCart, clearCart) {
  const cart = getCart();
  if (!cart.length) return showCustomAlert("Đơn hàng đang trống — hãy chọn sản phẩm trước.", "warning");
  const over = cart.find((i) => i.qty > i.stock);
  if (over) return showCustomAlert(`"${over.name}" chỉ còn ${over.stock} trong kho!`, "error");

  // Serial chọn phải đủ (nếu sản phẩm có quản lý serial)
  const snShort = cart.find((i) => {
    const avail = String(i.available_serials || "").split(/[\n,;]+/).filter((s) => s.trim());
    const picked = String(i.serial_note || "").split(/[\n,;]+/).filter((s) => s.trim());
    const real = picked.filter((x) => avail.some((v) => v.trim() === x.trim()));
    return real.length > 0 && real.length !== i.qty;
  });
  if (snShort) return showCustomAlert(`"${snShort.name}": số serial đã chọn khác số lượng bán (${snShort.qty}).`, "warning");

  const sel = getSelectedCustomer();
  const rawName = val("pos-cus-name");
  const cusPhone = val("pos-cus-phone");
  const customer = {
    customerId: sel?.id || null,
    cusName: rawName || "Khách lẻ",
    cusPhone,
    cusAddress: val("pos-cus-address"),
    cusType: val("pos-cus-type") || "Khách lẻ",
  };

  const method = currentMethod();
  const debtMode = isDebtMethod(method);
  const t = getCartTotals();
  const amountPaid = debtMode ? parseMoney(val("cart-amount-paid")) : t.finalTotal;
  if (debtMode && amountPaid > t.finalTotal) return showCustomAlert("Số tiền trả trước lớn hơn tổng hóa đơn!", "error");
  const debtAmount = debtMode ? t.finalTotal - amountPaid : 0;
  if (debtAmount > 0 && !rawName && !cusPhone) {
    document.getElementById("pos-cus-name")?.focus();
    return showCustomAlert("Ghi nợ cần có tên hoặc số điện thoại khách để theo dõi công nợ.", "warning");
  }

  const totals = {
    subTotal: t.subTotal,
    discount: t.discount,
    vatAmount: t.vatAmount,
    finalTotal: t.finalTotal,
    paymentMethod: method,
    amountPaid,
    debtAmount,
    note: val("cart-note"),
  };
  const items = cart.map((i) => ({ ...i }));
  const repair = getLinkedRepair(); // đơn tính tiền cho phiếu nhận máy sửa
  let saved = false;

  await openInvoiceModal({
    mode: "new",
    items,
    totals,
    customer,
    debt: { paid: amountPaid, debt: debtAmount, previousDebt: Number(sel?.total_debt) || 0 },
    onSave: async () => {
      const result = await checkoutOrder({
        customer,
        totals,
        cart: items.map((i) => ({
          sku: i.sku,
          name: i.name,
          price: i.price,
          qty: i.qty,
          warranty: i.warranty || "",
          serial_note: i.serial_note || "",
          is_service: !!i.is_service, // dịch vụ: không trừ kho
        })),
        repair_ticket_id: repair?.id || null,
      });
      if (!result?.success) throw new Error(result?.error || "Lưu đơn thất bại");
      saved = true;
      // Đơn đã lưu: làm mới quầy ngay (modal vẫn mở để in)
      clearCart();
      resetOrderForm();
      ["refreshInvoiceHistory", "refreshCustomers", "refreshPosProducts", "refreshDebts", "refreshRepairs"].forEach((ev) => window.dispatchEvent(new Event(ev)));
      showCustomAlert(
        (result.debtAmount > 0 ? `Đã lưu HĐ #${result.invoiceId} — ghi nợ ${fmtMoney(result.debtAmount)} ₫` : `Đã lưu HĐ #${result.invoiceId}`) +
          (result.repairCode ? `. Phiếu sửa ${result.repairCode}: đã trả máy.` : ""),
        "success",
      );
      return result;
    },
    onClose: () => {
      if (saved) document.getElementById("pos-search")?.focus();
    },
  });
}
