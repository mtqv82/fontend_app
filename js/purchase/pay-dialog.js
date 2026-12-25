// Hộp "Trả nợ": hỏi số tiền, cách trả. Trả về { amount, payment_method, note } hoặc null nếu bỏ.
import { escapeHtml, fmtMoney, parseMoney } from "../utils/utils.js";

export function askPayment(title, debt) {
  return new Promise((resolve) => {
    const box = document.createElement("div");
    box.className = "po-modal";
    box.style.zIndex = 9100;
    box.innerHTML = `<div class="po-modal-box" style="width: min(420px, 100%)">
      <div class="po-modal-head"><h3>${escapeHtml(title)}</h3></div>
      <div class="po-edit-grid" style="grid-template-columns: 1fr">
        <label>Số tiền trả (đang nợ ${fmtMoney(debt)} đ)<input data-k="amount" inputmode="numeric" value="${fmtMoney(debt)}"></label>
        <label>Cách trả<select data-k="method"><option>Tiền mặt</option><option>Chuyển khoản</option></select></label>
        <label>Ghi chú<input data-k="note"></label>
      </div>
      <div class="po-modal-foot">
        <button type="button" class="btn btn-light" data-k="no">Bỏ</button>
        <button type="button" class="btn btn-purple" data-k="ok">Trả nợ</button>
      </div>
    </div>`;
    const q = (k) => box.querySelector(`[data-k="${k}"]`);
    const close = (result) => {
      box.remove();
      resolve(result);
    };
    q("no").addEventListener("click", () => close(null));
    q("ok").addEventListener("click", () => {
      const amount = parseMoney(q("amount").value);
      if (!amount) return q("amount").focus();
      close({ amount, payment_method: q("method").value, note: q("note").value.trim() });
    });
    document.body.appendChild(box);
    q("amount").select();
  });
}
