// Danh sách hóa đơn: gộp theo hóa đơn, thẻ tổng hợp, trạng thái nợ
import { fmtMoney, escapeHtml } from "../utils/utils.js";

const p2 = (n) => String(n).padStart(2, "0");
const fmtDT = (d) => {
  const dt = new Date(d);
  return isNaN(dt) ? "" : `${p2(dt.getDate())}/${p2(dt.getMonth() + 1)}/${dt.getFullYear()} ${p2(dt.getHours())}:${p2(dt.getMinutes())}`;
};
// Giá trị cho ô chọn ngày giờ (datetime-local): "YYYY-MM-DDTHH:mm" theo giờ máy
const isoLocal = (d) => {
  const dt = new Date(d);
  return isNaN(dt) ? "" : `${dt.getFullYear()}-${p2(dt.getMonth() + 1)}-${p2(dt.getDate())}T${p2(dt.getHours())}:${p2(dt.getMinutes())}`;
};

/** Gộp các dòng (mỗi dòng = 1 món) thành danh sách hóa đơn */
export function groupInvoices(rows) {
  const map = new Map();
  for (const r of rows || []) {
    let inv = map.get(r.invoice_id);
    if (!inv) {
      inv = {
        id: r.invoice_id,
        created_at: r.created_at,
        customer_id: r.customer_id,
        customer_code: r.customer_code,
        customer_name: r.customer_name || "Khách lẻ",
        customer_phone: r.customer_phone || "",
        customer_address: r.customer_address || "",
        sub_total: Number(r.sub_total) || 0,
        discount: Number(r.discount) || 0,
        vat: Number(r.vat_amount) || 0,
        final_total: Number(r.final_total) || 0,
        paid: Number(r.paid_amount ?? r.final_total) || 0,
        debt: Number(r.debt_amount) || 0,
        method: r.payment_method || "",
        note: r.invoice_note || "",
        items: [],
        cost: 0,
        returned: 0,
      };
      map.set(r.invoice_id, inv);
    }
    if (r.detail_id) {
      const it = {
        detail_id: r.detail_id,
        sku: r.product_sku,
        name: r.product_name || "",
        qty: Number(r.qty) || 0,
        returned_qty: Number(r.returned_qty) || 0,
        price: Number(r.price) || 0,
        cost: Number(r.cost_price) || 0,
        warranty: r.warranty || "",
        serials: r.serials || "",
        category: r.category || "",
        is_service: !!r.is_service,
      };
      inv.items.push(it);
      inv.cost += it.cost * it.qty;
      inv.returned += it.returned_qty;
    }
  }
  for (const inv of map.values()) {
    const goods = inv.items.reduce((s, i) => s + i.price * i.qty, 0);
    inv.profit = goods - inv.discount - inv.cost;
  }
  return [...map.values()];
}

export function renderStats(invoices) {
  const box = document.getElementById("hist-cards");
  if (!box) return;
  const sum = (f) => invoices.reduce((s, i) => s + f(i), 0);
  const revenue = sum((i) => i.final_total);
  const profit = sum((i) => i.profit);
  const debt = sum((i) => i.debt);
  const debtCount = invoices.filter((i) => i.debt > 0).length;
  const returned = invoices.filter((i) => i.returned > 0).length;
  const card = (icon, cls, label, value, sub = "") =>
    `<div class="qp-stat ${cls}"><i class="fa-solid ${icon}"></i><div><small>${label}</small><b>${value}</b>${sub ? `<em>${sub}</em>` : ""}</div></div>`;
  box.innerHTML =
    card("fa-file-invoice", "blue", "Số hóa đơn", invoices.length, returned ? `${returned} đơn có trả hàng` : "") +
    card("fa-sack-dollar", "indigo", "Doanh thu", fmtMoney(revenue) + " ₫", `Đã thu ${fmtMoney(revenue - debt)} ₫`) +
    card("fa-chart-line", "green", "Lợi nhuận", fmtMoney(profit) + " ₫", revenue ? `Biên lãi ${((profit / (revenue || 1)) * 100).toFixed(1)}%` : "") +
    card("fa-book", debt ? "red" : "gray", "Khách còn nợ", fmtMoney(debt) + " ₫", debtCount ? `${debtCount} hóa đơn` : "Không có");
}

const ed = (id, field, val, inner, cls = "") =>
  `<span class="editable-cell ${cls}" data-id="${id}" data-field="${field}" data-val="${escapeHtml(val)}"><span class="cell-content">${inner}</span></span>`;

/** Nhãn cách thanh toán, bấm vào để đổi (lỡ ghi nhầm): tiền mặt / chuyển khoản / ghi nợ */
function methodBadge(inv) {
  const m = inv.method.toLowerCase();
  const kind = m.includes("nợ") ? "debt" : m.includes("chuyển") || m.includes("qr") ? "bank" : "cash";
  const pill = {
    debt: `<span class="qp-pill debt-m"><i class="fa-solid fa-book"></i> Ghi nợ</span>`,
    bank: `<span class="qp-pill bank"><i class="fa-solid fa-building-columns"></i> CK</span>`,
    cash: `<span class="qp-pill cash"><i class="fa-solid fa-money-bill-wave"></i> Tiền mặt</span>`,
  }[kind];
  return `<span class="qp-method-edit" data-id="${inv.id}" data-kind="${kind}" title="Bấm để đổi cách thanh toán">${pill}</span>`;
}

function rowHtml(inv) {
  const walkIn = inv.customer_code === "KH-LE";
  const items = inv.items
    .map((it) => {
      const gone = it.qty === 0;
      return `<div class="qp-li ${gone ? "gone" : ""}">
        <div class="qp-li-name">
          ${ed(it.detail_id, "product_name", it.name, escapeHtml(it.name))}
          ${it.returned_qty ? `<span class="qp-pill ret">Trả ${it.returned_qty}</span>` : ""}
          ${it.serials ? `<span class="qp-li-sn" title="${it.is_service ? "Ghi chú: " : ""}${escapeHtml(it.serials)}"><i class="fa-solid ${it.is_service ? "fa-note-sticky" : "fa-barcode"}"></i> ${escapeHtml(it.serials)}</span>` : ""}
        </div>
        <div class="qp-li-meta">
          ${it.is_service ? `<span class="qp-li-cat is-svc" title="Dịch vụ (không trừ kho)"><i class="fa-solid fa-screwdriver-wrench"></i> Dịch vụ</span>` : ed(it.detail_id, "category", it.category, escapeHtml(it.category || "—"), "qp-li-cat")}
          <span class="qp-li-calc">${ed(it.detail_id, "qty", it.qty, it.qty)} × ${ed(it.detail_id, "price", it.price, fmtMoney(it.price))}</span>
          <span class="qp-li-wty" title="Bảo hành"><i class="fa-solid fa-shield-halved"></i> ${ed(it.detail_id, "warranty", it.warranty, escapeHtml(it.warranty) || "—")}</span>
          <span class="qp-li-cost" title="Giá vốn / 1 sp">vốn ${ed(it.detail_id, "cost_price", it.cost, fmtMoney(it.cost))}</span>
        </div>
      </div>`;
    })
    .join("");

  const payCell =
    inv.debt > 0
      ? `<div class="qp-paid">Đã trả ${fmtMoney(inv.paid)}</div><div class="qp-pill debt">Nợ ${fmtMoney(inv.debt)}</div>`
      : `<div class="qp-pill ok"><i class="fa-solid fa-check"></i> Đã thanh toán</div>`;
  const profitCls = inv.profit > 0 ? "pos" : inv.profit < 0 ? "neg" : "";

  return `<tr data-inv="${inv.id}" class="${inv.debt > 0 ? "has-debt" : ""}">
    <td>
      <div class="qp-inv-no">#${inv.id}</div>
      <div class="qp-inv-date" title="Nhấp đúp để sửa ngày">${ed(inv.id, "created_at", isoLocal(inv.created_at), fmtDT(inv.created_at))}</div>
      ${methodBadge(inv)}
    </td>
    <td class="qp-cus-cell">
      ${ed(inv.id, "customer_name", inv.customer_name, `<b>${escapeHtml(inv.customer_name)}</b>`)}
      ${walkIn ? "" : `<div>${ed(inv.id, "customer_phone", inv.customer_phone, escapeHtml(inv.customer_phone) || '<em class="qp-muted">+ SĐT</em>')}</div>`}
      <div class="qp-muted">${ed(inv.id, "customer_address", inv.customer_address, escapeHtml(inv.customer_address) || '<em class="qp-muted">+ địa chỉ</em>')}</div>
    </td>
    <td class="qp-items-cell">${items || '<em class="qp-muted">Không có hàng</em>'}</td>
    <td class="num">
      <div class="qp-total-num">${fmtMoney(inv.final_total)}</div>
      <div class="qp-sub">Giảm ${ed(inv.id, "discount", inv.discount, inv.discount ? "-" + fmtMoney(inv.discount) : "0")}</div>
      ${inv.vat ? `<div class="qp-sub">VAT +${fmtMoney(inv.vat)}</div>` : ""}
    </td>
    <td class="num">${payCell}</td>
    <td class="num"><span class="qp-profit ${profitCls}">${inv.profit > 0 ? "+" : ""}${fmtMoney(inv.profit)}</span></td>
    <td class="qp-note-cell">${ed(inv.id, "invoice_note", inv.note, escapeHtml(inv.note) || '<em class="qp-muted">+ ghi chú</em>')}</td>
    <td class="qp-actions">
      <button class="qp-icon-btn" data-act="print" title="In lại hóa đơn"><i class="fa-solid fa-print"></i></button>
      ${inv.debt > 0 && !walkIn ? `<button class="qp-icon-btn danger" data-act="pay" title="Thu nợ hóa đơn này"><i class="fa-solid fa-hand-holding-dollar"></i></button>` : ""}
    </td>
  </tr>`;
}

export function renderInvoiceRows(invoices, limit) {
  const tbody = document.getElementById("pos-history-tbody");
  const more = document.getElementById("hist-more");
  if (!tbody) return;
  if (!invoices.length) {
    tbody.innerHTML = `<tr><td colspan="8"><div class="qp-empty"><i class="fa-solid fa-box-open"></i><p>Không có hóa đơn nào phù hợp</p></div></td></tr>`;
    if (more) more.innerHTML = "";
    return;
  }
  tbody.innerHTML = invoices.slice(0, limit).map(rowHtml).join("");
  if (more) {
    more.innerHTML =
      invoices.length > limit
        ? `<button class="qp-btn qp-btn-ghost qp-btn-sm" id="hist-more-btn">Xem thêm (${invoices.length - limit} hóa đơn)</button>`
        : `<span class="qp-muted">Đã hiện tất cả ${invoices.length} hóa đơn</span>`;
  }
}
