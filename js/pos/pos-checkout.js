import { showCustomAlert } from "../alert.js";
import { openInvoiceModal } from "./../invoice.js";

const strToNum = (str) => parseInt(String(str).replace(/[^0-9]/g, "")) || 0;

function ensureDebtRow(paymentSelect) {
  let debtRow = document.getElementById("cart-debt-row");
  if (!debtRow && paymentSelect) {
    const anchor =
      paymentSelect.closest(".payment-method-row") ||
      paymentSelect.parentElement;
    if (anchor) {
      anchor.insertAdjacentHTML(
        "afterend",
        `
        <div
          class="summary-row"
          id="cart-debt-row"
          style="
            display: none;
            background: #fef2f2;
            padding: 8px 10px;
            border-radius: 6px;
            border: 1px dashed #fca5a5;
            margin-top: 8px;
            justify-content: space-between;
            align-items: center;
          "
        >
          <span style="color: #dc2626; font-weight: 600">Khách trả trước (VNĐ):</span>
          <div style="display: flex; align-items: center; gap: 10px">
            <input
              type="number"
              id="cart-amount-paid"
              value="0"
              min="0"
              class="input-number-right"
              style="width: 120px"
            />
            <span style="font-size: 12px; color: #64748b">
              Còn nợ: <strong id="cart-debt-amount" style="color: #dc2626">0 ₫</strong>
            </span>
          </div>
        </div>
        `,
      );
      debtRow = document.getElementById("cart-debt-row");
    }
  }
  return debtRow;
}

function syncDebtUi() {
  const paymentSelect = document.getElementById("cart-payment-method");
  if (!paymentSelect) return;

  const debtRow = ensureDebtRow(paymentSelect);
  const amountPaidInput = document.getElementById("cart-amount-paid");
  const debtAmountDisplay = document.getElementById("cart-debt-amount");
  const finalTotalEl = document.getElementById("cart-final-total");

  if (!debtRow || !amountPaidInput || !debtAmountDisplay) return;

  const isDebt = paymentSelect.value.toLowerCase().includes("nợ");
  if (isDebt) {
    debtRow.style.display = "flex";
    const finalTotal = strToNum(finalTotalEl?.textContent || "0");
    const paid = Math.max(0, Number(amountPaidInput.value) || 0);
    const remaining = Math.max(0, finalTotal - paid);
    debtAmountDisplay.textContent = remaining.toLocaleString("vi-VN") + " ₫";
  } else {
    debtRow.style.display = "none";
    amountPaidInput.value = 0;
    debtAmountDisplay.textContent = "0 ₫";
  }
}

if (!window.__posDebtListenersAttached) {
  window.__posDebtListenersAttached = true;

  document.addEventListener("change", (e) => {
    if (e.target && e.target.id === "cart-payment-method") {
      syncDebtUi();
    }
  });

  document.addEventListener("input", (e) => {
    if (
      e.target &&
      (e.target.id === "cart-amount-paid" || e.target.id === "cart-discount")
    ) {
      syncDebtUi();
    }
  });
}

export function initCheckout(getCart, clearCart) {
  let btnCheckout = document.getElementById("btn-checkout");
  if (!btnCheckout) return;

  const newBtn = btnCheckout.cloneNode(true);
  btnCheckout.parentNode.replaceChild(newBtn, btnCheckout);
  btnCheckout = newBtn;

  const finalTotalEl = document.getElementById("cart-final-total");
  if (finalTotalEl) {
    const observer = new MutationObserver(syncDebtUi);
    observer.observe(finalTotalEl, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }

  syncDebtUi();

  btnCheckout.addEventListener("click", async () => {
    const cart = getCart();

    if (cart.length === 0) {
      showCustomAlert(
        "Giỏ hàng đang trống! Vui lòng chọn linh kiện trước khi thanh toán.",
        "error",
      );
      return;
    }

    const outOfStockItems = cart.filter(
      (item) => item.stock !== undefined && item.qty > item.stock,
    );
    if (outOfStockItems.length > 0) {
      const errorMsg = outOfStockItems
        .map(
          (i) =>
            `- ${i.name} (Tồn: <b style="color:red">${i.stock}</b>, Đang chọn: <b>${i.qty}</b>)`,
        )
        .join("<br>");

      showCustomAlert(
        `<div style="text-align:left;"><b>Không đủ số lượng tồn kho:</b><br>${errorMsg}</div>`,
        "error",
      );
      return;
    }

    const rawCusName =
      document.getElementById("pos-cus-name")?.value.trim() || "";
    const cusName = rawCusName || "Khách lẻ";
    const cusPhone =
      document.getElementById("pos-cus-phone")?.value.trim() || "";
    const cusAddress =
      document.getElementById("pos-cus-address")?.value.trim() || "";
    const cusType =
      document.getElementById("pos-cus-type")?.value || "Khách lẻ";

    const paymentSelect = document.getElementById("cart-payment-method");
    const amountPaidInput = document.getElementById("cart-amount-paid");
    const paymentMethod = paymentSelect?.value || "Tiền mặt";
    const isDebt = paymentMethod.toLowerCase().includes("nợ");

    if (isDebt && (!rawCusName || rawCusName === "Khách lẻ") && !cusPhone) {
      showCustomAlert(
        "Vui lòng nhập Tên khách hàng hoặc Số điện thoại khi chọn Ghi nợ!",
        "error",
      );
      return;
    }

    const finalTotal = strToNum(finalTotalEl?.textContent || "0");
    const amountPaid = isDebt
      ? Math.max(0, Number(amountPaidInput?.value) || 0)
      : finalTotal;

    if (isDebt && amountPaid > finalTotal) {
      showCustomAlert(
        "Số tiền khách trả trước không được lớn hơn tổng hóa đơn!",
        "error",
      );
      return;
    }

    const debtAmount = isDebt ? Math.max(0, finalTotal - amountPaid) : 0;

    const totals = {
      subTotal: strToNum(
        document.getElementById("cart-subtotal")?.textContent || "0",
      ),
      discount: Number(document.getElementById("cart-discount")?.value) || 0,
      vatAmount: strToNum(
        document.getElementById("cart-vat-amount")?.textContent || "0",
      ),
      finalTotal,
      paymentMethod,
      amountPaid,
      debtAmount,
      note: document.getElementById("cart-note")?.value || "",
    };

    const customer = { cusName, cusPhone, cusAddress, cusType };

    await openInvoiceModal(cart, totals, customer, clearCart);
  });
}