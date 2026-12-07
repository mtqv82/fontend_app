// LỊCH SỬ MUA HÀNG & ĐỔI TRẢ của 1 khách
import { escapeHtml, fmtMoney } from "../utils/utils.js";
import { fetchCustomerHistory, returnInvoiceItemsApi } from "./../api.js";
import { fetchCustomerDebt } from "../api/debts.js";
import { showCustomAlert, showConfirm } from "./../alert.js";
import { openPayDebtModal } from "../pos/pos-debt-pay.js";
import { reprintInvoice } from "../invoice.js";
import { loadAndRenderTable } from "../product.js";

const p2 = (n) => String(n).padStart(2, "0");
const fmtDT = (d) => {
  const t = new Date(d);
  return isNaN(t) ? "" : `${p2(t.getDate())}/${p2(t.getMonth() + 1)}/${t.getFullYear()} ${p2(t.getHours())}:${p2(t.getMinutes())}`;
};

let state = { customerId: null, phone: "", invoices: [], customer: null, totalDebt: 0, filter: "all" };

function getModal() {
  let m = document.getElementById("cx-history-modal");
  if (m) return m;
  m = document.createElement("div");
  m.id = "cx-history-modal";
  m.className = "qp-modal cx-hmodal";
  m.innerHTML = `<div class="qp-modal-box cx-hbox" role="dialog" aria-modal="true">
      <div class="cx-hhead" id="cx-hhead"></div>
      <div class="cx-hfilter" id="cx-hfilter"></div>
      <div class="cx-hbody" id="cx-hbody"></div>
    </div>`;
  document.body.appendChild(m);

  m.addEventListener("mousedown", (e) => e.target === m && close());
  m.addEventListener("click", onClick);
  m.addEventListener("input", onInput);
  m.addEventListener("change", onInput);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && m.classList.contains("show") && !document.querySelector("#qp-pay-modal, #invoice-modal.active")) close();
  });
  return m;
}

function close() {
  const m = document.getElementById("cx-history-modal");
  m?.classList.remove("show");
  setTimeout(() => m && (m.style.display = "none"), 150);
}

/** Mở lịch sử cho khách (id hoặc SĐT) */
export async function openCustomerHistory(customerId, phone = "") {
  if (!customerId && (!phone || phone === "null")) {
    showCustomAlert("Khách hàng này chưa có đủ thông tin (ID/SĐT) để tra cứu!", "error");
    return;
  }
  state = { ...state, customerId, phone, filter: "all" };
  const m = getModal();
  m.style.display = "flex";
  requestAnimationFrame(() => m.classList.add("show"));
  document.getElementById("cx-hbody").innerHTML = `<div class="qp-empty">Đang tải...</div>`;
  await reload();
}

async function reload() {
  try {
    const [invoices, debt] = await Promise.all([
      fetchCustomerHistory(state.customerId, state.phone),
      state.customerId ? fetchCustomerDebt(state.customerId).catch(() => null) : null,
    ]);
    state.invoices = invoices || [];
    state.customer = debt?.customer || null;
    state.totalDebt = Number(debt?.total_debt) || state.invoices.reduce((s, i) => s + Number(i.debt_amount || 0), 0);
    render();
  } catch (err) {
    document.getElementById("cx-hbody").innerHTML = `<div class="qp-empty">Lỗi kết nối máy chủ!</div>`;
  }
}

const isWalkIn = () => state.customer?.customer_code === "KH-LE";

function render() {
  const c = state.customer || {};
  const invs = state.invoices;
  const spent = invs.reduce((s, i) => s + Number(i.final_total || 0), 0);
  const returned = invs.filter((i) => i.raw_items.some((x) => Number(x.returned_qty) > 0)).length;

  document.getElementById("cx-hhead").innerHTML = `
    <div class="cx-avatar" style="background:#4f46e5">${escapeHtml((c.name || "?").trim().charAt(0).toUpperCase())}</div>
    <div class="cx-hwho">
      <h3>${escapeHtml(c.name || "Khách hàng")}</h3>
      <small>${c.phone ? `<i class="fa-solid fa-phone"></i> ${escapeHtml(c.phone)}` : "Chưa có SĐT"}${c.customer_code ? ` · ${escapeHtml(c.customer_code)}` : ""}${c.address ? ` · ${escapeHtml(c.address)}` : ""}</small>
    </div>
    <div class="cx-hkpi"><small>Số đơn</small><b>${invs.length}</b></div>
    <div class="cx-hkpi"><small>Tổng mua</small><b>${fmtMoney(spent)} ₫</b></div>
    <div class="cx-hkpi ${state.totalDebt > 0 ? "red" : "ok"}"><small>Đang nợ</small><b>${state.totalDebt > 0 ? fmtMoney(state.totalDebt) + " ₫" : "Không"}</b></div>
    ${state.totalDebt > 0 && !isWalkIn() ? `<button class="qp-btn qp-btn-danger qp-btn-sm" data-h="pay-all"><i class="fa-solid fa-hand-holding-dollar"></i> Thu nợ</button>` : ""}
    <button class="qp-x" data-h="close" title="Đóng (Esc)">&times;</button>`;

  const counts = { all: invs.length, debt: invs.filter((i) => Number(i.debt_amount) > 0).length, returned };
  document.getElementById("cx-hfilter").innerHTML = `
    <div class="qp-seg">
      <button data-h="filter" data-f="all" class="${state.filter === "all" ? "active" : ""}">Tất cả đơn <span>${counts.all}</span></button>
      <button data-h="filter" data-f="debt" class="${state.filter === "debt" ? "active" : ""}">Còn nợ <span>${counts.debt}</span></button>
      <button data-h="filter" data-f="returned" class="${state.filter === "returned" ? "active" : ""}">Có trả hàng <span>${counts.returned}</span></button>
    </div>
    <small class="qp-muted"><i class="fa-solid fa-circle-info"></i> Bấm "Đổi / Trả" trên đơn để nhận lại hàng — tiền trả hàng tự trừ vào nợ trước</small>`;

  const list = invs.filter((i) =>
    state.filter === "debt" ? Number(i.debt_amount) > 0 : state.filter === "returned" ? i.raw_items.some((x) => Number(x.returned_qty) > 0) : true,
  );
  document.getElementById("cx-hbody").innerHTML = list.length
    ? list.map(cardHtml).join("")
    : `<div class="qp-empty"><i class="fa-solid fa-receipt"></i><p>${invs.length ? "Không có đơn nào phù hợp" : "Khách này chưa có đơn hàng nào"}</p></div>`;
}

function methodPill(m = "") {
  const s = m.toLowerCase();
  if (s.includes("nợ")) return `<span class="qp-pill debt-m"><i class="fa-solid fa-book"></i> Ghi nợ</span>`;
  if (s.includes("chuyển") || s.includes("qr")) return `<span class="qp-pill bank"><i class="fa-solid fa-building-columns"></i> Chuyển khoản</span>`;
  return `<span class="qp-pill cash"><i class="fa-solid fa-money-bill-wave"></i> Tiền mặt</span>`;
}

function cardHtml(inv) {
  const items = inv.raw_items || [];
  const kept = items.filter((x) => Number(x.qty) > 0);
  const allReturned = items.length > 0 && !kept.length;
  const debt = Number(inv.debt_amount) || 0;
  const status = allReturned
    ? `<span class="qp-pill ret"><i class="fa-solid fa-rotate-left"></i> Đã trả hết hàng</span>`
    : debt > 0
      ? `<span class="qp-pill debt">Nợ ${fmtMoney(debt)} ₫</span>`
      : `<span class="qp-pill ok"><i class="fa-solid fa-check"></i> Đã thanh toán</span>`;

  const lines = items
    .map((x) => {
      const gone = Number(x.qty) === 0;
      return `<div class="cx-hitem ${gone ? "gone" : ""}">
        <div class="cx-hitem-name">
          <b>${escapeHtml(x.name)}</b>
          ${Number(x.returned_qty) > 0 ? `<span class="qp-pill ret">Đã trả ${x.returned_qty}</span>` : ""}
          ${x.serials?.length ? `<span class="qp-li-sn"><i class="fa-solid fa-barcode"></i> ${escapeHtml(x.serials.join(", "))}</span>` : ""}
        </div>
        <div class="cx-hitem-meta">
          ${x.warranty ? `<span><i class="fa-solid fa-shield-halved"></i> ${escapeHtml(x.warranty)}</span>` : ""}
          <span>${Number(x.qty)} × ${fmtMoney(x.price)}</span>
          <b>${fmtMoney(Number(x.qty) * Number(x.price))} ₫</b>
        </div>
      </div>`;
    })
    .join("");

  return `<div class="cx-hcard ${debt > 0 ? "has-debt" : ""} ${allReturned ? "all-ret" : ""}" data-inv="${inv.id}">
    <div class="cx-hcard-head">
      <div><b class="qp-inv-no">#${inv.id}</b> <span class="qp-muted">${fmtDT(inv.created_at)}</span> ${methodPill(inv.payment_method)}</div>
      <div class="cx-hcard-total">
        ${status}
        <b>${fmtMoney(inv.final_total)} ₫</b>
      </div>
    </div>
    <div class="cx-hitems">${lines || '<em class="qp-muted">Không có chi tiết</em>'}</div>
    ${inv.note ? `<div class="cx-hnote"><i class="fa-solid fa-note-sticky"></i> ${escapeHtml(inv.note)}</div>` : ""}
    <div class="cx-hcard-foot">
      ${debt > 0 ? `<span class="qp-muted">Đã trả ${fmtMoney(inv.paid_amount)} ₫</span>` : "<span></span>"}
      <div class="cx-hbtns">
        <button class="qp-btn qp-btn-ghost qp-btn-sm" data-h="print"><i class="fa-solid fa-print"></i> In lại</button>
        ${debt > 0 && !isWalkIn() ? `<button class="qp-btn qp-btn-soft qp-btn-sm" data-h="pay"><i class="fa-solid fa-hand-holding-dollar"></i> Thu nợ đơn này</button>` : ""}
        ${kept.length ? `<button class="qp-btn qp-btn-sm cx-btn-return" data-h="return"><i class="fa-solid fa-rotate-left"></i> Đổi / Trả</button>` : ""}
      </div>
    </div>
    <div class="cx-return" hidden></div>
  </div>`;
}

// ===== Khung trả hàng trong thẻ đơn =====
function openReturn(card, inv) {
  const box = card.querySelector(".cx-return");
  if (!box.hidden) {
    box.hidden = true;
    return;
  }
  const kept = inv.raw_items.map((x, i) => ({ ...x, idx: i })).filter((x) => Number(x.qty) > 0);
  box.innerHTML = `
    <div class="cx-return-title"><i class="fa-solid fa-box-open"></i> Chọn hàng khách trả lại</div>
    ${kept
      .map(
        (x) => `<div class="cx-rrow" data-idx="${x.idx}">
          <label class="qp-check"><input type="checkbox" class="cx-rchk" /> <b>${escapeHtml(x.name)}</b></label>
          <span class="qp-muted">${fmtMoney(x.price)} ₫ · đang giữ ${x.qty}</span>
          ${
            x.serials?.length
              ? `<div class="cx-rsn">${x.serials.map((s) => `<label class="cx-sn"><input type="checkbox" class="cx-rsn-chk" value="${escapeHtml(s)}" /> ${escapeHtml(s)}</label>`).join("")}</div>`
              : ""
          }
          <div class="qp-qty cx-rqty">
            <button type="button" data-h="rminus">−</button>
            <input type="number" class="cx-rq" min="1" max="${x.qty}" value="${x.qty}" />
            <button type="button" data-h="rplus">+</button>
          </div>
        </div>`,
      )
      .join("")}
    <div class="cx-rfoot">
      <span>Giá trị hàng trả: <b class="cx-rtotal">0 ₫</b></span>
      <button class="qp-btn qp-btn-ghost qp-btn-sm" data-h="rcancel">Hủy</button>
      <button class="qp-btn qp-btn-danger qp-btn-sm" data-h="rconfirm" disabled><i class="fa-solid fa-check"></i> Xác nhận trả hàng</button>
    </div>`;
  box.hidden = false;
}

function returnSelection(card, inv) {
  const out = [];
  card.querySelectorAll(".cx-rrow").forEach((row) => {
    if (!row.querySelector(".cx-rchk").checked) return;
    const item = inv.raw_items[Number(row.dataset.idx)];
    const qty = Math.min(Math.max(parseInt(row.querySelector(".cx-rq").value) || 1, 1), Number(item.qty));
    const serials = [...row.querySelectorAll(".cx-rsn-chk:checked")].map((c) => c.value);
    // detail_id: trả đúng dòng (1 hóa đơn có thể có nhiều dòng "Dịch vụ khác" cùng mã)
    out.push({ detail_id: item.detail_id, sku: item.sku, name: item.name, qty, price: item.price, serials, is_service: !!item.is_service });
  });
  return out;
}

function refreshReturnTotal(card, inv) {
  const sel = returnSelection(card, inv);
  card.querySelector(".cx-rtotal").textContent = fmtMoney(sel.reduce((s, x) => s + x.qty * Number(x.price), 0)) + " ₫";
  card.querySelector('[data-h="rconfirm"]').disabled = !sel.length;
}

function onInput(e) {
  const card = e.target.closest(".cx-hcard");
  const inv = card && state.invoices.find((i) => i.id == card.dataset.inv);
  if (!inv || !e.target.closest(".cx-return")) return;
  const row = e.target.closest(".cx-rrow");
  // Chọn serial -> tự tick món + số lượng = số serial
  if (e.target.classList.contains("cx-rsn-chk") && row) {
    const n = row.querySelectorAll(".cx-rsn-chk:checked").length;
    if (n) {
      row.querySelector(".cx-rchk").checked = true;
      row.querySelector(".cx-rq").value = n;
    }
  }
  if (e.target.classList.contains("cx-rq") && row) row.querySelector(".cx-rchk").checked = true;
  refreshReturnTotal(card, inv);
}

async function onClick(e) {
  const b = e.target.closest("[data-h]");
  if (!b) return;
  const act = b.dataset.h;
  if (act === "close") return close();
  if (act === "filter") {
    state.filter = b.dataset.f;
    return render();
  }
  if (act === "pay-all") {
    if (await openPayDebtModal({ customerId: state.customerId })) reload();
    return;
  }
  const card = b.closest(".cx-hcard");
  const inv = card && state.invoices.find((i) => i.id == card.dataset.inv);
  if (!inv) return;

  if (act === "print") return reprintInvoice(inv.id);
  if (act === "pay") {
    if (await openPayDebtModal({ customerId: state.customerId, invoiceId: inv.id })) reload();
    return;
  }
  if (act === "return") return openReturn(card, inv);
  if (act === "rcancel") return (card.querySelector(".cx-return").hidden = true);
  if (act === "rminus" || act === "rplus") {
    const row = b.closest(".cx-rrow");
    const input = row.querySelector(".cx-rq");
    const max = Number(input.max);
    input.value = Math.min(Math.max((parseInt(input.value) || 1) + (act === "rplus" ? 1 : -1), 1), max);
    row.querySelector(".cx-rchk").checked = true;
    return refreshReturnTotal(card, inv);
  }
  if (act === "rconfirm") {
    const items = returnSelection(card, inv);
    const bad = items.find((x) => x.serials.length && x.serials.length !== x.qty);
    if (bad) return showCustomAlert(`"${bad.name}": đã chọn ${bad.serials.length} serial nhưng trả ${bad.qty} cái.`, "warning");
    const value = items.reduce((s, x) => s + x.qty * Number(x.price), 0);
    const ok = await showConfirm({
      title: "Xác nhận trả hàng?",
      message: `Nhận lại ${items.reduce((s, x) => s + x.qty, 0)} sản phẩm (${fmtMoney(value)} ₫) của HĐ #${inv.id}.${
        items.some((x) => !x.is_service) ? " Hàng sẽ cộng lại vào kho." : " Dịch vụ chỉ hoàn tiền, không cộng kho."
      }`,
      confirmText: "Trả hàng",
      type: "warning",
    });
    if (!ok) return;
    b.disabled = true;
    b.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang xử lý...';
    const res = await returnInvoiceItemsApi(inv.id, items);
    if (!res.success) {
      showCustomAlert("Lỗi: " + res.error, "error");
      b.disabled = false;
      b.innerHTML = '<i class="fa-solid fa-check"></i> Xác nhận trả hàng';
      return;
    }
    showCustomAlert(res.message, "success", "Đã nhận trả hàng");
    ["refreshPosProducts", "refreshInvoiceHistory", "refreshCustomers", "refreshDebts"].forEach((ev) =>
      window.dispatchEvent(new Event(ev)),
    );
    loadAndRenderTable(); // tồn kho trang Kho
    reload();
  }
}

/** Gắn nút "x đơn" trong bảng khách hàng */
export function initCustomerHistoryEventInList() {
  document.querySelectorAll(".btn-view-cus-history").forEach((btn) => {
    if (btn.dataset.bound) return;
    btn.dataset.bound = "1";
    btn.addEventListener("click", () => openCustomerHistory(btn.dataset.id, btn.dataset.phone || ""));
  });
}
