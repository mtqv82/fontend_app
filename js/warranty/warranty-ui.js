import { subscribeWarrantyEvents } from "./../../js/api/warranties.js";
import { showCustomAlert } from "./../alert.js";
import { escapeHtml } from "../utils/utils.js";
import {
  parseImageList,
  imageSrc,
  STATUSES,
  STATUS_LABEL,
  statusClass,
  isOverdue,
  fmtDay,
} from "./warranty-core.js";

const e = escapeHtml;

export function statusSelectHtml(w) {
  const s = w.status || "Mới tiếp nhận";
  const opts = STATUSES.map(
    (x) => `<option value="${e(x)}" ${x === s ? "selected" : ""}>${e(STATUS_LABEL[x] || x)}</option>`,
  ).join("");
  return `<select class="wv-status ${statusClass(s)}" data-id="${w.id}" title="Đổi trạng thái">${opts}</select>`;
}

function dateCell(w) {
  const recv = w.receive_date ? fmtDay(w.receive_date) : "—";
  const days = w.receive_date ? Math.floor((Date.now() - new Date(w.receive_date)) / 86400000) : null;
  let due = `<span class="wv-sub">Hẹn: —</span>`;
  if (w.status === "Đã trả khách") {
    due = `<span class="wv-sub">Trả: ${w.return_date ? fmtDay(w.return_date) : "—"}</span>`;
  } else if (w.return_date) {
    const d = new Date(w.return_date);
    d.setHours(23, 59, 59, 0);
    const left = Math.ceil((d - Date.now()) / 86400000) - 1;
    let tag = "";
    if (isOverdue(w)) tag = `<span class="late">· trễ ${Math.max(1, -left)} ngày</span>`;
    else if (w.status !== "Đã xong" && left <= 1) tag = `<span class="soon">· ${left <= 0 ? "hôm nay" : "mai"}</span>`;
    due = `<span class="wv-sub">Hẹn: ${fmtDay(w.return_date)} ${tag}</span>`;
  }
  const age = days !== null && w.status !== "Đã trả khách" ? `<span class="wv-age">${days === 0 ? "nhận hôm nay" : `đã giữ ${days} ngày`}</span>` : "";
  return `<div class="wv-date"><span class="wv-main" style="font-weight:500">${recv}</span>${due}${age}</div>`;
}

function imageCell(w) {
  const images = parseImageList(w.image_urls);
  if (!images.length) return `<span class="wv-noimg"><i class="fa-regular fa-image"></i></span>`;
  return `<div class="wv-thumb btn-view-warranty-images" data-id="${w.id}" title="Xem ${images.length} ảnh">
      <img src="${e(imageSrc(images[0]))}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('i'),{className:'fa-regular fa-image wv-noimg'}))" />
      ${images.length > 1 ? `<span>+${images.length - 1}</span>` : ""}
    </div>`;
}

export function renderWarranties(data) {
  const tb = document.getElementById("warranty-table-body");
  if (!tb) return;

  if (!Array.isArray(data) || data.length === 0) {
    tb.innerHTML = `<tr><td colspan="8" class="qp-empty"><i class="fa-solid fa-shield-halved"></i> Không có phiếu nào.</td></tr>`;
    return;
  }

  tb.innerHTML = data
    .map(
      (w) => `
      <tr class="wv-row-item ${isOverdue(w) ? "overdue" : ""}" data-id="${w.id}">
        <td><span class="wv-code">${e(w.ticket_code)}</span></td>
        <td><span class="wv-main">${e(w.customer_name || "—")}</span><span class="wv-sub">${e(w.customer_phone || "")}</span></td>
        <td><span class="wv-main">${e(w.product_name || "—")}</span>${w.serial_number ? `<span class="wv-sn">${e(w.serial_number)}</span>` : ""}</td>
        <td>
          <span class="wv-issue" title="${e(w.issue_description || "")}">${e(w.issue_description || "—")}</span>
          ${w.note ? `<span class="wv-note" title="${e(w.note)}"><i class="fa-solid fa-reply fa-flip-vertical" style="font-size:10px"></i> ${e(w.note)}</span>` : ""}
        </td>
        <td>${dateCell(w)}</td>
        <td>${statusSelectHtml(w)}</td>
        <td style="text-align:center">${imageCell(w)}</td>
        <td>
          <div class="wv-actions">
            <button type="button" class="qp-icon-btn wv-btn-print" data-id="${w.id}" title="In phiếu"><i class="fa-solid fa-print"></i></button>
            <button type="button" class="qp-icon-btn btn-edit-warranty" data-id="${w.id}" title="Sửa phiếu"><i class="fa-solid fa-pen"></i></button>
          </div>
        </td>
      </tr>`,
    )
    .join("");
}

subscribeWarrantyEvents((eventName, payload) => {
  const code = payload?.ticket_code ? ` (${payload.ticket_code})` : "";
  const msg =
    eventName === "new-warranty-image"
      ? `Điện thoại vừa gửi thêm ảnh${code}`
      : `Điện thoại vừa cập nhật phiếu${code}`;
  showCustomAlert(msg, "success");
});
