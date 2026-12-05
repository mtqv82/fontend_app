// In PHIẾU TIẾP NHẬN BẢO HÀNH (A5) – đưa khách giữ để lấy máy
import { getSettings } from "../api.js";
import { escapeHtml } from "../utils/utils.js";
import { printHtml } from "../utils/print.js";
import { fmtDay, STATUS_LABEL } from "./warranty-core.js";

export async function printWarrantyTicket(w) {
  let store = {};
  try {
    store = (await getSettings()) || {};
  } catch {}
  const e = escapeHtml;
  const row = (label, val) => `<tr><td class="l">${label}</td><td>${val ? e(val) : "&nbsp;"}</td></tr>`;

  const html = `
    <div class="hd">
      <img src="${new URL("./assets/logo.png", location.href).href}" onerror="this.remove()" />
      <div>
        <b class="shop">${e(store.name || "MÁY TÍNH QUỐC VƯỢNG")}</b>
        ${store.slogan ? `<div class="slogan">${e(store.slogan)}</div>` : ""}
        ${store.address ? `<div>Đ/c: ${e(store.address)}</div>` : ""}
        ${store.phoneSales ? `<div>ĐT: ${e(store.phoneSales)}</div>` : ""}
        ${store.tax_code ? `<div>MST: ${e(store.tax_code)}</div>` : ""}
      </div>
    </div>
    <h2>PHIẾU TIẾP NHẬN BẢO HÀNH</h2>
    <div class="sub">Số phiếu: <b>${e(w.ticket_code || "")}</b> &nbsp;·&nbsp; Ngày nhận: ${fmtDay(w.receive_date || new Date())}</div>
    <table>
      ${row("Khách hàng", w.customer_name)}
      ${row("Điện thoại", w.customer_phone)}
      ${row("Sản phẩm", w.product_name)}
      ${row("Serial (S/N)", w.serial_number)}
      ${row("Tình trạng lỗi", w.issue_description)}
      ${row("Ghi chú", w.note)}
      ${row("Ngày hẹn trả", w.return_date ? fmtDay(w.return_date) : "")}
      ${row("Trạng thái", STATUS_LABEL[w.status] || w.status)}
    </table>
    <div class="rules">
      <b>Lưu ý:</b>
      <div>- Quý khách vui lòng mang theo phiếu này khi đến nhận lại máy.</div>
      <div>- Cửa hàng không chịu trách nhiệm dữ liệu trong máy, vui lòng sao lưu trước khi gửi.</div>
      <div>- Sau 30 ngày kể từ ngày hẹn trả, nếu không đến nhận cửa hàng không chịu trách nhiệm.</div>
    </div>
    <div class="sign">
      <div>Khách hàng<small>(Ký, ghi rõ họ tên)</small></div>
      <div>Nhân viên tiếp nhận<small>(Ký, ghi rõ họ tên)</small></div>
    </div>
    ${store.footer_note ? `<div class="thanks">${e(store.footer_note)}</div>` : ""}`;

  printHtml(`Phiếu BH ${w.ticket_code || ""}`, html, {
    css: `
      .hd { display:flex; gap:12px; align-items:center; border-bottom:2px solid #111; padding-bottom:8px; }
      .hd img { width:56px; height:56px; object-fit:contain; }
      .shop { font-size:16px; text-transform:uppercase; }
      h2 { text-align:center; margin:14px 0 2px; font-size:19px; letter-spacing:1px; }
      .sub { text-align:center; font-size:12px; margin-bottom:12px; }
      table { width:100%; border-collapse:collapse; font-size:13px; }
      td { border:1px solid #999; padding:6px 8px; vertical-align:top; }
      td.l { width:30%; font-weight:bold; background:#f3f3f3; }
      .rules { font-size:11px; margin-top:10px; line-height:1.5; }
      .sign { display:flex; justify-content:space-around; text-align:center; font-weight:bold; margin-top:16px; height:90px; }
      .sign small { display:block; font-weight:normal; font-style:italic; font-size:11px; }
      .slogan { font-style:italic; font-weight:bold; }
      .thanks { text-align:center; font-style:italic; font-weight:bold; margin-top:4px; }`,
  });
}
