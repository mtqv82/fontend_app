import { BASE_URL } from "./../../js/api/config.js";
import {
  fetchWarranties,
  subscribeWarrantyEvents,
} from "./../../js/api/warranties.js";
import { showCustomAlert } from "./../alert.js";
import { escapeHtml } from "../utils/utils.js";

function parseImageList(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

export function renderWarranties(data) {
  const tb = document.getElementById("warranty-table-body");
  if (!tb) return;

  if (!Array.isArray(data) || data.length === 0) {
    tb.innerHTML = `<tr><td colspan="8" style="text-align:center;">Không tìm thấy phiếu nào.</td></tr>`;
    return;
  }

  const fd = (d) => (d ? new Date(d).toLocaleDateString("vi-VN") : "---");

  const bdg = (s) => {
    let c = "ws-new";
    if (s === "Đang xử lý" || s === "Đang sửa chữa") c = "ws-processing";
    else if (s === "Đang gửi hãng") c = "ws-vendor";
    else if (s === "Đã trả khách" || s === "Đã xong") c = "ws-done";
    return `<span class="w-status-badge ${c}">${escapeHtml(s || "Mới tiếp nhận")}</span>`;
  };

  tb.innerHTML = data
    .map((w) => {
      const images = parseImageList(w.image_urls);
      let imageCellHtml = `<span style="color: #cbd5e1; font-size: 13px;">---</span>`;

      if (images.length > 0) {
        const firstSrc = images[0].startsWith("http")
          ? images[0]
          : `${BASE_URL}/uploads/warranties/${images[0]}`;

        const extraBadge =
          images.length > 1
            ? `<span style="position: absolute; bottom: -4px; right: -6px; background: #2563eb; color: #fff; font-size: 10px; font-weight: 700; padding: 1px 5px; border-radius: 999px; border: 1.5px solid #fff;">+${images.length - 1}</span>`
            : "";

        imageCellHtml = `
          <div class="btn-view-warranty-images" data-id="${w.id}" title="Bấm để xem ${images.length} ảnh" style="position: relative; display: inline-block; cursor: pointer;">
            <img src="${firstSrc}" loading="lazy" style="width: 42px; height: 42px; object-fit: cover; border-radius: 6px; border: 1px solid #cbd5e1; display: block;" />
            ${extraBadge}
          </div>
        `;
      }

      return `
      <tr>
          <td><span class="w-code">${escapeHtml(w.ticket_code)}</span></td>
          <td><span class="w-text-main">${escapeHtml(w.customer_name)}</span><span class="w-text-sub">${escapeHtml(w.customer_phone)}</span></td>
          <td><span class="w-text-main">${escapeHtml(w.product_name || "---")}</span><span class="w-text-sn">S/N: ${escapeHtml(w.serial_number || "---")}</span></td>
          <td><span class="w-error-msg">${escapeHtml(w.issue_description || "---")}</span><span class="w-text-sub">${escapeHtml(w.note || "...")}</span></td>
          <td><span class="w-text-main">Nhận: ${fd(w.receive_date)}</span><span class="w-text-sub">Hẹn: ${fd(w.return_date)}</span></td>
          <td style="text-align: center;">${bdg(w.status)}</td>
          <td style="text-align: center;">${imageCellHtml}</td>
          <td style="text-align: center;">
              <button type="button" class="w-btn-edit btn-edit-warranty" data-id="${w.id}">
                  <i class="fa-solid fa-pen"></i>
              </button>
          </td>
      </tr>
      `;
    })
    .join("");
}

export async function reloadWarrantiesTable() {
  const list = await fetchWarranties();
  renderWarranties(list);
}

subscribeWarrantyEvents((eventName, payload) => {
  const code = payload?.ticket_code ? ` (${payload.ticket_code})` : "";
  const msg =
    eventName === "new-warranty-image"
      ? `Mobile vừa gửi thêm ảnh mới${code}`
      : `Mobile vừa cập nhật thông tin phiếu${code}`;

  showCustomAlert(msg, "success");
});
