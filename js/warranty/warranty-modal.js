import { escapeHtml } from "../utils/utils.js";
import { toDateInput } from "./warranty-core.js";
import { watchEditing } from "../editing.js";

// Phiếu đang mở sửa -> các máy khác thấy "Quầy X cũng đang mở" (js/editing.js)
let stopEdit = () => {};
export function stopWrEditing() {
  stopEdit();
  stopEdit = () => {};
}

const $ = (id) => document.getElementById(id);

/**
 * Mở modal phiếu.
 * data = phiếu có sẵn (sửa) | null (tạo mới); prefill = điền sẵn khi tạo mới (từ tra cứu)
 */
export function openWrModal(data = null, prefill = null) {
  const modal = $("wr-main-modal");
  if (!modal) return;

  modal.style.setProperty("display", "flex", "important");
  stopWrEditing();
  if (data?.id) stopEdit = watchEditing("warranties", data.id, data.ticket_code);
  $("wr-cus-suggest")?.style.setProperty("display", "none", "important");
  $("wr-form")?.reset();
  const chk = $("wv-serial-check");
  if (chk) chk.hidden = true;

  const title = $("wr-title");
  const del = $("wv-btn-delete");

  if (data) {
    if (title) title.innerHTML = `<i class="fa-solid fa-shield-halved"></i> Cập nhật phiếu bảo hành`;
    $("wr-id").value = data.id;
    $("wr-cus-name").value = data.customer_name || "";
    $("wr-cus-phone").value = data.customer_phone || "";
    $("wr-product").value = data.product_name || "";
    $("wr-serial").value = data.serial_number || "";
    $("wr-receive-date").value = toDateInput(data.receive_date);
    $("wr-return-date").value = toDateInput(data.return_date);
    $("wr-issue").value = data.issue_description || "";
    $("wr-note").value = data.note || "";
    $("wr-status").value = data.status || "Mới tiếp nhận";
    if (del) del.hidden = false;
  } else {
    if (title) title.innerHTML = `<i class="fa-solid fa-shield-halved"></i> Phiếu tiếp nhận bảo hành`;
    $("wr-id").value = "";
    $("wr-receive-date").value = toDateInput(new Date());
    if (del) del.hidden = true;
    const p = prefill || {};
    if (p.customer_name) $("wr-cus-name").value = p.customer_name;
    if (p.customer_phone) $("wr-cus-phone").value = p.customer_phone;
    if (p.product_name) $("wr-product").value = p.product_name;
    if (p.serial_number) $("wr-serial").value = p.serial_number;
    if (p.note) $("wr-note").value = p.note;
  }
  setTimeout(() => (data ? $("wr-issue") : $(prefill?.customer_name ? "wr-issue" : "wr-cus-name"))?.focus(), 50);
}

export function showCustomerSuggest(val, allWarranties) {
  const suggestBox = document.getElementById("wr-cus-suggest");
  if (!suggestBox) return;

  const keyword = (val || "").toLowerCase().trim();
  const uniqueCustomers = [];
  const seen = new Set();

  allWarranties.forEach((w) => {
    if (w.customer_name && w.customer_phone) {
      const key = w.customer_phone.trim();
      if (!seen.has(key)) {
        if (
          !keyword ||
          w.customer_name.toLowerCase().includes(keyword) ||
          w.customer_phone.includes(keyword)
        ) {
          seen.add(key);
          uniqueCustomers.push({
            name: w.customer_name,
            phone: w.customer_phone,
          });
        }
      }
    }
  });

  if (uniqueCustomers.length > 0) {
    suggestBox.innerHTML = uniqueCustomers
      .map(
        (c) => `
      <div class="wr-suggest-item" data-name="${escapeHtml(c.name)}" data-phone="${escapeHtml(c.phone)}">
          <strong><i class="fa-regular fa-user" style="margin-right:4px;"></i> ${escapeHtml(c.name)}</strong>
          <span style="color: #64748b; font-size: 12px;"><i class="fa-solid fa-phone" style="font-size: 10px; margin-right:4px;"></i> ${escapeHtml(c.phone)}</span>
      </div>
    `,
      )
      .join("");
    suggestBox.style.setProperty("display", "block", "important");
  } else {
    suggestBox.style.setProperty("display", "none", "important");
  }
}
