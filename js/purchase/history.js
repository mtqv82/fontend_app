// Tab "Lịch sử phiếu" + cửa sổ chi tiết / hủy / in phiếu
import { fetchPurchases, fetchPurchaseDetail, cancelPurchase } from "../api/purchases.js";
import { getSettings } from "../api.js";
import { showCustomAlert, showConfirm } from "../alert.js";
import { escapeHtml, fmtMoney } from "../utils/utils.js";
import { TYPE_LABELS, money, fmtDateTime, debounce, moneyToWords, invalidateProducts } from "./shared.js";

const $ = (id) => document.getElementById(id);
let current = null; // phiếu đang mở trong cửa sổ chi tiết
let onChanged = () => {};

export function initPurchaseHistory({ onChangedCallback } = {}) {
  if (onChangedCallback) onChanged = onChangedCallback;
  const reload = debounce(loadPurchaseHistory, 300);
  ["po-h-type", "po-h-from", "po-h-to"].forEach((id) => $(id).addEventListener("change", reload));
  $("po-h-q").addEventListener("input", reload);

  $("po-h-tbody").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-po-id]");
    if (btn) openPurchaseDetail(Number(btn.dataset.poId));
  });

  $("po-detail-close").addEventListener("click", closeDetail);
  $("po-detail-modal").addEventListener("click", (e) => e.target.id === "po-detail-modal" && closeDetail());
  $("po-detail-cancel").addEventListener("click", doCancel);
  $("po-detail-print").addEventListener("click", () => current && printPurchase(current));
}

export async function loadPurchaseHistory() {
  const tbody = $("po-h-tbody");
  tbody.innerHTML = `<tr><td colspan="10" class="empty-state">Đang tải...</td></tr>`;
  try {
    const rows = await fetchPurchases({
      type: $("po-h-type").value,
      from: $("po-h-from").value,
      to: $("po-h-to").value,
      q: $("po-h-q").value.trim(),
    });
    const active = rows.filter((r) => r.status !== "CANCELLED");
    $("po-h-summary").innerHTML =
      `${rows.length} phiếu · Tổng nhập <b>${money(active.reduce((s, r) => s + Number(r.total_amount), 0))}</b>` +
      ` · Còn nợ <b style="color:#dc2626">${money(active.reduce((s, r) => s + Number(r.debt_amount), 0))}</b>`;
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="10" class="empty-state">Chưa có phiếu nào.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows
      .map((r) => {
        const cancelled = r.status === "CANCELLED";
        return `<tr class="${cancelled ? "po-row-cancelled" : ""}">
          <td><b>${escapeHtml(r.code)}</b></td>
          <td style="white-space:nowrap">${fmtDateTime(r.created_at)}</td>
          <td><span class="po-type-badge ${escapeHtml(r.type)}">${TYPE_LABELS[r.type] || escapeHtml(r.type)}</span></td>
          <td>${escapeHtml(r.partner_name)}${r.partner_phone ? `<br><small>${escapeHtml(r.partner_phone)}</small>` : ""}</td>
          <td class="po-items-cell">${escapeHtml(r.items_summary || "")}</td>
          <td class="po-num"><b>${fmtMoney(r.total_amount)}</b></td>
          <td class="po-num">${fmtMoney(r.paid_amount)}</td>
          <td class="po-num ${Number(r.debt_amount) > 0 ? "po-debt" : ""}">${fmtMoney(r.debt_amount)}</td>
          <td>${cancelled ? `<span class="po-status-cancel">Đã hủy</span>` : `<span class="po-status-ok">Đã nhập kho</span>`}</td>
          <td><button class="btn btn-light" data-po-id="${r.id}"><i class="fa-solid fa-eye"></i> Xem / In</button></td>
        </tr>`;
      })
      .join("");
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="10" class="empty-state">${escapeHtml(err.message)}</td></tr>`;
  }
}

export async function openPurchaseDetail(id) {
  try {
    current = await fetchPurchaseDetail(id);
  } catch (err) {
    return showCustomAlert(err.message, "error");
  }
  const po = current;
  const cancelled = po.status === "CANCELLED";
  $("po-detail-title").innerHTML =
    `${po.type === "BUYBACK" ? "Phiếu thu mua" : "Phiếu nhập"} <b>${escapeHtml(po.code)}</b>` +
    (cancelled ? ` <span class="po-status-cancel">(đã hủy ${fmtDateTime(po.cancelled_at)})</span>` : "");
  const info = [
    ["Ngày", fmtDateTime(po.created_at)],
    [po.type === "BUYBACK" ? "Người bán" : "Nhà cung cấp", po.partner_name],
    ["SĐT", po.partner_phone || "—"],
    ...(po.type === "BUYBACK" ? [["CCCD", po.partner_id_card || "—"], ["Địa chỉ", po.partner_address || "—"]] : []),
    ["Thanh toán", po.payment_method],
    ["Ghi chú", po.note || "—"],
  ];
  $("po-detail-body").innerHTML = `
    <div class="po-detail-info">${info.map(([k, v]) => `<div>${k}: <b>${escapeHtml(v)}</b></div>`).join("")}</div>
    <table class="data-table">
      <thead><tr><th>Mã</th><th>Sản phẩm</th><th>Tình trạng</th><th>Serial</th>
        <th class="po-num">SL</th><th class="po-num">Giá nhập</th><th class="po-num">Thành tiền</th><th class="po-num">Tồn hiện tại</th></tr></thead>
      <tbody>${po.items
        .map(
          (i) => `<tr><td><small>${escapeHtml(i.product_sku)}</small></td>
          <td>${i.is_new_product ? `<span class="po-tag po-tag-new">Mới</span>` : ""}${escapeHtml(i.product_name)}</td>
          <td><small>${escapeHtml(i.item_condition || "")}</small></td>
          <td><small>${escapeHtml(i.serials || "")}</small></td>
          <td class="po-num">${i.qty}</td><td class="po-num">${fmtMoney(i.cost_price)}</td>
          <td class="po-num"><b>${fmtMoney(i.qty * i.cost_price)}</b></td>
          <td class="po-num">${i.current_stock ?? "<small>đã xóa</small>"}</td></tr>`,
        )
        .join("")}</tbody>
    </table>
    <div style="text-align:right;margin-top:12px;font-size:14px;line-height:1.8">
      Tổng tiền: <b style="font-size:18px;color:#6366f1">${money(po.total_amount)}</b><br>
      Đã trả: <b>${money(po.paid_amount)}</b>
      ${Number(po.debt_amount) > 0 ? `<br>Còn nợ: <b class="po-debt">${money(po.debt_amount)}</b>` : ""}
    </div>`;
  $("po-detail-cancel").style.display = cancelled ? "none" : "";
  $("po-detail-modal").style.display = "flex";
}

function closeDetail() {
  $("po-detail-modal").style.display = "none";
  current = null;
}

async function doCancel() {
  if (!current) return;
  const okCancel = await showConfirm({
    title: `Hủy phiếu ${current.code}?`,
    message: "Toàn bộ hàng trong phiếu sẽ bị TRỪ khỏi kho.\nChỉ hủy được khi hàng chưa bán đi.",
    confirmText: "Hủy phiếu",
    cancelText: "Không",
    type: "danger",
  });
  if (!okCancel) return;
  try {
    const res = await cancelPurchase(current.id);
    showCustomAlert(res.message, "success", "Đã hủy phiếu");
    const id = current.id;
    invalidateProducts();
    await loadPurchaseHistory();
    await openPurchaseDetail(id);
    onChanged();
  } catch (err) {
    showCustomAlert(err.message, "error", "Không hủy được");
  }
}

// ================== IN PHIẾU (A5) ==================
export async function printPurchase(po) {
  let store = {};
  try {
    store = (await getSettings()) || {};
  } catch {}
  const isBuy = po.type === "BUYBACK";
  const d = new Date(po.created_at);
  const e = escapeHtml;
  const rows = po.items
    .map(
      (i, idx) => `<tr><td style="text-align:center">${idx + 1}</td>
        <td>${e(i.product_name)}${i.serials ? `<br><small>S/N: ${e(i.serials)}</small>` : ""}</td>
        <td style="text-align:center">${i.qty}</td>
        <td style="text-align:right">${fmtMoney(i.cost_price)}</td>
        <td style="text-align:right">${fmtMoney(i.qty * i.cost_price)}</td></tr>`,
    )
    .join("");
  const partnerBlock = isBuy
    ? `<p>Họ tên người bán: <b>${e(po.partner_name)}</b> &nbsp;&nbsp; SĐT: ${e(po.partner_phone || "................")}</p>
       <p>Số CCCD: ${e(po.partner_id_card || "..............................")} &nbsp;&nbsp; Địa chỉ: ${e(po.partner_address || "..............................")}</p>
       <p style="font-style:italic">Người bán cam kết tài sản trên thuộc quyền sở hữu hợp pháp của mình, không phải tài sản trộm cắp, tranh chấp.</p>`
    : `<p>Nhà cung cấp: <b>${e(po.partner_name)}</b> &nbsp;&nbsp; SĐT: ${e(po.partner_phone || "")}</p>`;

  const html = `
    <div style="display:flex;justify-content:space-between;font-size:12px">
      <div><b style="font-size:14px">${e(store.name || "Máy tính Quốc Vượng")}</b><br>${e(store.address || "")}<br>${e(store.phoneSales || "")}</div>
      <div style="text-align:right">Số: <b>${e(po.code)}</b><br>${po.status === "CANCELLED" ? "<b>ĐÃ HỦY</b>" : ""}</div>
    </div>
    <h2 style="text-align:center;margin:14px 0 2px">${isBuy ? "PHIẾU THU MUA HÀNG ĐÃ QUA SỬ DỤNG" : "PHIẾU NHẬP KHO"}</h2>
    <p style="text-align:center;margin:0 0 12px;font-style:italic">Ngày ${d.getDate()} tháng ${d.getMonth() + 1} năm ${d.getFullYear()}</p>
    ${partnerBlock}
    <table><thead><tr><th style="width:30px">STT</th><th>Tên hàng</th><th style="width:40px">SL</th><th style="width:90px">Đơn giá</th><th style="width:100px">Thành tiền</th></tr></thead>
    <tbody>${rows}</tbody></table>
    <p style="text-align:right">Tổng cộng: <b>${money(po.total_amount)}</b></p>
    <p><i>Bằng chữ: ${moneyToWords(po.total_amount)}</i></p>
    <p>Đã thanh toán (${e(po.payment_method)}): <b>${money(po.paid_amount)}</b>${Number(po.debt_amount) > 0 ? ` &nbsp; Còn nợ: <b>${money(po.debt_amount)}</b>` : ""}</p>
    ${po.note ? `<p>Ghi chú: ${e(po.note)}</p>` : ""}
    <div style="display:flex;justify-content:space-around;text-align:center;margin-top:24px">
      <div><b>${isBuy ? "Người bán" : "Người giao hàng"}</b><br><i style="font-size:11px">(Ký, ghi rõ họ tên)</i></div>
      <div><b>${isBuy ? "Người mua (cửa hàng)" : "Người nhận hàng"}</b><br><i style="font-size:11px">(Ký, ghi rõ họ tên)</i></div>
    </div>`;

  const frame = document.createElement("iframe");
  frame.style.display = "none";
  document.body.appendChild(frame);
  const doc = frame.contentWindow.document;
  doc.open();
  doc.write(`<html><head><title>${e(po.code)}</title><style>
    @page { size: A5 portrait; margin: 8mm; }
    body { font-family: Arial, sans-serif; font-size: 13px; color: #000; line-height: 1.45; }
    p { margin: 4px 0; }
    table { width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 12px; }
    th, td { border: 1px solid #000; padding: 5px; }
    th { background: #eee; }
  </style></head><body onload="window.print()">${html}</body></html>`);
  doc.close();
  setTimeout(() => frame.remove(), 1500);
}
