// Tab "Lịch sử phiếu" + cửa sổ chi tiết / hủy / in phiếu
import { fetchPurchases, fetchPurchaseDetail, cancelPurchase, updatePurchase, payPurchase } from "../api/purchases.js";
import { getSettings } from "../api.js";
import { showCustomAlert, showConfirm } from "../alert.js";
import { escapeHtml, fmtMoney } from "../utils/utils.js";
import { askPayment } from "./pay-dialog.js";
import { TYPE_LABELS, parseMoney, money, fmtDateTime, debounce, moneyToWords, invalidateProducts, attachProductSuggest } from "./shared.js";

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
  $("po-detail-edit").addEventListener("click", showEditForm);
  $("po-detail-pay").addEventListener("click", doPay);
  $("po-detail-back").addEventListener("click", () => current && openPurchaseDetail(current.id));
  $("po-detail-save").addEventListener("click", doSave);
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
    </div>${paymentHistory(po.payments)}${editHistory(po.edits)}`;
  setEditing(false, cancelled);
  $("po-detail-modal").style.display = "flex";
}

// Các lần đã trả nợ
function paymentHistory(list = []) {
  if (!list.length) return "";
  return `<div class="po-edits"><b>Các lần trả nợ (${list.length})</b><ul>${list
    .map((p) => `<li>${fmtDateTime(p.created_at)} · <b>${money(p.amount)}</b> · ${p.fund === "BANK" ? "Ngân hàng" : "Tiền mặt"} · ${escapeHtml(p.note || "")}</li>`)
    .join("")}</ul></div>`;
}

async function doPay() {
  if (!current) return;
  const po = current;
  const data = await askPayment(`Trả nợ phiếu ${po.code}`, Number(po.debt_amount));
  if (!data) return;
  try {
    const res = await payPurchase(po.id, data);
    showCustomAlert(res.message, "success");
    await loadPurchaseHistory();
    await openPurchaseDetail(po.id);
    onChanged();
  } catch (err) {
    showCustomAlert(err.message, "error", "Không trả được");
  }
}

// Nhật ký sửa: máy nào, IP, lúc nào, sửa gì
function editHistory(edits = []) {
  if (!edits.length) return "";
  return `<div class="po-edits"><b>Lịch sử sửa (${edits.length})</b>${edits
    .map(
      (e) => `<div class="po-edit-log"><div><b>${escapeHtml(e.device_name || "Không rõ máy")}</b> · IP ${escapeHtml(e.ip || "—")} · ${fmtDateTime(e.created_at)}</div>
        <ul>${String(e.changes).split("\n").map((c) => `<li>${escapeHtml(c)}</li>`).join("")}</ul></div>`,
    )
    .join("")}</div>`;
}

function setEditing(editing, cancelled = false) {
  const show = (id, on) => ($(id).style.display = on ? "" : "none");
  show("po-detail-edit", !editing && !cancelled);
  show("po-detail-cancel", !editing && !cancelled);
  show("po-detail-print", !editing);
  show("po-detail-pay", !editing && !cancelled && Number(current?.debt_amount) > 0);
  show("po-detail-back", editing);
  show("po-detail-save", editing);
}

function showEditForm() {
  if (!current) return;
  const po = current;
  const buy = po.type === "BUYBACK";
  const field = (label, key, value) =>
    `<label>${label}<input data-f="${key}" value="${escapeHtml(value || "")}"></label>`;
  $("po-detail-body").innerHTML = `
    <div class="po-edit-grid">
      ${field(buy ? "Người bán" : "Nhà cung cấp", "name", po.partner_name)}
      ${field("SĐT", "phone", po.partner_phone)}
      ${buy ? field("CCCD", "id_card", po.partner_id_card) + field("Địa chỉ", "address", po.partner_address) : ""}
      <label>Thanh toán<select data-f="payment_method">${[...new Set(["Tiền mặt", "Chuyển khoản", po.payment_method])]
        .map((m) => `<option ${m === po.payment_method ? "selected" : ""}>${escapeHtml(m)}</option>`)
        .join("")}</select></label>
      ${field("Ghi chú", "note", po.note)}
      <label>Đã trả (để trống = giữ như cũ)<input data-f="paid_amount" inputmode="numeric" placeholder="${fmtMoney(po.paid_amount)}"></label>
    </div>
    <table class="data-table po-edit-table">
      <thead><tr><th>Sản phẩm</th><th>Serial (cách nhau dấu phẩy)</th><th>SL</th><th>Giá nhập</th><th>Bỏ</th></tr></thead>
      <tbody>${po.items
        .map(
          (i) => `<tr data-item="${i.id}">
          <td><div class="po-search-wrap"><input data-i="name" value="${escapeHtml(i.product_name)}" autocomplete="off">
            <ul class="custom-suggest-list" style="display:none"></ul></div><small data-i="sku-note">${escapeHtml(i.product_sku)}</small></td>
          <td><input data-i="serials" value="${escapeHtml(i.serials || "")}"></td>
          <td><input data-i="qty" type="number" min="1" value="${i.qty}" style="width:70px"></td>
          <td><input data-i="cost_price" inputmode="numeric" value="${fmtMoney(i.cost_price)}" style="width:120px"></td>
          <td><input data-i="remove" type="checkbox"></td></tr>`,
        )
        .join("")}</tbody>
    </table>
    <p style="font-size:12px;color:#64748b">Máy sửa, IP và giờ sửa được ghi lại trong phiếu. Muốn thêm món hàng mới thì lập phiếu khác.<br>
      Ô sản phẩm: <b>chọn gợi ý</b> để đổi sang hàng đó trong kho; <b>gõ tên mà không chọn</b> để đổi tên sản phẩm hiện tại.</p>`;
  $("po-detail-body")
    .querySelectorAll("tr[data-item]")
    .forEach((tr) => attachItemSuggest(tr, po.items.find((i) => i.id === Number(tr.dataset.item))));
  setEditing(true);
}

// Gợi ý hàng trong kho khi gõ tên; chọn thì dòng này chuyển sang sản phẩm đó (tr.dataset.sku)
function attachItemSuggest(tr, item) {
  const input = tr.querySelector('[data-i="name"]');
  const note = tr.querySelector('[data-i="sku-note"]');
  attachProductSuggest(
    input,
    tr.querySelector(".custom-suggest-list"),
    (p) => {
      const changed = p.sku !== item.product_sku;
      input.value = changed ? p.name : item.product_name;
      tr.dataset.sku = changed ? p.sku : "";
      note.innerHTML = changed
        ? `<span class="po-swap">Đổi sang ${escapeHtml(p.sku)} (đang là ${escapeHtml(item.product_sku)})</span>`
        : escapeHtml(item.product_sku);
    },
    { autoSelect: false, exclude: (p) => p.sku === (tr.dataset.sku || item.product_sku) },
  );
  // Gõ tiếp sau khi đã chọn -> bỏ lựa chọn, quay về sản phẩm cũ
  input.addEventListener("input", () => {
    tr.dataset.sku = "";
    note.textContent = item.product_sku;
  });
}

async function doSave() {
  if (!current) return;
  const body = $("po-detail-body");
  const f = (key) => body.querySelector(`[data-f="${key}"]`)?.value.trim();
  const paid = f("paid_amount");
  const data = {
    edit_count: current.edits?.length || 0,
    partner: { name: f("name"), phone: f("phone"), id_card: f("id_card"), address: f("address") },
    payment_method: f("payment_method"),
    note: f("note"),
    paid_amount: paid ? parseMoney(paid) : "",
    items: [...body.querySelectorAll("tr[data-item]")].map((tr) => {
      const v = (key) => tr.querySelector(`[data-i="${key}"]`);
      return {
        id: Number(tr.dataset.item),
        sku: tr.dataset.sku || "",
        name: v("name").value,
        serials: v("serials").value,
        qty: Number(v("qty").value),
        cost_price: parseMoney(v("cost_price").value),
        remove: v("remove").checked,
      };
    }),
  };
  const btn = $("po-detail-save");
  btn.disabled = true;
  try {
    const res = await updatePurchase(current.id, data);
    showCustomAlert(res.message, "success");
    const id = current.id;
    invalidateProducts();
    await loadPurchaseHistory();
    await openPurchaseDetail(id);
    onChanged();
  } catch (err) {
    showCustomAlert(err.message, "error", "Không lưu được");
  } finally {
    btn.disabled = false;
  }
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
