// file: pos-history-ui.js

import { fmtMoney, fmtDate, stripHtml, escapeAttr, escapeHtml } from "../utils/utils.js";
import { showReturnedModal } from "./pos-history-return-modal.js";

export function renderInvoiceTable(rows) {
  const tbody = document.querySelector("#pos-history-view tbody");
  if (!tbody) return;

  const mainRows = [];
  const returnedRows = [];

  (rows || []).forEach((r) => {
    const prodName = r.product_name || "";
    // returned_qty: cột mới; kiểm tra chữ "đã trả"/<strike> để tương thích dữ liệu cũ
    const isReturned =
      Number(r.returned_qty) > 0 ||
      prodName.toLowerCase().includes("đã trả") ||
      prodName.toLowerCase().includes("<strike>");
    
    if (isReturned) {
      returnedRows.push(r);
    } else {
      mainRows.push(r);
    }
  });

  const tableEl = document.querySelector("#pos-history-view table");
  let returnWrap = document.getElementById("return-wrap-btn");
  
  if (!returnWrap && tableEl) {
    returnWrap = document.createElement("div");
    returnWrap.id = "return-wrap-btn";
    returnWrap.style.cssText = "display: flex; justify-content: flex-end; margin-bottom: 12px;";
    tableEl.parentNode.insertBefore(returnWrap, tableEl);
  }

  if (returnWrap) {
    if (returnedRows.length > 0) {
      returnWrap.innerHTML = `
        <button id="btn-open-return-modal" style="background: #fff1f2; color: #e11d48; border: 1px solid #fecdd3; padding: 8px 16px; border-radius: 8px; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 8px; font-size: 13px; transition: 0.2s; box-shadow: 0 2px 4px rgba(0,0,0,0.05);">
          <i class="fa-solid fa-rotate-left"></i> Lịch sử hàng đã trả (${returnedRows.length})
        </button>`;
      document.getElementById("btn-open-return-modal").onclick = () => showReturnedModal(returnedRows);
    } else {
      returnWrap.innerHTML = "";
    }
  }

  if (mainRows.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="16" style="text-align:center; padding: 40px; color:#64748b; font-size: 15px;">
          <i class="fa-solid fa-box-open" style="font-size: 32px; display:block; margin-bottom: 12px; color: #cbd5e1;"></i> 
          Chưa có hóa đơn nào phù hợp!
        </td>
      </tr>`;
    return;
  }

  const processedInvoices = new Set();

  tbody.innerHTML = mainRows
    .map((r) => {
      const qty = Number(r.qty) || 0;
      const price = Number(r.price) || 0;
      const cost = Number(r.cost_price) || 0;
      const lineTotal = price * qty;

      let discount = 0;
      if (!processedInvoices.has(r.invoice_id)) {
        discount = Number(r.discount) || 0;
        processedInvoices.add(r.invoice_id);
      }

      const remaining = Math.max(lineTotal - discount, 0);
      const profit = (price - cost) * qty - discount;

      const prodName = r.product_name || "";
      const safeProdNameAttr = escapeAttr(stripHtml(prodName));
      const serials = r.serials || "";
      const safeSerials = escapeAttr(serials);
      const safeCategory = escapeAttr(r.category || "Linh kiện");

      const itemDesc = serials
        ? `<span class="cell-content" style="display:block; font-weight: 600; color: #1e293b; font-size: 13.5px; white-space: normal;" title="${safeProdNameAttr}">${escapeHtml(prodName)}</span>
           <span style="font-size: 12px; color: #2563eb; background: #eff6ff; padding: 2px 6px; border-radius: 4px; margin-top: 4px; display: inline-block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 180px;" title="${safeSerials}">
             <i class="fa-solid fa-barcode"></i> S/N: ${safeSerials}
           </span>`
        : `<span class="cell-content" style="font-weight: 600; color: #1e293b; font-size: 13.5px; display: block; white-space: normal;" title="${safeProdNameAttr}">${escapeHtml(prodName)}</span>`;

      const profitUI = profit > 0
          ? `<span style="background: #dcfce7; color: #15803d; padding: 4px 8px; border-radius: 6px; font-weight: bold; font-size: 13px;">+${fmtMoney(profit)}</span>`
          : profit < 0
          ? `<span style="background: #fee2e2; color: #b91c1c; padding: 4px 8px; border-radius: 6px; font-weight: bold; font-size: 13px;">${fmtMoney(profit)}</span>`
          : `<span style="background: #f1f5f9; color: #475569; padding: 4px 8px; border-radius: 6px; font-weight: bold; font-size: 13px;">0</span>`;

      const cusName = r.customer_name || "Khách lẻ";
      const cusPhone = r.customer_phone || "";
      const cusAddress = r.customer_address || "";
      const warranty = r.warranty || "";
      const note = r.invoice_note || "";

      return `
      <tr style="border-bottom: 1px solid #e2e8f0; background: #ffffff;">
        <td style="padding: 14px 10px; color: #64748b; font-size: 13px;">${fmtDate(r.created_at)}</td>
        
        <td style="padding: 14px 10px; position: relative; max-width: 120px; cursor: pointer;" class="editable-cell" data-id="${r.invoice_id}" data-field="customer_name" data-val="${escapeAttr(cusName)}">
          <span class="cell-content" style="font-weight: bold; color: #4338ca; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escapeAttr(cusName)}">${escapeAttr(cusName)}</span>
        </td>
        
        <td style="padding: 14px 10px; position: relative; color: #475569; font-size: 13px; cursor: pointer;" class="editable-cell" data-id="${r.invoice_id}" data-field="customer_phone" data-val="${escapeAttr(cusPhone)}">
           <div class="cell-content">${escapeAttr(cusPhone) || "---"}</div>
        </td>
        
        <td style="padding: 14px 10px; position: relative; color: #475569; font-size: 13px; max-width: 120px; cursor: pointer;" class="editable-cell" data-id="${r.invoice_id}" data-field="customer_address" data-val="${escapeAttr(cusAddress)}">
           <div class="cell-content" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escapeAttr(cusAddress)}">${escapeAttr(cusAddress) || "---"}</div>
        </td>
        
        <td style="padding: 14px 10px; position: relative; cursor: pointer;" class="editable-cell" data-id="${r.detail_id || r.invoice_id}" data-field="category" data-val="${safeCategory}">
          <span class="cell-content" style="background: #f8fafc; border: 1px solid #e2e8f0; padding: 3px 8px; border-radius: 4px; font-size: 12px; color: #64748b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: inline-block; max-width: 80px;" title="${safeCategory}">${safeCategory}</span>
        </td>
        
        <td style="padding: 14px 10px; position: relative; cursor: pointer;" class="editable-cell" data-id="${r.detail_id || r.invoice_id}" data-field="product_name" data-val="${escapeAttr(prodName)}">
          ${itemDesc}
        </td>
        
        <td style="padding: 14px 10px; position: relative; text-align:center; font-weight: bold; color: #0f172a; cursor: pointer;" class="editable-cell" data-id="${r.detail_id || r.invoice_id}" data-field="qty" data-val="${qty}">
           <div class="cell-content">${qty}</div>
        </td>
        
        <td style="padding: 14px 10px; position: relative; text-align:right; color: #475569; cursor: pointer;" class="editable-cell" data-id="${r.detail_id || r.invoice_id}" data-field="price" data-val="${price}">
           <div class="cell-content">${fmtMoney(price)}</div>
        </td>
        
        <td style="padding: 14px 10px; text-align:right; font-weight: 600; color: #0f172a;">${fmtMoney(lineTotal)}</td>
        
        <td style="padding: 14px 10px; position: relative; text-align:right; color: ${discount > 0 ? '#ea580c' : '#94a3b8'}; font-size: 13px; cursor: pointer;" class="editable-cell" data-id="${r.invoice_id}" data-field="discount" data-val="${discount}">
           <div class="cell-content">${discount > 0 ? "-" + fmtMoney(discount) : "0"}</div>
        </td>
        
        <td style="padding: 14px 10px; text-align:right; font-weight: bold; color: #be123c; font-size: 14px;">${fmtMoney(remaining)}</td>
        
        <td style="padding: 14px 10px; position: relative; text-align:center; font-size: 13px; color: #64748b; cursor: pointer;" class="editable-cell" data-id="${r.invoice_id}" data-field="warranty" data-val="${escapeAttr(warranty)}">
           <div class="cell-content">${escapeAttr(warranty) || "---"}</div>
        </td>
        
        <td style="padding: 14px 10px; position: relative; font-size: 13px; color: #64748b; max-width: 150px; cursor: pointer;" class="editable-cell" data-id="${r.invoice_id}" data-field="invoice_note" data-val="${escapeAttr(note)}">
          <div class="cell-content" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border-bottom: 1px dashed #cbd5e1; padding-bottom: 2px;" title="${escapeAttr(note)}">${escapeAttr(note) || "<em style='color:#cbd5e1;'>Thêm ghi chú...</em>"}</div>
        </td>
        
        <td style="padding: 14px 10px; text-align:right; color: #94a3b8;">0</td>
        
        <td style="padding: 14px 10px; position: relative; text-align:right; color: #94a3b8; font-size: 13px; cursor: pointer;" class="editable-cell" data-id="${r.detail_id || r.invoice_id}" data-field="cost_price" data-val="${cost}">
           <div class="cell-content">${fmtMoney(cost * qty)}</div>
        </td>
        
        <td style="padding: 14px 10px; text-align:right;">${profitUI}</td>
      </tr>
    `;
    })
    .join("");
}