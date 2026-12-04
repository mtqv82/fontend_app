// Khung kết quả TRA CỨU HẠN BẢO HÀNH (hàng đã bán + phiếu BH đã có)
import { lookupWarranty } from "../api/warranties.js";
import { escapeHtml } from "../utils/utils.js";
import { allWarranties, fmtDay, STATUS_LABEL, statusClass } from "./warranty-core.js";

const e = escapeHtml;
let lastItems = [];

export const getLookupItem = (i) => lastItems[Number(i)];

function splitSerials(s) {
  return String(s || "")
    .replace(/^\[|\]$/g, "")
    .split(/[\n,;"]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** Serial dùng để tạo phiếu: serial khớp, hoặc serial duy nhất của dòng hàng */
export function pickSerial(item, q) {
  if (item.matched_serial) return item.matched_serial;
  const list = splitSerials(item.serials);
  const hit = list.find((x) => x.toLowerCase().includes(String(q).toLowerCase()));
  return hit || (list.length === 1 ? list[0] : "");
}

function stateHtml(it) {
  if (it.fully_returned) return `<b>Đã trả hàng</b><small>khách đã trả lại món này</small>`;
  if (it.state === "valid")
    return `<b><i class="fa-solid fa-circle-check"></i> Còn hạn</b><small>đến ${fmtDay(it.expires_at)} · còn ${it.days_left} ngày</small>`;
  if (it.state === "expired")
    return `<b><i class="fa-solid fa-circle-xmark"></i> Hết hạn</b><small>hết từ ${fmtDay(it.expires_at)} (${-it.days_left} ngày trước)</small>`;
  return `<b>Không rõ hạn</b><small>${it.warranty ? `BH: "${e(it.warranty)}"` : "chưa ghi thời hạn BH"}</small>`;
}

function serialsHtml(it, q) {
  const list = splitSerials(it.serials);
  if (!list.length) return "";
  const ql = q.toLowerCase();
  const shown = list.slice(0, 4).map((s) => (s.toLowerCase().includes(ql) ? `<mark>${e(s)}</mark>` : e(s)));
  return `<span><i class="fa-solid fa-barcode"></i> ${shown.join(", ")}${list.length > 4 ? ` +${list.length - 4}` : ""}</span>`;
}

function ticketsFor(serial, phone) {
  return allWarranties.filter(
    (w) =>
      (serial && w.serial_number && w.serial_number.toLowerCase() === serial.toLowerCase()) ||
      (!serial && phone && w.customer_phone === phone),
  );
}

export async function runLookup(q) {
  const box = document.getElementById("wv-lookup-result");
  if (!box) return;
  q = String(q || "").trim();
  if (q.length < 2) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.innerHTML = `<div class="wv-lr-empty"><i class="fa-solid fa-spinner fa-spin"></i> Đang tra cứu...</div>`;

  try {
    lastItems = await lookupWarranty(q);
  } catch (err) {
    box.innerHTML = `<div class="wv-lr-empty" style="color:#dc2626">${e(err.message)}</div>`;
    return;
  }

  const ql = q.toLowerCase();
  const tickets = allWarranties.filter((w) =>
    [w.ticket_code, w.serial_number, w.customer_phone].some((v) => v && String(v).toLowerCase().includes(ql)),
  );

  const head = `<div class="wv-lr-head"><span>Kết quả cho "<b>${e(q)}</b>": ${lastItems.length} món hàng đã bán${tickets.length ? `, ${tickets.length} phiếu BH` : ""}</span>
      <button type="button" id="wv-lookup-close" title="Đóng kết quả"><i class="fa-solid fa-xmark"></i> Đóng</button></div>`;

  if (!lastItems.length && !tickets.length) {
    box.innerHTML = `${head}<div class="wv-lr-empty">Không tìm thấy hàng đã bán nào khớp. Có thể hàng không mua tại cửa hàng, hoặc serial chưa được ghi khi bán.<br/>
      <button type="button" class="qp-btn qp-btn-soft qp-btn-sm" data-lr-blank="1" style="margin-top:8px"><i class="fa-solid fa-plus"></i> Vẫn tạo phiếu tiếp nhận</button></div>`;
    return;
  }

  const rows = lastItems
    .map((it, i) => {
      const serial = pickSerial(it, q);
      const existing = ticketsFor(serial, it.customer_phone).filter((w) => w.status !== "Đã trả khách");
      const cls = it.fully_returned ? "returned" : it.state;
      return `<div class="wv-lr ${cls}">
        <div class="wv-lr-main">
          <b>${e(it.product_name)}</b>
          <div class="sub">
            <span><i class="fa-solid fa-receipt"></i> HĐ #${it.invoice_id} · ${fmtDay(it.sold_at)}</span>
            <span><i class="fa-regular fa-user"></i> ${e(it.customer_name || "Khách lẻ")}${it.customer_phone ? ` · ${e(it.customer_phone)}` : ""}</span>
            ${serialsHtml(it, q)}
            ${it.warranty ? `<span><i class="fa-solid fa-shield-halved"></i> ${e(it.warranty)}</span>` : ""}
          </div>
          ${existing.length ? `<div class="wv-lr-tickets"><i class="fa-solid fa-triangle-exclamation"></i> Đang có phiếu BH: ${existing.map((w) => `<a href="#" data-open-ticket="${w.id}">${e(w.ticket_code)}</a> (${e(STATUS_LABEL[w.status] || w.status)})`).join(", ")}</div>` : ""}
        </div>
        <div class="wv-lr-state">${stateHtml(it)}</div>
        <button type="button" class="qp-btn qp-btn-primary qp-btn-sm" data-lr-create="${i}"><i class="fa-solid fa-wrench"></i> Tạo phiếu BH</button>
      </div>`;
    })
    .join("");

  const ticketRows = tickets.length
    ? `<div class="wv-lr-section">Phiếu bảo hành đã có</div>` +
      tickets
        .slice(0, 10)
        .map(
          (w) => `<div class="wv-lr none">
            <div class="wv-lr-main"><b><span class="wv-code">${e(w.ticket_code)}</span> · ${e(w.product_name || "—")}</b>
              <div class="sub"><span><i class="fa-regular fa-user"></i> ${e(w.customer_name)} · ${e(w.customer_phone)}</span>
              ${w.serial_number ? `<span><i class="fa-solid fa-barcode"></i> ${e(w.serial_number)}</span>` : ""}
              <span>Nhận ${fmtDay(w.receive_date)}</span></div></div>
            <div class="wv-lr-state"><span class="wv-status ${statusClass(w.status)}" style="background-image:none;padding-right:12px">${e(STATUS_LABEL[w.status] || w.status)}</span></div>
            <button type="button" class="qp-btn qp-btn-ghost qp-btn-sm" data-open-ticket="${w.id}"><i class="fa-solid fa-pen"></i> Mở phiếu</button>
          </div>`,
        )
        .join("")
    : "";

  box.innerHTML = head + (lastItems.length ? `<div class="wv-lr-section">Hàng đã bán</div>` + rows : "") + ticketRows;
}

/** Dữ liệu điền sẵn khi tạo phiếu từ 1 dòng tra cứu */
export function prefillFromItem(it, q) {
  const serial = pickSerial(it, q);
  let term = "";
  if (it.state === "valid") term = `còn hạn BH đến ${fmtDay(it.expires_at)}`;
  else if (it.state === "expired") term = `HẾT HẠN BH từ ${fmtDay(it.expires_at)}`;
  return {
    customer_name: it.customer_name || "",
    customer_phone: it.customer_phone || "",
    product_name: it.product_name || "",
    serial_number: serial,
    note: `Mua HĐ #${it.invoice_id} ngày ${fmtDay(it.sold_at)}${term ? ` – ${term}` : ""}`,
  };
}

export function closeLookup() {
  const box = document.getElementById("wv-lookup-result");
  if (box) box.hidden = true;
}
