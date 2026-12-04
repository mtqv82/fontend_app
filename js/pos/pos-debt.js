// TAB CÔNG NỢ KHÁCH: danh sách khách nợ, chi tiết, thu nợ, in lại phiếu thu
import { escapeHtml, fmtMoney } from "../utils/utils.js";
import { fetchDebtors, fetchCustomerDebt, fetchReceipt, fetchDebtPayments } from "../api/debts.js";
import { openPayDebtModal, printDebtReceipt } from "./pos-debt-pay.js";
import { reprintInvoice } from "../invoice.js";
import { showCustomAlert } from "../alert.js";

let debtors = [];
let currentId = null;
let detail = null;
let detailTab = "invoices";

const p2 = (n) => String(n).padStart(2, "0");
const fmtD = (d) => {
  const dt = new Date(d);
  return isNaN(dt) ? "" : `${p2(dt.getDate())}/${p2(dt.getMonth() + 1)}/${dt.getFullYear()}`;
};
const fmtDT = (d) => {
  const dt = new Date(d);
  return isNaN(dt) ? "" : `${fmtD(d)} ${p2(dt.getHours())}:${p2(dt.getMinutes())}`;
};
const daysAgo = (d) => Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
const norm = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase();
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};

export function initPosDebt() {
  const view = document.getElementById("pos-debt-view");
  if (!view) return;
  let loaded = false;

  window.addEventListener("posTabShown", (e) => e.detail === "pos-debt-view" && loadDebtors());
  window.addEventListener("refreshDebts", () => (loaded ? loadDebtors() : refreshBadge()));
  document.getElementById("debt-search")?.addEventListener("input", renderList);

  document.getElementById("debt-list")?.addEventListener("click", (e) => {
    const li = e.target.closest("[data-cus]");
    if (li) openDetail(Number(li.dataset.cus));
  });

  document.getElementById("debt-detail")?.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const act = b.dataset.act;
    if (act === "pay") openPayDebtModal({ customerId: currentId });
    if (act === "pay-inv") openPayDebtModal({ customerId: currentId, invoiceId: Number(b.dataset.id) });
    if (act === "print-inv") reprintInvoice(Number(b.dataset.id));
    if (act === "tab") {
      detailTab = b.dataset.tab;
      renderDetail();
    }
    if (act === "receipt") {
      try {
        printDebtReceipt(await fetchReceipt(b.dataset.code));
      } catch (err) {
        showCustomAlert(err.message, "error");
      }
    }
  });

  async function loadDebtors() {
    loaded = true;
    try {
      debtors = await fetchDebtors();
    } catch (err) {
      document.getElementById("debt-list").innerHTML = `<div class="qp-empty">${escapeHtml(err.message)}</div>`;
      return;
    }
    updateBadge();
    renderSummary();
    renderList();
    if (currentId) openDetail(currentId, { keepTab: true });
  }

  refreshBadge();
}

async function refreshBadge() {
  try {
    debtors = await fetchDebtors();
    updateBadge();
  } catch {}
}

function updateBadge() {
  const b = document.getElementById("qp-debt-badge");
  if (!b) return;
  b.hidden = !debtors.length;
  b.textContent = debtors.length;
}

async function renderSummary() {
  const box = document.getElementById("debt-summary");
  if (!box) return;
  const total = debtors.reduce((s, d) => s + Number(d.total_debt), 0);
  const overdue = debtors.filter((d) => daysAgo(d.oldest_debt_at) > 30).length;
  let collected = 0, receipts = 0;
  try {
    const pays = await fetchDebtPayments({ from: today(), to: today() });
    collected = pays.reduce((s, p) => s + Number(p.amount), 0);
    receipts = pays.length;
  } catch {}
  box.innerHTML = `
    <div class="qp-ds-main"><small>Tổng khách đang nợ</small><b>${fmtMoney(total)} ₫</b></div>
    <div class="qp-ds-row">
      <span><i class="fa-solid fa-users"></i> ${debtors.length} khách</span>
      ${overdue ? `<span class="warn"><i class="fa-solid fa-clock"></i> ${overdue} nợ quá 30 ngày</span>` : ""}
      <span class="ok"><i class="fa-solid fa-arrow-down"></i> Hôm nay thu ${fmtMoney(collected)} ₫${receipts ? ` (${receipts} phiếu)` : ""}</span>
    </div>`;
}

function renderList() {
  const box = document.getElementById("debt-list");
  if (!box) return;
  const q = norm(document.getElementById("debt-search")?.value.trim());
  const list = debtors.filter((d) => !q || norm(`${d.name} ${d.phone || ""} ${d.customer_code}`).includes(q));
  if (!debtors.length) {
    box.innerHTML = `<div class="qp-empty"><i class="fa-solid fa-face-smile"></i><p>Không có khách nào đang nợ</p></div>`;
    return;
  }
  if (!list.length) {
    box.innerHTML = `<div class="qp-empty">Không tìm thấy khách phù hợp</div>`;
    return;
  }
  box.innerHTML = list
    .map((d) => {
      const age = daysAgo(d.oldest_debt_at);
      return `<button class="qp-debtor ${d.id === currentId ? "active" : ""}" data-cus="${d.id}">
        <div class="qp-pay-avatar">${escapeHtml((d.name || "?").trim().charAt(0).toUpperCase())}</div>
        <div class="qp-debtor-info">
          <b>${escapeHtml(d.name)}</b>
          <small>${escapeHtml(d.phone || "Không SĐT")} · ${d.invoice_count} HĐ</small>
        </div>
        <div class="qp-debtor-amt">
          <b>${fmtMoney(d.total_debt)}</b>
          <small class="${age > 30 ? "warn" : ""}">${age <= 0 ? "hôm nay" : age + " ngày"}</small>
        </div>
      </button>`;
    })
    .join("");
}

async function openDetail(id, { keepTab = false } = {}) {
  currentId = id;
  if (!keepTab) detailTab = "invoices";
  document.querySelectorAll("#debt-list .qp-debtor").forEach((b) => b.classList.toggle("active", Number(b.dataset.cus) === id));
  try {
    detail = await fetchCustomerDebt(id);
  } catch (err) {
    showCustomAlert(err.message, "error");
    return;
  }
  renderDetail();
}

function renderDetail() {
  const box = document.getElementById("debt-detail");
  if (!box || !detail) return;
  const c = detail.customer;
  const invRows = detail.invoices
    .map(
      (i) => `<tr>
        <td><b>#${i.id}</b><div class="qp-muted">${fmtDT(i.created_at)}</div></td>
        <td class="qp-items-sum">${escapeHtml(i.items_summary || "")}</td>
        <td class="num">${fmtMoney(i.final_total)}</td>
        <td class="num">${fmtMoney(i.paid_amount)}</td>
        <td class="num"><b class="qp-red">${fmtMoney(i.debt_amount)}</b><div class="qp-muted">${daysAgo(i.created_at) > 0 ? daysAgo(i.created_at) + " ngày" : "hôm nay"}</div></td>
        <td class="qp-actions">
          <button class="qp-icon-btn" data-act="print-inv" data-id="${i.id}" title="In lại hóa đơn"><i class="fa-solid fa-print"></i></button>
          <button class="qp-icon-btn danger" data-act="pay-inv" data-id="${i.id}" title="Thu riêng hóa đơn này"><i class="fa-solid fa-hand-holding-dollar"></i></button>
        </td>
      </tr>`,
    )
    .join("");
  const payRows = detail.payments
    .map(
      (p) => `<tr>
        <td><b>${escapeHtml(p.receipt_code)}</b><div class="qp-muted">${fmtDT(p.created_at)}</div></td>
        <td class="num"><b class="qp-green">${fmtMoney(p.amount)}</b></td>
        <td>${escapeHtml(p.payment_method || "")}</td>
        <td class="qp-items-sum">${escapeHtml(p.allocations || "")}${p.note ? `<div class="qp-muted">${escapeHtml(p.note)}</div>` : ""}</td>
        <td class="qp-actions"><button class="qp-icon-btn" data-act="receipt" data-code="${escapeHtml(p.receipt_code)}" title="In lại phiếu thu"><i class="fa-solid fa-print"></i></button></td>
      </tr>`,
    )
    .join("");

  box.innerHTML = `
    <div class="qp-dd-head">
      <div class="qp-pay-avatar big">${escapeHtml((c.name || "?").trim().charAt(0).toUpperCase())}</div>
      <div class="qp-dd-info">
        <h3>${escapeHtml(c.name)} ${c.type === "Khách thợ" ? `<span class="qp-tag">Thợ</span>` : ""}</h3>
        <div class="qp-muted"><i class="fa-solid fa-phone"></i> ${escapeHtml(c.phone || "Chưa có SĐT")} ${c.address ? ` · <i class="fa-solid fa-location-dot"></i> ${escapeHtml(c.address)}` : ""} · ${escapeHtml(c.customer_code)}</div>
      </div>
      <div class="qp-dd-total">
        <small>Đang nợ</small>
        <b>${fmtMoney(detail.total_debt)} ₫</b>
      </div>
      <button class="qp-btn qp-btn-primary" data-act="pay" ${detail.total_debt > 0 ? "" : "disabled"}><i class="fa-solid fa-hand-holding-dollar"></i> Thu nợ</button>
    </div>
    <div class="qp-subtabs">
      <button data-act="tab" data-tab="invoices" class="${detailTab === "invoices" ? "active" : ""}">Hóa đơn còn nợ <span>${detail.invoices.length}</span></button>
      <button data-act="tab" data-tab="payments" class="${detailTab === "payments" ? "active" : ""}">Lịch sử thu nợ <span>${detail.payments.length}</span></button>
    </div>
    <div class="qp-dd-body">
      ${
        detailTab === "invoices"
          ? detail.invoices.length
            ? `<table class="qp-table"><thead><tr><th>Hóa đơn</th><th>Hàng hóa</th><th class="num">Tổng</th><th class="num">Đã trả</th><th class="num">Còn nợ</th><th></th></tr></thead><tbody>${invRows}</tbody></table>`
            : `<div class="qp-empty"><i class="fa-solid fa-circle-check"></i><p>Khách đã trả hết nợ</p></div>`
          : detail.payments.length
            ? `<table class="qp-table"><thead><tr><th>Phiếu thu</th><th class="num">Số tiền</th><th>Hình thức</th><th>Trừ vào</th><th></th></tr></thead><tbody>${payRows}</tbody></table>`
            : `<div class="qp-empty">Chưa có lần thu nợ nào</div>`
      }
    </div>`;
}
