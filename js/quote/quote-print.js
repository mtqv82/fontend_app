// BẢNG BÁO GIÁ: in khổ A4 và tải về dạng ảnh PNG (dùng chung 1 mẫu)
import { getSettings } from "../api.js";
import { escapeHtml, fmtMoney, moneyToWords } from "../utils/utils.js";
import { printHtml } from "../utils/print.js";
import { slotOf } from "./compat.js";

const VALID_DAYS = 7;
const PAGE_W = 794; // A4 ở 96dpi
const IMG_SCALE = 2; // ảnh nét gấp đôi

async function store() {
  try {
    return (await getSettings()) || {};
  } catch {
    return {};
  }
}

const dayStr = (d) => new Date(d).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
const money = (v) => `${fmtMoney(v)}đ`;

// ---------- Mẫu ----------
const CSS = `
  .qd { font-family: Arial, "Segoe UI", sans-serif; color: #1f2937; font-size: 13px; line-height: 1.45; }
  .qd * { box-sizing: border-box; }
  .qd-top { height: 6px; background: linear-gradient(90deg, #1e3a8a, #2563eb 60%, #38bdf8); border-radius: 3px; }
  .qd-hd { display: flex; justify-content: space-between; gap: 18px; padding: 16px 0 14px; border-bottom: 1px solid #e5e7eb; }
  .qd-brand { display: flex; gap: 14px; align-items: center; min-width: 0; }
  .qd-brand img { width: 70px; height: 70px; object-fit: contain; flex: none; }
  .qd-shop { font-size: 19px; font-weight: 800; color: #1e3a8a; text-transform: uppercase; letter-spacing: .3px; line-height: 1.2; }
  .qd-slogan { font-size: 12px; font-style: italic; color: #2563eb; font-weight: 600; margin: 2px 0 4px; }
  .qd-contact { font-size: 11.5px; color: #4b5563; line-height: 1.55; }
  .qd-contact b { color: #374151; }
  .qd-doc { text-align: right; flex: none; }
  .qd-doc h1 { margin: 0; font-size: 28px; font-weight: 900; letter-spacing: 3px; color: #1e3a8a; line-height: 1; }
  .qd-doc .sub { font-size: 10.5px; letter-spacing: 2px; color: #94a3b8; font-weight: 700; margin: 4px 0 8px; }
  .qd-doc table { border-collapse: collapse; margin-left: auto; font-size: 12px; }
  .qd-doc td { padding: 1px 0 1px 10px; border: 0; }
  .qd-doc td:first-child { color: #6b7280; }
  .qd-doc td:last-child { font-weight: 700; text-align: right; }

  .qd-info { display: flex; gap: 12px; margin: 14px 0 12px; }
  .qd-card { flex: 1; background: #f8fafc; border: 1px solid #e5e7eb; border-left: 4px solid #2563eb; border-radius: 8px; padding: 9px 12px; }
  .qd-card .lb { font-size: 10.5px; font-weight: 700; letter-spacing: 1px; color: #6b7280; text-transform: uppercase; margin-bottom: 2px; }
  .qd-card .val { font-size: 14.5px; font-weight: 700; color: #111827; }
  .qd-card .val2 { font-size: 12px; color: #4b5563; margin-top: 1px; }

  table.qd-items { width: 100%; border-collapse: separate; border-spacing: 0; border: 1px solid #dbe3ef; border-radius: 8px; overflow: hidden; }
  .qd-items th { background: #1e3a8a; color: #fff; font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .4px; padding: 8px 8px; border: 0; text-align: left; }
  .qd-items td { padding: 7px 8px; border: 0; border-top: 1px solid #e8edf5; vertical-align: top; }
  .qd-items tbody tr:nth-child(even) td { background: #f5f8fd; }
  .qd-items tr { page-break-inside: avoid; }
  .qd-items .c { text-align: center; }
  .qd-items .r { text-align: right; white-space: nowrap; }
  .qd-items th.c { text-align: center; } .qd-items th.r { text-align: right; }
  .qd-items .no { color: #6b7280; }
  .qd-items .nm { font-weight: 700; color: #111827; }
  .qd-items .cat { display: inline-block; margin-top: 2px; font-size: 10.5px; color: #1d4ed8; background: #e0e7ff; border-radius: 4px; padding: 0 6px; }
  .qd-items .tt { font-weight: 700; color: #111827; }

  .qd-bottom { display: flex; gap: 16px; margin-top: 12px; align-items: flex-start; }
  .qd-notes { flex: 1; font-size: 11.5px; color: #4b5563; }
  .qd-notes .box { border: 1px dashed #cbd5e1; border-radius: 8px; padding: 8px 11px; margin-bottom: 8px; color: #374151; font-size: 12px; }
  .qd-notes .box b { color: #1e3a8a; }
  .qd-notes ul { margin: 0; padding-left: 16px; line-height: 1.6; }
  .qd-sum { width: 300px; flex: none; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; }
  .qd-sum .row { display: flex; justify-content: space-between; padding: 6px 12px; font-size: 12.5px; border-bottom: 1px solid #f1f5f9; }
  .qd-sum .row span:last-child { font-weight: 700; white-space: nowrap; }
  .qd-sum .minus span:last-child { color: #dc2626; }
  .qd-sum .grand { background: #1e3a8a; color: #fff; padding: 10px 12px; border: 0; align-items: center; }
  .qd-sum .grand span:first-child { font-size: 12px; font-weight: 700; letter-spacing: 1px; }
  .qd-sum .grand span:last-child { font-size: 19px; font-weight: 900; }
  .qd-words { font-size: 11.5px; font-style: italic; color: #4b5563; text-align: right; margin-top: 5px; }

  .qd-sign { display: flex; justify-content: space-around; text-align: center; margin-top: 18px; height: 96px; font-size: 12.5px; font-weight: 700; color: #111827; }
  .qd-sign small { display: block; font-weight: 400; font-style: italic; color: #6b7280; font-size: 11px; }
  .qd-foot { margin-top: 10px; border-top: 1px solid #e5e7eb; padding-top: 8px; display: flex; justify-content: space-between; gap: 12px; font-size: 11px; color: #6b7280; }
  .qd-foot .thanks { font-weight: 700; font-style: italic; color: #1e3a8a; }
`;

function buildHtml(q, s, logoSrc) {
  const e = escapeHtml;
  const created = q.created_at ? new Date(q.created_at) : new Date();
  const until = new Date(created);
  until.setDate(until.getDate() + VALID_DAYS);
  const qtyTotal = q.items.reduce((n, it) => n + (Number(it.qty) || 0), 0);

  const rows = q.items
    .map((it, i) => {
      const cat = it.custom ? "" : slotOf(it.slot)?.label || it.category || "";
      return `<tr>
        <td class="c no">${i + 1}</td>
        <td><div class="nm">${e(it.name)}</div>${cat ? `<span class="cat">${e(cat)}</span>` : ""}</td>
        <td class="c">${e(it.warranty || "—")}</td>
        <td class="c">${it.qty}</td>
        <td class="r">${fmtMoney(it.price)}</td>
        <td class="r tt">${fmtMoney(it.qty * it.price)}</td>
      </tr>`;
    })
    .join("");

  const contact = [
    s.address ? `<div><b>Địa chỉ:</b> ${e(s.address)}</div>` : "",
    s.phoneSales || s.phoneWarranty
      ? `<div>${s.phoneSales ? `<b>Hotline:</b> ${e(s.phoneSales)}` : ""}${s.phoneSales && s.phoneWarranty ? " &nbsp;·&nbsp; " : ""}${s.phoneWarranty ? `<b>Bảo hành:</b> ${e(s.phoneWarranty)}` : ""}</div>`
      : "",
    s.fanpage || s.website ? `<div>${[s.fanpage, s.website].filter(Boolean).map(e).join(" &nbsp;·&nbsp; ")}</div>` : "",
    s.tax_code ? `<div><b>MST:</b> ${e(s.tax_code)}</div>` : "",
  ].join("");

  return `<div class="qd">
    <div class="qd-top"></div>
    <div class="qd-hd">
      <div class="qd-brand">
        ${logoSrc ? `<img src="${logoSrc}" alt="" />` : ""}
        <div>
          <div class="qd-shop">${e(s.name || "Máy tính Quốc Vượng")}</div>
          ${s.slogan ? `<div class="qd-slogan">${e(s.slogan)}</div>` : ""}
          <div class="qd-contact">${contact}</div>
        </div>
      </div>
      <div class="qd-doc">
        <h1>BÁO GIÁ</h1>
        <div class="sub">QUOTATION</div>
        <table>
          ${q.code ? `<tr><td>Số</td><td>${e(q.code)}</td></tr>` : ""}
          <tr><td>Ngày</td><td>${dayStr(created)}</td></tr>
          <tr><td>Hiệu lực đến</td><td>${dayStr(until)}</td></tr>
        </table>
      </div>
    </div>

    <div class="qd-info">
      <div class="qd-card">
        <div class="lb">Kính gửi</div>
        <div class="val">${e(q.customer_name || "Quý khách hàng")}</div>
        ${q.customer_phone ? `<div class="val2">Điện thoại: ${e(q.customer_phone)}</div>` : ""}
      </div>
      <div class="qd-card">
        <div class="lb">Nội dung báo giá</div>
        <div class="val">${e(q.title || "Báo giá linh kiện / máy tính")}</div>
        <div class="val2">${q.items.length} mặt hàng · ${qtyTotal} sản phẩm</div>
      </div>
    </div>

    <table class="qd-items">
      <thead><tr>
        <th class="c" style="width:38px">STT</th><th>Sản phẩm</th><th class="c" style="width:86px">Bảo hành</th>
        <th class="c" style="width:42px">SL</th><th class="r" style="width:104px">Đơn giá</th><th class="r" style="width:114px">Thành tiền</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>

    <div class="qd-bottom">
      <div class="qd-notes">
        ${q.note ? `<div class="box"><b>Ghi chú:</b> ${e(q.note).replace(/\n/g, "<br/>")}</div>` : ""}
        <ul>
          <li>Báo giá có hiệu lực đến hết ngày <b>${dayStr(until)}</b>; giá có thể thay đổi theo thị trường và tồn kho thực tế.</li>
          <li>Giá ${q.vat_percent ? "<b>đã bao gồm</b>" : "<b>chưa bao gồm</b>"} thuế VAT.</li>
          <li>Bảo hành theo thời gian ghi trên từng sản phẩm, xuất trình phiếu / hóa đơn khi bảo hành.</li>
        </ul>
      </div>
      <div>
        <div class="qd-sum">
          <div class="row"><span>Cộng tiền hàng</span><span>${money(q.subtotal)}</span></div>
          ${q.discount ? `<div class="row minus"><span>Giảm giá</span><span>- ${money(q.discount)}</span></div>` : ""}
          ${q.vat_percent ? `<div class="row"><span>Thuế VAT (${q.vat_percent}%)</span><span>${money(q.vat_amount)}</span></div>` : ""}
          <div class="row grand"><span>TỔNG CỘNG</span><span>${money(q.total)}</span></div>
        </div>
        <div class="qd-words">Bằng chữ: ${e(moneyToWords(q.total))}</div>
      </div>
    </div>

    <div class="qd-sign">
      <div>Khách hàng<small>(Ký, ghi rõ họ tên)</small></div>
      <div>Người báo giá<small>(Ký, ghi rõ họ tên)</small></div>
    </div>
    <div class="qd-foot">
      <span class="thanks">${e(s.footer_note || "Cảm ơn Quý khách đã tin tưởng và ủng hộ!")}</span>
      <span>${e(s.name || "")}${s.phoneSales ? " · " + e(s.phoneSales) : ""}</span>
    </div>
  </div>`;
}

const LOGO_URL = () => new URL("./assets/logo.png", location.href).href;

/** In khổ A4 */
export async function printQuote(q) {
  const s = await store();
  printHtml(`Báo giá ${q.code || ""}`, buildHtml(q, s, LOGO_URL()), {
    size: "A4 portrait",
    css: CSS + " body { margin: 0; } th, td { border: 0; }",
  });
}

// ---------- Tải ảnh PNG ----------
async function toDataUrl(url) {
  try {
    const blob = await (await fetch(url)).blob();
    return await new Promise((ok, fail) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.onerror = fail;
      r.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

/** Đo chiều cao thật của mẫu bằng 1 khung ẩn rộng đúng khổ ảnh */
function measure(html) {
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${PAGE_W}px;padding:28px 34px;background:#fff;visibility:hidden;`;
  host.innerHTML = `<style>${CSS}</style>${html}`;
  document.body.appendChild(host);
  const h = Math.ceil(host.getBoundingClientRect().height);
  host.remove();
  return h;
}

const fileName = (q) =>
  `Bao-gia-${(q.code || new Date().toISOString().slice(0, 10)).replace(/[^\w-]+/g, "")}${
    q.customer_name ? "-" + q.customer_name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "") : ""
  }.png`;

/** Dựng ảnh PNG của báo giá -> Blob */
export async function renderQuoteImage(q) {
  const s = await store();
  const logo = await toDataUrl(LOGO_URL());
  const html = buildHtml(q, s, logo);
  const h = measure(html);

  // HTML trong SVG (foreignObject) -> vẽ lên canvas. Ảnh/logo phải là data URL.
  const xhtml = new XMLSerializer().serializeToString(
    Object.assign(document.createElement("div"), { innerHTML: `<style>${CSS}</style>${html}` }),
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_W}" height="${h}">
    <foreignObject x="0" y="0" width="100%" height="100%">
      <div xmlns="http://www.w3.org/1999/xhtml" style="width:${PAGE_W}px;padding:28px 34px;background:#fff;box-sizing:border-box">${xhtml}</div>
    </foreignObject></svg>`;
  const img = new Image();
  img.decoding = "sync";
  await new Promise((ok, fail) => {
    img.onload = ok;
    img.onerror = () => fail(new Error("Không dựng được ảnh báo giá"));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
  const canvas = document.createElement("canvas");
  canvas.width = PAGE_W * IMG_SCALE;
  canvas.height = h * IMG_SCALE;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(IMG_SCALE, IMG_SCALE);
  ctx.drawImage(img, 0, 0);
  return await new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("Không xuất được ảnh"))), "image/png"));
}

/** Tải ảnh báo giá về máy */
export async function downloadQuoteImage(q) {
  const blob = await renderQuoteImage(q);
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: fileName(q) });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return fileName(q);
}
