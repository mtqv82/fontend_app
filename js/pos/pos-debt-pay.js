// THU NỢ KHÁCH: hộp thoại thu tiền + in phiếu thu (dùng ở tab Công nợ, Hóa đơn, Quầy bán)
import { escapeHtml, fmtMoney, parseMoney, moneyToWords, invoiceCode } from "../utils/utils.js";
import { payDebtApi, fetchCustomerDebt } from "../api/debts.js";
import { getSettings } from "../api.js";
import { showCustomAlert } from "../alert.js";
import { printHtml } from "../utils/print.js";

const money = (n) => `${fmtMoney(n)} đ`;
const PRINT_PREF = "qv_debt_print_receipt";

const fmtDT = (d) => {
  const dt = new Date(d);
  if (isNaN(dt)) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${p(dt.getDate())}/${p(dt.getMonth() + 1)}/${dt.getFullYear()} ${p(dt.getHours())}:${p(dt.getMinutes())}`;
};

/** Định dạng ô nhập tiền khi gõ: 1500000 -> 1.500.000 */
export function bindMoneyInput(input, onChange) {
  if (!input) return;
  input.addEventListener("input", () => {
    const n = parseMoney(input.value);
    const pos = input.value.length - input.selectionStart;
    input.value = n ? fmtMoney(n) : "";
    const caret = Math.max(input.value.length - pos, 0);
    input.setSelectionRange(caret, caret);
    onChange?.(n);
  });
  input.addEventListener("focus", () => input.select());
}

/**
 * Mở hộp thoại thu nợ.
 * @param {{customerId:number, invoiceId?:number}} opts
 * @returns {Promise<object|null>} phiếu thu (receipt) hoặc null nếu hủy
 */
export async function openPayDebtModal({ customerId, invoiceId = null }) {
  let info;
  try {
    info = await fetchCustomerDebt(customerId);
  } catch (err) {
    showCustomAlert(err.message, "error");
    return null;
  }
  if (!info.total_debt) {
    showCustomAlert("Khách này hiện không còn nợ.", "warning");
    return null;
  }
  const c = info.customer;
  const inv = invoiceId ? info.invoices.find((i) => i.id == invoiceId) : null;

  return new Promise((resolve) => {
    document.getElementById("qp-pay-modal")?.remove();
    const wrap = document.createElement("div");
    wrap.id = "qp-pay-modal";
    wrap.className = "qp-modal";
    const printPref = localStorage.getItem(PRINT_PREF) !== "0";
    wrap.innerHTML = `
      <div class="qp-modal-box qp-pay-box" role="dialog" aria-modal="true">
        <div class="qp-modal-head">
          <div><i class="fa-solid fa-hand-holding-dollar"></i> Thu nợ khách hàng</div>
          <button class="qp-x" data-close>&times;</button>
        </div>
        <div class="qp-modal-body">
          <div class="qp-pay-cus">
            <div class="qp-pay-avatar">${escapeHtml((c.name || "?").trim().charAt(0).toUpperCase())}</div>
            <div>
              <b>${escapeHtml(c.name)}</b>
              <small>${escapeHtml(c.phone || "Chưa có SĐT")}${c.address ? " · " + escapeHtml(c.address) : ""}</small>
            </div>
            <div class="qp-pay-total">
              <small>Tổng đang nợ</small>
              <b>${money(info.total_debt)}</b>
            </div>
          </div>

          <label class="qp-lbl">Trừ vào</label>
          <div class="qp-seg" id="qp-pay-scope">
            <button type="button" data-scope="all" class="${inv ? "" : "active"}">Nợ cũ nhất trước (${info.invoices.length} HĐ)</button>
            ${
              info.invoices.length > 1 || inv
                ? `<select id="qp-pay-inv" class="${inv ? "active" : ""}">
                    <option value="">Chọn 1 hóa đơn...</option>
                    ${info.invoices
                      .map(
                        (i) =>
                          `<option value="${i.id}" ${inv && inv.id == i.id ? "selected" : ""}>HĐ #${i.id} · ${fmtDT(i.created_at).slice(0, 10)} · nợ ${money(i.debt_amount)}</option>`,
                      )
                      .join("")}
                  </select>`
                : ""
            }
          </div>

          <label class="qp-lbl" for="qp-pay-amount">Số tiền khách trả</label>
          <div class="qp-pay-amount-row">
            <input id="qp-pay-amount" class="qp-money-input" inputmode="numeric" autocomplete="off" placeholder="0" />
            <button type="button" class="qp-btn qp-btn-soft" id="qp-pay-full">Trả hết</button>
          </div>
          <div class="qp-pay-words" id="qp-pay-words">&nbsp;</div>

          <label class="qp-lbl">Hình thức</label>
          <div class="qp-seg" id="qp-pay-method">
            <button type="button" data-v="Tiền mặt" class="active"><i class="fa-solid fa-money-bill-wave"></i> Tiền mặt</button>
            <button type="button" data-v="Chuyển khoản"><i class="fa-solid fa-building-columns"></i> Chuyển khoản</button>
          </div>

          <label class="qp-lbl" for="qp-pay-note">Ghi chú</label>
          <input id="qp-pay-note" class="qp-input" placeholder="VD: Trả đợt 1, người trả thay..." />

          <div class="qp-pay-after">
            <span>Còn nợ sau khi thu</span>
            <b id="qp-pay-after">${money(info.total_debt)}</b>
          </div>
          <label class="qp-check"><input type="checkbox" id="qp-pay-print" ${printPref ? "checked" : ""}/> In phiếu thu sau khi lưu</label>
        </div>
        <div class="qp-modal-foot">
          <button class="qp-btn qp-btn-ghost" data-close>Hủy</button>
          <button class="qp-btn qp-btn-primary" id="qp-pay-submit" disabled><i class="fa-solid fa-check"></i> Xác nhận thu</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add("show"));

    const $ = (s) => wrap.querySelector(s);
    const amountEl = $("#qp-pay-amount");
    const invSel = $("#qp-pay-inv");
    let method = "Tiền mặt";

    const scopeDebt = () => {
      const id = invSel?.value;
      if (!id) return Number(info.total_debt);
      return Number(info.invoices.find((i) => i.id == id)?.debt_amount) || 0;
    };
    const refresh = () => {
      const n = parseMoney(amountEl.value);
      const max = scopeDebt();
      const over = n > max;
      $("#qp-pay-words").textContent = n ? moneyToWords(n) : " ";
      $("#qp-pay-after").textContent = money(Math.max(Number(info.total_debt) - n, 0));
      amountEl.classList.toggle("invalid", over);
      $("#qp-pay-submit").disabled = !n || over;
      $("#qp-pay-submit").title = over ? `Tối đa ${money(max)}` : "";
    };
    bindMoneyInput(amountEl, refresh);

    const setScope = (all) => {
      $('#qp-pay-scope [data-scope="all"]').classList.toggle("active", all);
      invSel?.classList.toggle("active", !all);
      if (all && invSel) invSel.value = "";
      refresh();
    };
    $('#qp-pay-scope [data-scope="all"]').addEventListener("click", () => setScope(true));
    invSel?.addEventListener("change", () => setScope(!invSel.value));

    $("#qp-pay-full").addEventListener("click", () => {
      amountEl.value = fmtMoney(scopeDebt());
      refresh();
      amountEl.focus();
    });
    $("#qp-pay-method").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      method = b.dataset.v;
      $("#qp-pay-method").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    });

    const close = (result) => {
      wrap.classList.remove("show");
      document.removeEventListener("keydown", onKey);
      setTimeout(() => wrap.remove(), 150);
      resolve(result);
    };
    const onKey = (e) => {
      if (e.key === "Escape") close(null);
      if (e.key === "Enter" && !$("#qp-pay-submit").disabled && document.activeElement !== $("#qp-pay-note")) submit();
    };
    document.addEventListener("keydown", onKey);
    wrap.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => close(null)));
    wrap.addEventListener("mousedown", (e) => e.target === wrap && close(null));

    const submit = async () => {
      const btn = $("#qp-pay-submit");
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang lưu...';
      try {
        const doPrint = $("#qp-pay-print").checked;
        localStorage.setItem(PRINT_PREF, doPrint ? "1" : "0");
        const res = await payDebtApi({
          customer_id: c.id,
          invoice_id: invSel?.value || undefined,
          amount: parseMoney(amountEl.value),
          payment_method: method,
          note: $("#qp-pay-note").value.trim(),
        });
        showCustomAlert(res.message, "success");
        ["refreshDebts", "refreshInvoiceHistory", "refreshCustomers"].forEach((ev) => window.dispatchEvent(new Event(ev)));
        close(res.receipt);
        if (doPrint) printDebtReceipt(res.receipt);
      } catch (err) {
        showCustomAlert(err.message, "error");
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-check"></i> Xác nhận thu';
      }
    };
    $("#qp-pay-submit").addEventListener("click", submit);

    if (inv) amountEl.value = "";
    refresh();
    setTimeout(() => amountEl.focus(), 60);
  });
}

/** In PHIẾU THU TIỀN NỢ (A5) */
export async function printDebtReceipt(r) {
  let store = {};
  try {
    store = (await getSettings()) || {};
  } catch {}
  const e = escapeHtml;
  const c = r.customer || {};
  const d = new Date(r.created_at);
  const p = (n) => String(n).padStart(2, "0");
  const rows = (r.allocations || [])
    .map(
      (a, i) => `<tr><td style="text-align:center">${i + 1}</td><td>Hóa đơn ${invoiceCode(a.invoice_id, store.prefix_order)}</td>
        <td style="text-align:center">${a.created_at ? fmtDT(a.created_at).slice(0, 10) : ""}</td>
        <td style="text-align:right">${fmtMoney(a.amount)}</td></tr>`,
    )
    .join("");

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
    <h2>PHIẾU THU TIỀN NỢ</h2>
    <div class="sub">Số: <b>${e(r.receipt_code)}</b> &nbsp;·&nbsp; Ngày ${p(d.getDate())} tháng ${p(d.getMonth() + 1)} năm ${d.getFullYear()} (${p(d.getHours())}:${p(d.getMinutes())})</div>
    <p>Họ tên người nộp tiền: <b>${e(c.name || "")}</b></p>
    <p>Điện thoại: ${e(c.phone || "........................")} &nbsp;&nbsp; Địa chỉ: ${e(c.address || "........................")}</p>
    <p>Lý do nộp: Thanh toán công nợ mua hàng</p>
    <p class="amount">Số tiền: <b>${fmtMoney(r.amount)} đ</b> &nbsp;(${e(r.payment_method || "Tiền mặt")})</p>
    <p><i>Bằng chữ: ${moneyToWords(r.amount)}</i></p>
    ${r.note ? `<p>Ghi chú: ${e(r.note)}</p>` : ""}
    ${
      rows
        ? `<table><thead><tr><th style="width:8%">TT</th><th>Trừ vào</th><th style="width:24%">Ngày mua</th><th style="width:26%">Số tiền</th></tr></thead><tbody>${rows}</tbody></table>`
        : ""
    }
    <table class="sum">
      <tr><td>Nợ trước khi thu</td><td>${fmtMoney(r.debt_before)} đ</td></tr>
      <tr><td>Số tiền đã thu</td><td>- ${fmtMoney(r.amount)} đ</td></tr>
      <tr class="left"><td>CÒN NỢ LẠI</td><td>${fmtMoney(r.debt_after)} đ</td></tr>
    </table>
    ${Number(r.debt_after) <= 0 ? `<div class="paid">ĐÃ THANH TOÁN HẾT NỢ</div>` : ""}
    <div class="sign">
      <div>Người nộp tiền<small>(Ký, ghi rõ họ tên)</small></div>
      <div>Người thu tiền<small>(Ký, ghi rõ họ tên)</small></div>
    </div>
    ${store.footer_note ? `<div class="thanks">${e(store.footer_note)}</div>` : ""}`;
  printHtml(`Phiếu thu ${r.receipt_code}`, html, {
    css: `
      .hd { display:flex; gap:12px; align-items:center; border-bottom:2px solid #111; padding-bottom:8px; }
      .hd img { width:56px; height:56px; object-fit:contain; }
      .shop { font-size:16px; text-transform:uppercase; }
      h2 { text-align:center; margin:14px 0 2px; font-size:20px; letter-spacing:1px; }
      .sub { text-align:center; font-size:12px; margin-bottom:12px; }
      p { margin:5px 0; }
      .amount { font-size:15px; }
      table { margin:10px 0; font-size:12px; }
      .sum td { border:none; border-bottom:1px dotted #999; padding:4px 2px; }
      .sum td:last-child { text-align:right; }
      .sum .left td { font-weight:bold; font-size:15px; border-bottom:2px solid #111; }
      .paid { text-align:center; margin:8px auto; border:2px solid #111; padding:4px 10px; width:max-content; font-weight:bold; transform:rotate(-3deg); }
      .sign { display:flex; justify-content:space-around; text-align:center; font-weight:bold; margin-top:18px; height:90px; }
      .sign small { display:block; font-weight:normal; font-style:italic; font-size:11px; }
      .slogan { font-style:italic; font-weight:bold; }
      .thanks { text-align:center; font-style:italic; font-weight:bold; margin-top:4px; }`,
  });
}
