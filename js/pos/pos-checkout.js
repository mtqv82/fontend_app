import { checkoutOrder } from "../api.js";
import { showCustomAlert } from "../alert.js";
import { openInvoiceModal } from "./../invoice.js";

const strToNum = (str) => parseInt(String(str).replace(/[^0-9]/g, "")) || 0;

function ensureDebtRow(paymentSelect) {
  let debtRow = document.getElementById("cart-debt-row");
  if (!debtRow && paymentSelect) {
    const anchor = paymentSelect.closest(".payment-method-row") || paymentSelect.parentElement;
    if (anchor) {
      anchor.insertAdjacentHTML(
        "afterend",
        `
        <div class="summary-row" id="cart-debt-row" style="display: none; background: #fff5f5; padding: 12px 15px; border-radius: 8px; border: 1px dashed #ef4444; margin-top: 15px; justify-content: space-between; align-items: center; box-shadow: 0 1px 2px rgba(0,0,0,0.05);">
          <span style="color: #ef4444; font-weight: 600; font-size: 14px;">Khách trả trước (VNĐ):</span>
          <div style="display: flex; align-items: center; gap: 15px;">
            <input 
              type="number" 
              id="cart-amount-paid" 
              value="0" 
              min="0" 
              class="input-number-right" 
              style="width: 140px; padding: 8px 12px; border: 1px solid #fca5a5; border-radius: 6px; text-align: right; font-weight: 600; color: #b91c1c; font-size: 15px; outline: none; transition: all 0.2s;" 
              onfocus="this.style.borderColor='#ef4444'; this.style.boxShadow='0 0 0 2px rgba(239,68,68,0.2)';" 
              onblur="this.style.borderColor='#fca5a5'; this.style.boxShadow='none';"
            />
            <span style="font-size: 14px; color: #64748b; min-width: 130px; text-align: right;">
              Còn nợ: <strong id="cart-debt-amount" style="color: #ef4444; font-size: 16px;">0 ₫</strong>
            </span>
          </div>
        </div>
        `
      );
      debtRow = document.getElementById("cart-debt-row");
    }
  }
  return debtRow;
}

function syncDebtUi() {
  try {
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
      const finalTotal = strToNum(finalTotalEl ? finalTotalEl.textContent : "0");
      const paid = Math.max(0, Number(amountPaidInput.value) || 0);
      const remaining = Math.max(0, finalTotal - paid);
      debtAmountDisplay.textContent = remaining.toLocaleString("vi-VN") + " ₫";
    } else {
      debtRow.style.display = "none";
      amountPaidInput.value = 0;
      debtAmountDisplay.textContent = "0 ₫";
    }
  } catch (err) {
    console.error("Lỗi giao diện nợ:", err);
  }
}

if (!window.__posDebtListenersAttached) {
  window.__posDebtListenersAttached = true;
  document.addEventListener("change", (e) => {
    if (e.target && e.target.id === "cart-payment-method") syncDebtUi();
  });
  document.addEventListener("input", (e) => {
    if (e.target && (e.target.id === "cart-amount-paid" || e.target.id === "cart-discount")) syncDebtUi();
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
    observer.observe(finalTotalEl, { childList: true, characterData: true, subtree: true });
  }

  syncDebtUi();

  btnCheckout.addEventListener("click", async (e) => {
    e.preventDefault();

    try {
      const cart = getCart();
      if (cart.length === 0) {
        showCustomAlert("Giỏ hàng đang trống! Vui lòng chọn linh kiện trước khi thanh toán.", "error");
        return;
      }

      const outOfStockItems = cart.filter((item) => item.stock !== undefined && item.qty > item.stock);
      if (outOfStockItems.length > 0) {
        showCustomAlert("Không đủ số lượng tồn kho!", "error");
        return;
      }

      // Lấy thông tin khách an toàn
      const elName = document.getElementById("pos-cus-name");
      const rawCusName = (elName && elName.value) ? elName.value.trim() : "";
      const cusName = rawCusName || "Khách lẻ";

      const elPhone = document.getElementById("pos-cus-phone");
      const cusPhone = (elPhone && elPhone.value) ? elPhone.value.trim() : "";

      const elAddress = document.getElementById("pos-cus-address");
      const cusAddress = (elAddress && elAddress.value) ? elAddress.value.trim() : "";

      const elType = document.getElementById("pos-cus-type");
      const cusType = (elType && elType.value) ? elType.value : "Khách lẻ";

      const paymentSelect = document.getElementById("cart-payment-method");
      const paymentMethod = (paymentSelect && paymentSelect.value) ? paymentSelect.value : "Tiền mặt";
      const isDebt = paymentMethod.toLowerCase().includes("nợ");

      if (isDebt && (!rawCusName || rawCusName === "Khách lẻ") && !cusPhone) {
        showCustomAlert("Vui lòng nhập Tên hoặc Số điện thoại khách khi chọn Ghi nợ!", "error");
        return;
      }

      const elFinal = document.getElementById("cart-final-total");
      const finalTotal = strToNum(elFinal ? elFinal.textContent : "0");

      const amountPaidInput = document.getElementById("cart-amount-paid");
      const amountPaid = isDebt ? Math.max(0, Number(amountPaidInput ? amountPaidInput.value : 0) || 0) : finalTotal;

      if (isDebt && amountPaid > finalTotal) {
        showCustomAlert("Số tiền trả trước không được lớn hơn tổng hóa đơn!", "error");
        return;
      }

      const debtAmount = isDebt ? Math.max(0, finalTotal - amountPaid) : 0;
      
      const elSub = document.getElementById("cart-subtotal");
      const elDiscount = document.getElementById("cart-discount");
      const elVat = document.getElementById("cart-vat-amount");
      const elNote = document.getElementById("cart-note");

      const totals = {
        subTotal: strToNum(elSub ? elSub.textContent : "0"),
        discount: Number(elDiscount ? elDiscount.value : 0) || 0,
        vatAmount: strToNum(elVat ? elVat.textContent : "0"),
        finalTotal,
        paymentMethod,
        amountPaid,
        debtAmount,
        note: (elNote && elNote.value) ? elNote.value : "",
      };

      const customer = { cusName, cusPhone, cusAddress, cusType };

      // Chạy mở Modal
      await openInvoiceModal(cart, totals, customer, {
        onSave: async (closeModal, btnSave) => {
          try {
            const orderData = {
              customer,
              totals,
              cart: cart.map((item) => ({
                sku: item.sku,
                name: item.name,
                price: item.price,
                qty: item.qty,
                cost: item.cost,
                warranty: item.warranty || "",
                serial_note: item.serial_note || "",
              })),
            };

            const result = await checkoutOrder(orderData);
            if (result.success) {
              showCustomAlert("Thanh toán & trừ kho thành công!", "success");
              window.dispatchEvent(new Event("refreshInvoiceHistory"));
              window.dispatchEvent(new Event("refreshCustomers"));
              closeModal();
              clearCart();

              if (elType) elType.value = "Khách lẻ";
              if (paymentSelect) {
                paymentSelect.selectedIndex = 0;
                paymentSelect.dispatchEvent(new Event("change", { bubbles: true }));
              }
              syncDebtUi();
              window.dispatchEvent(new Event("refreshPosProducts"));
            }
          } catch (error) {
            showCustomAlert(error.message, "error");
            btnSave.disabled = false;
            btnSave.innerHTML = '<i class="fa-solid fa-check"></i> Lưu & Hoàn Thành';
          }
        },
      });

    } catch (err) {
      alert("Phát hiện lỗi lúc bấm Thanh toán:\n" + err.message);
      console.error(err);
    }
  });
}