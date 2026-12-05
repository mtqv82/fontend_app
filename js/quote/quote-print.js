// In BẢNG BÁO GIÁ (A4) + chữ gửi Zalo
import { getSettings } from "../api.js";
import { escapeHtml, fmtMoney, moneyToWords } from "../utils/utils.js";
import { printHtml } from "../utils/print.js";
import { slotOf } from "./compat.js";

const VALID_DAYS = 7;

async function store() {
  try {
    return (await getSettings()) || {};
  } catch {
    return {};
  }
}

const dayStr = (d) => new Date(d).toLocaleDateString("vi-VN");

/** q = { code, title, customer_name, customer_phone, items, subtotal, discount, vat_percent, vat_amount, total, note, created_at } */
export async function printQuote(q) {
  const s = await store();
  const e = escapeHtml;
  const created = q.created_at ? new Date(q.created_at) : new Date();
  const until = new Date(created);
  until.setDate(until.getDate() + VALID_DAYS);

  const rows = q.items
    .map(
      (it, i) => `<tr>
        <td class="c">${i + 1}</td>
        <td><b>${e(it.name)}</b>${it.custom ? "" : `<div class="cat">${e(slotOf(it.slot)?.label || it.category || "")}</div>`}</td>
        <td class="c">${e(it.warranty || "")}</td>
        <td class="c">${it.qty}</td>
        <td class="r">${fmtMoney(it.price)}</td>
        <td class="r"><b>${fmtMoney(it.qty * it.price)}</b></td>
      </tr>`,
    )
    .join("");

  const html = `
    <div class="hd">
      <img src="${new URL("./assets/logo.png", location.href).href}" onerror="this.remove()" />
      <div class="shopinfo">
        <b class="shop">${e(s.name || "MÁY TÍNH QUỐC VƯỢNG")}</b>
        ${s.slogan ? `<div class="slogan">${e(s.slogan)}</div>` : ""}
        ${s.address ? `<div>Đ/c: ${e(s.address)}</div>` : ""}
        ${s.phoneSales ? `<div>ĐT: ${e(s.phoneSales)}</div>` : ""}
        ${s.tax_code ? `<div>MST: ${e(s.tax_code)}</div>` : ""}
      </div>
      <div class="meta">
        ${q.code ? `<div>Số: <b>${e(q.code)}</b></div>` : ""}
        <div>Ngày: ${dayStr(created)}</div>
      </div>
    </div>
    <h2>BẢNG BÁO GIÁ</h2>
    ${q.title ? `<div class="title">${e(q.title)}</div>` : ""}
    <div class="cus">Kính gửi: <b>${e(q.customer_name || "Quý khách")}</b>${q.customer_phone ? ` &nbsp;·&nbsp; ĐT: ${e(q.customer_phone)}` : ""}</div>
    <table>
      <thead><tr><th style="width:5%">STT</th><th>Tên hàng hóa</th><th style="width:12%">Bảo hành</th><th style="width:6%">SL</th><th style="width:15%">Đơn giá</th><th style="width:16%">Thành tiền</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <table class="sum">
      <tr><td>Cộng tiền hàng</td><td>${fmtMoney(q.subtotal)} đ</td></tr>
      ${q.discount ? `<tr><td>Giảm giá</td><td>- ${fmtMoney(q.discount)} đ</td></tr>` : ""}
      ${q.vat_percent ? `<tr><td>Thuế VAT (${q.vat_percent}%)</td><td>${fmtMoney(q.vat_amount)} đ</td></tr>` : ""}
      <tr class="grand"><td>TỔNG CỘNG</td><td>${fmtMoney(q.total)} đ</td></tr>
    </table>
    <div class="words">Bằng chữ: <i>${moneyToWords(q.total)}</i></div>
    ${q.note ? `<div class="note"><b>Ghi chú:</b> ${e(q.note).replace(/\n/g, "<br/>")}</div>` : ""}
    <div class="rules">
      <div>- Báo giá có hiệu lực đến hết ngày <b>${dayStr(until)}</b>. Giá có thể thay đổi theo thị trường và tồn kho thực tế.</div>
      <div>- Giá ${q.vat_percent ? "đã" : "chưa"} bao gồm thuế VAT.</div>
    </div>
    <div class="sign">
      <div>Khách hàng<small>(Ký, ghi rõ họ tên)</small></div>
      <div>Người báo giá<small>(Ký, ghi rõ họ tên)</small></div>
    </div>
    ${s.footer_note ? `<div class="thanks">${e(s.footer_note)}</div>` : ""}`;

  printHtml(`Báo giá ${q.code || ""}`, html, {
    size: "A4 portrait",
    css: `
      body { font-size: 13px; }
      .hd { display:flex; gap:14px; align-items:center; border-bottom:2px solid #111; padding-bottom:8px; }
      .hd img { width:64px; height:64px; object-fit:contain; }
      .shopinfo { flex:1; }
      .shop { font-size:17px; text-transform:uppercase; }
      .slogan { font-style:italic; font-weight:bold; }
      .meta { text-align:right; font-size:12.5px; }
      h2 { text-align:center; margin:16px 0 2px; font-size:22px; letter-spacing:2px; }
      .title { text-align:center; font-weight:bold; font-size:14px; margin-bottom:6px; }
      .cus { margin:10px 0 8px; }
      td.c { text-align:center; } td.r { text-align:right; white-space:nowrap; }
      .cat { font-size:11px; color:#555; }
      .sum { width:50%; margin:8px 0 0 auto; }
      .sum td { border:none; border-bottom:1px dotted #999; padding:4px 2px; }
      .sum td:last-child { text-align:right; white-space:nowrap; }
      .sum .grand td { font-weight:bold; font-size:16px; border-bottom:2px solid #111; }
      .words { text-align:right; margin-top:4px; font-size:12px; }
      .note { margin-top:10px; }
      .rules { margin-top:10px; font-size:11.5px; line-height:1.6; }
      .sign { display:flex; justify-content:space-around; text-align:center; font-weight:bold; margin-top:18px; height:100px; }
      .sign small { display:block; font-weight:normal; font-style:italic; font-size:11px; }
      .thanks { text-align:center; font-style:italic; font-weight:bold; }`,
  });
}

/** Bản chữ gọn để dán Zalo / Messenger */
export async function quoteText(q) {
  const s = await store();
  const lines = [];
  lines.push(`BÁO GIÁ – ${s.name || "MÁY TÍNH QUỐC VƯỢNG"}${q.code ? ` (${q.code})` : ""}`);
  if (q.title) lines.push(q.title);
  if (q.customer_name) lines.push(`Khách: ${q.customer_name}${q.customer_phone ? " – " + q.customer_phone : ""}`);
  lines.push("");
  q.items.forEach((it, i) => {
    const lbl = it.custom ? "" : `${slotOf(it.slot)?.label?.split(" (")[0] || it.category || ""}: `;
    const bh = it.warranty ? ` (BH ${it.warranty})` : "";
    lines.push(`${i + 1}. ${lbl}${it.name}${bh}`);
    lines.push(`   ${it.qty} x ${fmtMoney(it.price)} = ${fmtMoney(it.qty * it.price)}đ`);
  });
  lines.push("------------------");
  if (q.discount || q.vat_percent) lines.push(`Tiền hàng: ${fmtMoney(q.subtotal)}đ`);
  if (q.discount) lines.push(`Giảm giá: -${fmtMoney(q.discount)}đ`);
  if (q.vat_percent) lines.push(`VAT ${q.vat_percent}%: ${fmtMoney(q.vat_amount)}đ`);
  lines.push(`TỔNG CỘNG: ${fmtMoney(q.total)}đ`);
  if (q.note) lines.push("", q.note);
  lines.push("", `Báo giá có hiệu lực ${VALID_DAYS} ngày.${s.phoneSales ? " Liên hệ: " + s.phoneSales : ""}`);
  return lines.join("\n");
}
