// file: pos-history-return-modal.js

import { fmtDate, escapeHtml } from "./../utils/utils.js";

export function showReturnedModal(returnedRows) {
  let oldModal = document.getElementById("return-modal-overlay");
  if (oldModal) oldModal.remove();

  const overlay = document.createElement("div");
  overlay.id = "return-modal-overlay";
  overlay.style.cssText = "position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(15, 23, 42, 0.6); z-index: 9999; display: flex; justify-content: center; align-items: center; backdrop-filter: blur(3px);";

  const tableRowsHTML = returnedRows.map(r => {
    return `
      <tr style="border-bottom: 1px solid #f1f5f9; background: #fafafa;">
        <td style="padding: 12px; color: #64748b; font-size: 13px;">${fmtDate(r.created_at)}</td>
        <td style="padding: 12px; font-weight: bold; color: #4338ca;">${escapeHtml(r.customer_name || "Khách lẻ")}<br><span style="font-weight: normal; color: #64748b; font-size: 12px;">${escapeHtml(r.customer_phone)}</span></td>
        <td style="padding: 12px;">${escapeHtml(r.product_name)}${Number(r.returned_qty) > 0 ? `<br><span style="font-size: 12px; color: #e11d48; font-style: italic;">Đã trả ${Number(r.returned_qty)} cái${r.returned_at ? " ngày " + fmtDate(r.returned_at) : ""}${Number(r.qty) > 0 ? " (còn giữ " + Number(r.qty) + ")" : ""}</span>` : ""} ${r.serials ? `<br><span style="font-size: 12px; color: #2563eb;">S/N: ${escapeHtml(r.serials)}</span>` : ""}</td>
        <td style="padding: 12px; color: #64748b; font-size: 13px;">${escapeHtml(r.invoice_note || "---")}</td>
      </tr>
    `;
  }).join("");

  overlay.innerHTML = `
    <div style="background: #fff; width: 90%; max-width: 900px; max-height: 85vh; border-radius: 12px; display: flex; flex-direction: column; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.25); overflow: hidden; animation: fadeIn 0.2s ease-out;">
      <div style="padding: 16px 24px; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: center; background: #fff1f2;">
        <h3 style="margin: 0; color: #be123c; font-size: 18px; display: flex; align-items: center; gap: 8px;">
          <i class="fa-solid fa-box-archive"></i> Danh Sách Hàng Đã Trả
        </h3>
        <button id="btn-close-return-modal" style="background: transparent; border: none; color: #94a3b8; cursor: pointer; font-size: 20px; transition: 0.2s;">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
      <div style="padding: 0; overflow-y: auto; flex: 1;">
        <table style="width: 100%; border-collapse: collapse; text-align: left;">
          <thead style="background: #f8fafc; position: sticky; top: 0; box-shadow: 0 1px 2px rgba(0,0,0,0.05);">
            <tr>
              <th style="padding: 12px; color: #64748b; font-size: 12px; border-bottom: 2px solid #e2e8f0;">NGÀY XỬ LÝ</th>
              <th style="padding: 12px; color: #64748b; font-size: 12px; border-bottom: 2px solid #e2e8f0;">KHÁCH HÀNG</th>
              <th style="padding: 12px; color: #64748b; font-size: 12px; border-bottom: 2px solid #e2e8f0;">THÔNG TIN SẢN PHẨM TRẢ</th>
              <th style="padding: 12px; color: #64748b; font-size: 12px; border-bottom: 2px solid #e2e8f0;">GHI CHÚ / LÝ DO</th>
            </tr>
          </thead>
          <tbody>
            ${tableRowsHTML}
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const closeBtn = overlay.querySelector("#btn-close-return-modal");
  const closeModal = () => overlay.remove();
  
  closeBtn.onclick = closeModal;
  overlay.onclick = (e) => {
    if (e.target === overlay) closeModal();
  };
}