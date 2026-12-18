import { fetchInvoices, updateInvoiceField } from "../api.js";
import { escapeHtml } from "../utils/utils.js";
import { groupInvoices, renderStats, renderInvoiceRows } from "./pos-history-ui.js";
import { exportInvoicesToCsv } from "./pos-history-export.js";
import { showCustomAlert } from "../alert.js";
import { reprintInvoice } from "../invoice.js";
import { openPayDebtModal } from "./pos-debt-pay.js";

const PAGE = 50;
let rawRows = [];
let invoices = [];
let filtered = [];
let limit = PAGE;

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function presetRange(p) {
  const now = new Date();
  const d = (y, m, day) => ymd(new Date(y, m, day));
  const Y = now.getFullYear(), M = now.getMonth(), D = now.getDate();
  switch (p) {
    case "today": return [d(Y, M, D), d(Y, M, D)];
    case "yesterday": return [d(Y, M, D - 1), d(Y, M, D - 1)];
    case "7d": return [d(Y, M, D - 6), d(Y, M, D)];
    case "month": return [d(Y, M, 1), d(Y, M, D)];
    case "lastmonth": return [d(Y, M - 1, 1), d(Y, M, 0)];
    default: return ["", ""];
  }
}

export function initPosHistory() {
  const view = document.getElementById("pos-history-view");
  if (!view) return;
  const from = document.getElementById("history-date-from");
  const to = document.getElementById("history-date-to");
  const search = document.getElementById("history-search");
  const status = document.getElementById("hist-status");
  const presets = document.getElementById("hist-presets");
  let loaded = false;

  const setPreset = (p) => {
    [from.value, to.value] = presetRange(p);
    presets.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.preset === p));
  };
  setPreset("month");

  const applyStatus = () => {
    const s = status.value;
    filtered = invoices.filter((i) =>
      s === "debt" ? i.debt > 0 : s === "paid" ? i.debt <= 0 : s === "returned" ? i.returned > 0 : true,
    );
    renderStats(filtered);
    renderInvoiceRows(filtered, limit);
  };

  const load = async () => {
    loaded = true;
    const tbody = document.getElementById("pos-history-tbody");
    if (tbody && !invoices.length) tbody.innerHTML = `<tr><td colspan="8" class="qp-empty">Đang tải...</td></tr>`;
    rawRows = await fetchInvoices({ fromDate: from.value, toDate: to.value, keyword: search.value.trim() });
    invoices = groupInvoices(rawRows);
    applyStatus();
  };

  window.addEventListener("posTabShown", (e) => e.detail === "pos-history-view" && load());
  window.addEventListener("refreshInvoiceHistory", () => loaded && load());

  presets.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-preset]");
    if (!b) return;
    setPreset(b.dataset.preset);
    limit = PAGE;
    load();
  });
  [from, to].forEach((el) =>
    el.addEventListener("change", () => {
      presets.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      limit = PAGE;
      load();
    }),
  );
  let t;
  search.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(() => {
      limit = PAGE;
      load();
    }, 250);
  });
  status.addEventListener("change", () => {
    limit = PAGE;
    applyStatus();
  });
  document.getElementById("hist-more")?.addEventListener("click", (e) => {
    if (e.target.id !== "hist-more-btn") return;
    limit += PAGE;
    renderInvoiceRows(filtered, limit);
  });
  document.getElementById("btn-export-history")?.addEventListener("click", () => {
    const ids = new Set(filtered.map((i) => i.id));
    exportInvoicesToCsv(rawRows.filter((r) => ids.has(r.invoice_id)));
  });

  // Nút In lại / Thu nợ
  view.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    const id = Number(btn.closest("tr[data-inv]")?.dataset.inv);
    const inv = invoices.find((i) => i.id === id);
    if (!inv) return;
    if (btn.dataset.act === "print") reprintInvoice(id);
    if (btn.dataset.act === "pay") openPayDebtModal({ customerId: inv.customer_id, invoiceId: id });
  });

  // ===== Đổi cách thanh toán: bấm vào nhãn Tiền mặt / CK / Ghi nợ =====
  view.addEventListener("click", (e) => {
    const box = e.target.closest(".qp-method-edit");
    if (!box || box.querySelector("select, input")) return;
    const names = { cash: "Tiền mặt", bank: "Chuyển khoản NH (QR)", debt: "Nợ / Trả chậm" };
    const old = names[box.dataset.kind];
    const keep = box.innerHTML;
    const sel = document.createElement("select");
    sel.className = "qp-inline-input";
    sel.innerHTML = `<option value="${names.cash}">Tiền mặt</option><option value="${names.bank}">Chuyển khoản</option><option value="${names.debt}">Ghi nợ</option>`;
    sel.value = old;
    box.innerHTML = "";
    box.appendChild(sel);
    sel.focus();
    let done = false;
    const cancel = () => {
      if (done) return;
      done = true;
      box.innerHTML = keep;
    };
    const save = async (value, extra) => {
      if (done) return;
      done = true;
      const r = await updateInvoiceField(box.dataset.id, "payment_method", value, extra);
      if (!r?.success) {
        showCustomAlert("Lỗi khi lưu: " + (r?.error || "không rõ"), "error");
        box.innerHTML = keep;
        return;
      }
      showCustomAlert(r.message || "Đã đổi cách thanh toán", "success");
      load();
    };
    // Ghi nợ: hỏi thêm khách đã trả trước bao nhiêu (Enter để lưu, Esc / bấm ra ngoài để thôi)
    const askPaid = () => {
      const input = document.createElement("input");
      input.className = "qp-inline-input";
      input.inputMode = "numeric";
      input.placeholder = "Đã trả trước (0)";
      input.title = "Số tiền khách đã trả trước, bỏ trống = nợ toàn bộ. Enter để lưu";
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") save(names.debt, { paid: input.value.trim() || 0 });
        if (ev.key === "Escape") cancel();
      });
      sel.remove();
      box.appendChild(input);
      input.focus();
      input.addEventListener("blur", cancel);
    };
    let asking = false;
    sel.addEventListener("change", () => {
      if (sel.value === old) return cancel();
      if (sel.value === names.debt) {
        asking = true;
        return askPaid();
      }
      save(sel.value);
    });
    sel.addEventListener("blur", () => !asking && cancel());
    sel.addEventListener("keydown", (ev) => ev.key === "Escape" && cancel());
  });

  // ===== Sửa nhanh: nhấp đúp =====
  view.addEventListener("dblclick", (e) => {
    const cell = e.target.closest(".editable-cell");
    if (!cell || cell.querySelector(".edit-input-inline")) return;
    const old = cell.dataset.val || "";
    const display = cell.querySelector(".cell-content");
    const isDate = cell.dataset.field === "created_at";
    const input = document.createElement("input");
    if (isDate) {
      // Ô chọn ngày giờ, không cho chọn ngày tương lai
      input.type = "datetime-local";
      const n = new Date();
      const p = (x) => String(x).padStart(2, "0");
      input.max = `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}T${p(n.getHours())}:${p(n.getMinutes())}`;
    }
    input.value = old;
    input.className = "edit-input-inline qp-inline-input";
    display.style.display = "none";
    cell.appendChild(input);
    input.focus();
    if (!isDate) input.select();

    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      input.remove();
      display.style.display = "";
      if (!save || v === old || (isDate && !v)) return;
      if (!isDate) display.innerHTML = escapeHtml(v) || "—";
      const r = await updateInvoiceField(cell.dataset.id, cell.dataset.field, v);
      if (!r?.success) {
        showCustomAlert("Lỗi khi lưu: " + (r?.error || "không rõ"), "error");
        load();
        return;
      }
      showCustomAlert("Đã cập nhật", "success");
      load(); // tải lại để tổng tiền / nợ / lãi tính lại đúng
    };
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") finish(true);
      if (ev.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(true));
  });
}
