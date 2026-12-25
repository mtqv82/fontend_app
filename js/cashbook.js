// Trang "Sổ quỹ thu chi":
//  - Số dư tiền mặt / ngân hàng, sổ thu chi theo khoảng ngày (tồn đầu, thu, chi, tồn cuối, tồn sau từng dòng).
//  - Phiếu thu / phiếu chi tự nhập (tiền điện, mặt bằng, lương...), chuyển quỹ, kiểm quỹ (đếm tiền thật).
//  - Lãi lỗ: lãi gộp bán hàng (hàng trả tính vào ngày trả) - chi phí = lãi ròng.
// Bán hàng, thu nợ, hoàn tiền trả hàng, nhập hàng: máy chủ tự ghi (backend/controllers/cashbook.ctrl.js).
import * as api from "./api/cashbook.js";
import { watchEditing } from "./editing.js";
import { onSocketEvents } from "./api/socket.js";
import { showCustomAlert, showConfirm } from "./alert.js";
import { escapeHtml as e, fmtMoney } from "./utils/utils.js";

const $ = (id) => document.getElementById(id);
const TAB_KEY = "qv_cb_tab";
const MAX_MONEY = 1e12;

const FUND_NAME = { CASH: "Tiền mặt", BANK: "Ngân hàng" };
const FUND_ICON = { CASH: "fa-money-bill-wave", BANK: "fa-building-columns" };
const KIND_ICON = {
  SALE: "fa-cart-shopping",
  DEBT: "fa-hand-holding-dollar",
  REFUND: "fa-rotate-left",
  PURCHASE: "fa-truck-ramp-box",
  BUYBACK: "fa-recycle",
  PURCHASE_CANCEL: "fa-ban",
  SUPPLIER_DEBT: "fa-money-bill-transfer",
  MANUAL: "fa-pen-to-square",
  TRANSFER: "fa-right-left",
  ADJUST: "fa-scale-balanced",
};
// Phiếu phần mềm tự ghi: ghi theo chứng từ nào
const KIND_FROM = {
  SALE: "hóa đơn bán hàng",
  DEBT: "phiếu thu nợ khách",
  REFUND: "lần khách trả hàng",
  PURCHASE: "phiếu nhập hàng",
  BUYBACK: "phiếu thu mua đồ cũ",
  PURCHASE_CANCEL: "lần hủy phiếu nhập",
  SUPPLIER_DEBT: "lần trả nợ nhà cung cấp",
};
// Như máy chủ: chủ bỏ vốn / rút tiền, vay mượn không phải lãi lỗ
const NOT_PNL = /(góp|rút|bỏ thêm)\s*(tiền|vốn)|\bvay\b|trả nợ vay/i;
const SUGGEST = {
  OUT: ["Mặt bằng", "Tiền điện", "Tiền nước", "Lương nhân viên", "Internet / điện thoại", "Vận chuyển", "Quảng cáo", "Mua đồ dùng cửa hàng", "Sửa chữa cửa hàng", "Thuế / phí", "Chi khác", "Chủ rút tiền"],
  IN: ["Thu khác", "Chủ góp vốn"],
};

const S = {
  ready: false,
  tab: "book",
  // Mỗi tab nhớ khoảng ngày riêng: sổ xem theo ngày, lãi lỗ theo tháng
  range: { book: { preset: "today", from: "", to: "" }, pnl: { preset: "month", from: "", to: "" } },
  fund: "ALL",
  dir: "ALL",
  q: "",
  data: null,
  report: null,
  balances: null,
  modal: null, // { el, dirty() }
  entry: null, // phiếu đang mở
  emDir: "OUT",
  emFund: "CASH",
  pnlTouched: false,
  tmFrom: "CASH",
  cmFund: "CASH",
  busy: false,
};

// ---------------- Định dạng ----------------
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const fmtDay = (s) => (/^\d{4}-\d{2}-\d{2}/.test(s || "") ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : "");
/** "2026-12-07 14:05" -> "14:05 07/12" (năm khác thì thêm năm) */
function fmtWhen(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})/.exec(s || "");
  if (!m) return "";
  return `${m[4]} ${m[3]}/${m[2]}${m[1] !== String(new Date().getFullYear()) ? `/${m[1]}` : ""}`;
}
/** Số âm dùng dấu trừ "−" (dễ nhìn hơn gạch nối "-") */
const fmtNum = (n) => (n < 0 ? `−${fmtMoney(-n)}` : fmtMoney(n));
const money = (n) => `${fmtNum(n)} ₫`;
/** Dòng "trừ đi" của bảng lãi lỗ: số âm (vd ngày hàng trả nhiều hơn hàng bán, giá vốn âm) thành cộng vào */
const less = (n) => (n < 0 ? `+${money(-n)}` : `−${money(n)}`);
const fold = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
/** Ô tiền: chỉ số, giữ được số 0 (kiểm quỹ két trống). Trống -> null */
const readAmount = (v) => {
  const d = String(v ?? "").replace(/\D/g, "");
  return d ? Number(d) : null;
};
function bindMoney(input, onChange) {
  input.addEventListener("input", () => {
    const digits = input.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
    const pos = input.value.length - (input.selectionStart ?? input.value.length);
    input.value = digits ? fmtMoney(Number(digits)) : "";
    const caret = Math.max(input.value.length - pos, 0);
    input.setSelectionRange(caret, caret);
    onChange?.();
  });
  input.addEventListener("focus", () => input.select());
}

function presetRange(p) {
  const d = new Date();
  const y = d.getFullYear();
  const m = d.getMonth();
  if (p === "today") return [ymd(d), ymd(d)];
  if (p === "yesterday") {
    const x = new Date(y, m, d.getDate() - 1);
    return [ymd(x), ymd(x)];
  }
  if (p === "7d") return [ymd(new Date(y, m, d.getDate() - 6)), ymd(d)];
  if (p === "lastmonth") return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))];
  if (p === "year") return [ymd(new Date(y, 0, 1)), ymd(d)];
  return [ymd(new Date(y, m, 1)), ymd(d)]; // tháng này
}
/** Qua ngày mới thì "Hôm nay", "Tháng này"... tự dời theo */
function applyPreset(r) {
  if (r.preset) [r.from, r.to] = presetRange(r.preset);
  return r;
}
const rangeOk = (r) => r.from && r.to && r.from <= r.to;

const pageActive = () => $("page-cashbook")?.classList.contains("active");
const emptyBox = (icon, title, sub = "", cls = "") =>
  `<div class="cb-empty ${cls}"><i class="fa-solid ${icon}"></i><b>${title}</b>${sub ? `<span>${sub}</span>` : ""}</div>`;

// ================= KHUNG TRANG =================
export async function loadCashbookHTML() {
  try {
    const res = await fetch("./components/cashbook.html");
    if (!res.ok) throw new Error(res.statusText);
    const box = $("page-cashbook");
    if (!box) return;
    box.innerHTML = await res.text();
    try {
      const t = sessionStorage.getItem(TAB_KEY);
      if (["book", "pnl"].includes(t)) S.tab = t;
    } catch {}
    bind();
    showTab(S.tab, { load: false });
    S.ready = true;
  } catch (err) {
    console.error("Lỗi tải trang Sổ quỹ thu chi:", err);
  }
}

/** Mở trang (bấm menu): số dư + sổ luôn nạp lại; lãi lỗ nếu đang xem */
export function refreshCashbookPage() {
  if (!S.ready) return;
  showTab(S.tab, { load: false });
  loadBook();
  if (S.tab === "pnl") loadReport();
}

function showTab(tab, { load = true } = {}) {
  S.tab = tab;
  try {
    sessionStorage.setItem(TAB_KEY, tab);
  } catch {}
  document.querySelectorAll(".cb-tabs [data-cb-tab]").forEach((b) => {
    const on = b.dataset.cbTab === tab;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  $("cb-view-book").hidden = tab !== "book";
  $("cb-view-pnl").hidden = tab !== "pnl";
  renderRange();
  if (!load) return;
  if (tab === "book") loadBook();
  else loadReport();
}

function renderRange() {
  const r = applyPreset(S.range[S.tab]);
  $("cb-from").value = r.from;
  $("cb-to").value = r.to;
  document.querySelectorAll("#cb-presets [data-cb-preset]").forEach((b) => {
    const on = b.dataset.cbPreset === r.preset;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
}

const reloadTab = () => (S.tab === "book" ? loadBook() : loadReport());

// ================= SỐ DƯ QUỸ =================
function renderFunds() {
  const b = S.balances;
  if (!b) return;
  const last = S.data?.last_count || {};
  const set = (id, v) => {
    const el = $(id);
    el.textContent = money(v);
    el.classList.toggle("is-neg", v < 0);
  };
  set("cb-bal-cash", b.CASH);
  set("cb-bal-bank", b.BANK);
  set("cb-bal-total", b.total);
  for (const f of ["CASH", "BANK"]) {
    const el = $(`cb-last-${f.toLowerCase()}`);
    let text;
    let warn = false;
    if (b[f] < 0) {
      text = "Sổ đang âm: bấm Kiểm quỹ nhập số tiền thật đang có";
      warn = true;
    } else if (last[f]) text = `Kiểm lần cuối: ${fmtWhen(last[f])}`;
    else {
      text = "Chưa kiểm quỹ: bấm Kiểm quỹ nhập số tiền đang có";
      warn = true;
    }
    el.textContent = text;
    el.title = text;
    el.classList.toggle("is-warn", warn);
  }
}

// ================= SỔ THU CHI =================
let bookSeq = 0;
async function loadBook() {
  const r = applyPreset(S.range.book);
  if (S.tab === "book") renderRange();
  const tiles = $("cb-period");
  if (!rangeOk(r)) {
    tiles.innerHTML = `<div class="cb-span cb-card">${emptyBox("fa-calendar-xmark", "Chọn khoảng ngày hợp lệ (từ ngày ≤ đến ngày)", "", "is-error")}</div>`;
    $("cb-rows").innerHTML = "";
    $("cb-rows-foot").textContent = "";
    return;
  }
  const seq = ++bookSeq;
  tiles.classList.add("is-loading");
  if (!S.data) $("cb-rows").innerHTML = `<tr><td colspan="8" class="cb-loading"><i class="fa-solid fa-spinner fa-spin"></i> Đang tải...</td></tr>`;
  try {
    const d = await api.fetchCashbook({ from: r.from, to: r.to, fund: S.fund, dir: S.dir, q: S.q });
    if (seq !== bookSeq) return;
    S.data = d;
    S.balances = d.balances;
    renderFunds();
    renderBook();
  } catch (err) {
    if (seq !== bookSeq) return;
    tiles.innerHTML = "";
    $("cb-rows").innerHTML = `<tr><td colspan="8"><div class="cb-empty is-error"><i class="fa-solid fa-plug-circle-xmark"></i><b>${e(err.message)}</b>
      <button type="button" class="qp-btn qp-btn-ghost qp-btn-sm" data-cb-retry="book">Thử lại</button></div></td></tr>`;
    $("cb-rows-foot").textContent = "";
  } finally {
    if (seq === bookSeq) tiles.classList.remove("is-loading");
  }
}

function renderBook() {
  const d = S.data;
  const p = d.period;
  const fundText = d.fund === "ALL" ? "tiền mặt + ngân hàng" : FUND_NAME[d.fund].toLowerCase();
  const tile = (cls, label, value, sub) => `<div class="cb-tile ${cls}"><small>${label}</small><b>${value}</b><em>${sub}</em></div>`;
  const toNow = d.to >= today();
  $("cb-period").innerHTML =
    tile("", "Tồn đầu kỳ", money(p.opening), `đầu ngày ${fmtDay(d.from)} · ${fundText}`) +
    tile("in", "Tổng thu", money(p.in), d.fund === "ALL" ? "không tính chuyển quỹ" : FUND_NAME[d.fund]) +
    tile("out", "Tổng chi", money(p.out), d.fund === "ALL" ? "không tính chuyển quỹ" : FUND_NAME[d.fund]) +
    tile("close", "Tồn cuối kỳ", money(p.closing), toNow ? "hiện tại" : `cuối ngày ${fmtDay(d.to)}`);

  const rows = d.entries;
  const filtering = d.filtered.count !== p.count;
  if (!rows.length) {
    $("cb-rows").innerHTML = `<tr><td colspan="8">${
      p.count
        ? emptyBox("fa-filter-circle-xmark", "Không có dòng nào khớp bộ lọc", "Bỏ bớt ô tìm / chọn lại Thu & chi.")
        : emptyBox(
            "fa-book-open",
            "Chưa có thu chi nào trong khoảng này",
            "Bán hàng, thu nợ, hoàn tiền trả hàng, trả tiền nhập hàng phần mềm tự ghi vào đây. Bấm <b>Phiếu chi</b> để ghi tiền điện, mặt bằng, lương...",
          )
    }</td></tr>`;
  } else {
    $("cb-rows").innerHTML = rows.map(rowHtml).join("");
  }
  const foot = [];
  if (rows.length) {
    foot.push(`${fmtMoney(d.filtered.count)} dòng${filtering ? ` (trên ${fmtMoney(p.count)})` : ""}`);
    if (filtering) foot.push(`thu <b class="cb-in-c">${money(d.filtered.in)}</b> · chi <b class="cb-out-c">${money(d.filtered.out)}</b>`);
  }
  if (d.truncated) foot.push(`Đang hiện ${fmtMoney(rows.length)} dòng mới nhất, chọn khoảng ngày ngắn hơn để xem hết`);
  $("cb-rows-foot").innerHTML = foot.join(" · ");
}

function rowHtml(x) {
  const move = x.kind === "TRANSFER" || x.kind === "ADJUST";
  let tags = "";
  if (x.auto) tags = `<span class="cb-tag auto" title="Phần mềm tự ghi theo ${e(KIND_FROM[x.kind] || "chứng từ")}">tự ghi</span>`;
  else if (x.kind === "MANUAL" && !x.pnl) tags = `<span class="cb-tag nopnl" title="Không tính vào lãi lỗ">ngoài lãi lỗ</span>`;
  const ref = x.ref_code && x.kind !== "TRANSFER" ? `<span class="cb-ref">${e(x.ref_code)}</span>` : "";
  const head = x.partner ? `<b>${e(x.partner)}</b>` : x.note ? e(x.note) : "";
  const desc =
    head || ref
      ? `${head}${ref}${x.partner && x.note ? `<small title="${e(x.note)}">${e(x.note)}</small>` : ""}`
      : `<span class="cb-dim">—</span>`;
  const amt = (dir) => (x.direction === dir ? `<span class="cb-amt ${dir === "IN" ? "in" : "out"}">${fmtMoney(x.amount)}</span>` : "");
  const amounts = x.amount === 0 ? `<td class="num cb-dim" colspan="2">khớp sổ</td>` : `<td class="num">${amt("IN")}</td><td class="num">${amt("OUT")}</td>`;
  return `<tr class="cb-row${move ? " is-move" : ""}" data-cb-id="${x.id}" tabindex="0">
    <td class="cb-c-time">${e(x.time.slice(11))}<small>${fmtDay(x.date).slice(0, 5)}</small></td>
    <td><span class="cb-code">${e(x.code)}</span></td>
    <td class="cb-c-cat"><i class="fa-solid ${KIND_ICON[x.kind] || "fa-circle"}"></i>${e(x.category)}${tags}</td>
    <td class="cb-c-desc">${desc}</td>
    <td><span class="cb-fundtag ${x.fund.toLowerCase()}"><i class="fa-solid ${FUND_ICON[x.fund]}"></i> ${FUND_NAME[x.fund]}</span></td>
    ${amounts}
    <td class="num cb-bal${x.balance < 0 ? " is-neg" : ""}">${fmtNum(x.balance)}</td>
  </tr>`;
}

// ---------- Xuất Excel (đúng bộ lọc đang xem, dòng cũ trước) ----------
function exportExcel() {
  const d = S.data;
  if (!d) return;
  if (typeof XLSX === "undefined") return showCustomAlert("Chưa tải được thư viện Excel.", "error");
  if (!d.entries.length) return showCustomAlert("Không có dòng nào để xuất.", "warning");
  const fundText = d.fund === "ALL" ? "Tiền mặt + Ngân hàng" : FUND_NAME[d.fund];
  const filters = [];
  if (d.fund !== "ALL") filters.push(`quỹ ${FUND_NAME[d.fund].toLowerCase()}`);
  if (S.dir !== "ALL") filters.push(S.dir === "IN" ? "chỉ thu" : "chỉ chi");
  if (S.q) filters.push(`tìm "${S.q}"`);
  const rows = [
    [`SỔ QUỸ THU CHI: ${fundText.toUpperCase()}`],
    [`Từ ${fmtDay(d.from)} đến ${fmtDay(d.to)}${filters.length ? ` (lọc: ${filters.join(", ")})` : ""}`],
    [],
    ["Tồn đầu kỳ", d.period.opening],
    ["Tổng thu", d.period.in],
    ["Tổng chi", d.period.out],
    ["Tồn cuối kỳ", d.period.closing],
    [],
  ];
  const head = rows.length;
  rows.push(["Ngày", "Giờ", "Mã phiếu", "Loại", "Người nộp / nhận", "Ghi chú", "Chứng từ", "Quỹ", "Thu", "Chi", "Tồn quỹ"]);
  for (const x of [...d.entries].reverse()) {
    rows.push([
      fmtDay(x.date),
      x.time.slice(11),
      x.code,
      x.category,
      x.partner,
      x.note,
      x.kind === "TRANSFER" ? "" : x.ref_code,
      FUND_NAME[x.fund],
      x.direction === "IN" ? x.amount : "",
      x.direction === "OUT" ? x.amount : "",
      x.balance,
    ]);
  }
  if (d.truncated) rows.push([], [`Chỉ có ${d.entries.length} dòng mới nhất: chọn khoảng ngày ngắn hơn để xuất đủ.`]);
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [12, 7, 15, 22, 24, 40, 16, 11, 14, 14, 15].map((wch) => ({ wch }));
  const fmtCell = (r, c) => {
    const cell = ws[XLSX.utils.encode_cell({ r, c })];
    if (cell && cell.t === "n") cell.z = "#,##0";
  };
  for (let r = 3; r <= 6; r++) fmtCell(r, 1);
  for (let r = head + 1; r < rows.length; r++) for (let c = 8; c <= 10; c++) fmtCell(r, c);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "SoQuy");
  const slug = d.fund === "ALL" ? "" : d.fund === "CASH" ? "_tien_mat" : "_ngan_hang";
  XLSX.writeFile(wb, `So_quy${slug}_${d.from}_${d.to}.xlsx`);
}

// ================= LÃI LỖ =================
let reportSeq = 0;
async function loadReport() {
  const r = applyPreset(S.range.pnl);
  if (S.tab === "pnl") renderRange();
  const box = $("cb-pnl");
  if (!rangeOk(r)) {
    box.innerHTML = emptyBox("fa-calendar-xmark", "Chọn khoảng ngày hợp lệ (từ ngày ≤ đến ngày)", "", "is-error");
    return;
  }
  const seq = ++reportSeq;
  box.classList.add("is-loading");
  if (!S.report) box.innerHTML = `<div class="cb-loading"><i class="fa-solid fa-spinner fa-spin"></i> Đang tải...</div>`;
  try {
    const rep = await api.fetchCashReport(r.from, r.to);
    if (seq !== reportSeq) return;
    S.report = rep;
    renderReport(rep);
  } catch (err) {
    if (seq !== reportSeq) return;
    box.innerHTML = `<div class="cb-empty is-error"><i class="fa-solid fa-plug-circle-xmark"></i><b>${e(err.message)}</b>
      <button type="button" class="qp-btn qp-btn-ghost qp-btn-sm" data-cb-retry="report">Thử lại</button></div>`;
    ["cb-exp", "cb-flow-in", "cb-flow-out"].forEach((id) => ($(id).innerHTML = ""));
  } finally {
    if (seq === reportSeq) box.classList.remove("is-loading");
  }
}

function renderReport(r) {
  $("cb-pnl-range").textContent = r.from === r.to ? fmtDay(r.from) : `${fmtDay(r.from)} → ${fmtDay(r.to)}`;
  const line = (cls, label, value, sub = "") =>
    `<div class="cb-pl ${cls}"><span>${label}${sub ? `<small>${sub}</small>` : ""}</span><b>${value}</b></div>`;
  let h = line("", "Doanh thu bán hàng", money(r.sales.gross), `${fmtMoney(r.sales.invoices)} hóa đơn`);
  if (r.returns.count || r.returns.amount) {
    h += line("sub", "− Hàng khách trả lại", less(r.returns.amount), `${fmtMoney(r.returns.count)} lần, tính vào ngày trả`);
  }
  h += line("total", "Doanh thu thuần", money(r.net_revenue));
  if (r.sales.vat) h += line("sub", "− Thuế VAT trên hóa đơn", less(r.sales.vat));
  // Ngày trả nhiều hơn bán: giá vốn âm (hàng trả về lại kho) -> hiện "+"
  h += line("sub", "− Giá vốn hàng bán", less(r.cogs), r.cogs < 0 ? "hàng trả về kho nhiều hơn hàng bán ra" : "giá nhập hàng + chi phí dịch vụ");
  h += line("total", "Lãi gộp", money(r.gross_profit));
  h += line("sub", "− Chi phí cửa hàng", less(r.expense_total), r.expenses.length ? `${r.expenses.length} loại` : "chưa ghi phiếu chi nào");
  if (r.other_income_total) h += line("add", "+ Thu nhập khác", `+${money(r.other_income_total)}`);
  // Lỗ: ghi chữ "Lỗ ròng" + số dương (tránh "Lỗ ròng −..." đọc thành lãi)
  h += `<div class="cb-pl total net${r.net_profit < 0 ? " is-neg" : ""}"><span>${r.net_profit < 0 ? "Lỗ ròng" : "Lãi ròng"}</span><b>${money(Math.abs(r.net_profit))}</b></div>`;
  if (r.no_cost_items) {
    h += `<div class="cb-pnl-warn"><i class="fa-solid fa-triangle-exclamation"></i>${fmtMoney(r.no_cost_items)} dòng hàng đã bán chưa có giá vốn nên lãi đang cao hơn thực tế. Nhập giá vốn ở Kho.</div>`;
  }
  if (!r.expenses.length) h += `<p class="cb-pnl-note">Bấm <b>Phiếu chi</b> ghi tiền điện, mặt bằng, lương... để ra lãi ròng thật.</p>`;
  $("cb-pnl").innerHTML = h;

  const ex = r.expenses;
  $("cb-exp-n").textContent = ex.length ? money(r.expense_total) : "";
  const max = Math.max(...ex.map((x) => x.amount), 0);
  $("cb-exp").innerHTML = ex.length
    ? ex
        .map((x) => {
          const share = r.expense_total > 0 ? Math.round((x.amount * 100) / r.expense_total) : 0;
          return `<tr>
            <td><b>${e(x.category)}</b></td>
            <td class="num">${fmtMoney(x.count)}</td>
            <td class="num"><b>${fmtMoney(x.amount)}</b></td>
            <td class="cb-c-bar" title="${share}% tổng chi phí"><span class="cb-bar-track"><span style="width:${max ? Math.max((x.amount * 100) / max, 2) : 0}%"></span></span></td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="4">${emptyBox("fa-receipt", "Chưa có chi phí trong khoảng này", "Phiếu chi có tích \"Tính vào lãi lỗ\" sẽ hiện ở đây.")}</td></tr>`;

  const flow = (list, id, nId) => {
    const total = list.reduce((s, x) => s + x.amount, 0);
    $(nId).textContent = list.length ? money(total) : "";
    $(id).innerHTML = list.length
      ? list.map((x) => `<tr><td>${e(x.category)}</td><td class="num">${fmtMoney(x.count)}</td><td class="num"><b>${fmtMoney(x.amount)}</b></td></tr>`).join("")
      : `<tr><td colspan="3">${emptyBox("fa-inbox", "Không có")}</td></tr>`;
  };
  flow(r.cash_in, "cb-flow-in", "cb-in-n");
  flow(r.cash_out, "cb-flow-out", "cb-out-n");
}

// ================= HỘP THOẠI CHUNG =================
function showModal(el, dirty) {
  S.modal?.stopEdit?.();
  S.modal = { el, dirty };
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add("show"));
}

async function closeModal(force = false) {
  const m = S.modal;
  if (!m) return;
  if (!force && m.dirty?.()) {
    const ok = await showConfirm({
      title: "Bỏ thay đổi chưa lưu?",
      message: "Những gì vừa nhập sẽ mất.",
      confirmText: "Bỏ thay đổi",
      cancelText: "Ở lại",
      type: "warning",
    });
    if (!ok || S.modal !== m) return;
  }
  S.modal = null;
  m.stopEdit?.();
  m.el.classList.remove("show");
  setTimeout(() => {
    if (S.modal?.el !== m.el) m.el.hidden = true;
  }, 160);
}

const snapshot = (form) =>
  JSON.stringify([...form.elements].filter((x) => x.name).map((x) => (x.type === "checkbox" ? x.checked : x.value)));

function setBusy(form, busy) {
  S.busy = busy;
  form.querySelectorAll(".cb-modal-foot button").forEach((b) => (b.disabled = busy));
}

function setSeg(box, attr, value) {
  box.querySelectorAll(`[${attr}]`).forEach((b) => {
    const on = b.getAttribute(attr) === value;
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", on ? "true" : "false");
  });
}

// ================= PHIẾU THU / CHI =================
const entryForm = () => $("cb-entry-modal").querySelector("form");

function categoryList(dir) {
  const seen = new Set();
  const out = [];
  const used = (S.data?.categories || []).filter((c) => c.direction === dir).map((c) => c.category);
  for (const c of [...used, ...SUGGEST[dir]]) {
    const k = fold(c);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}

function renderQuick() {
  const f = entryForm();
  const cur = fold(f.elements.category.value);
  const list = categoryList(S.emDir);
  $("cb-em-quick").innerHTML = list
    .slice(0, 16)
    .map((c) => `<button type="button" data-cb-cat="${e(c)}" class="${fold(c) === cur ? "on" : ""}">${e(c)}</button>`)
    .join("");
  $("cb-cat-list").innerHTML = list.map((c) => `<option value="${e(c)}"></option>`).join("");
}

/** Loại đổi -> tự bật / tắt "Tính vào lãi lỗ" (trừ khi người dùng đã tự bấm) */
function autoPnl() {
  if (S.pnlTouched) return;
  const f = entryForm();
  f.elements.pnl.checked = !NOT_PNL.test(f.elements.category.value);
}

function openEntry({ dir = "OUT", entry = null } = {}) {
  const box = $("cb-entry-modal");
  const f = entryForm();
  const el = f.elements;
  S.entry = entry;
  const d = entry ? entry.direction : dir;
  S.emDir = d;
  const manual = !entry || entry.kind === "MANUAL";
  const auto = !!entry?.auto;
  const fixed = !!entry && !manual && !auto; // chuyển quỹ / kiểm quỹ
  const isIn = d === "IN";

  f.reset();
  f.classList.toggle("is-in", isIn);
  f.classList.toggle("is-out", !isIn);
  f.querySelectorAll(".invalid").forEach((x) => x.classList.remove("invalid"));
  $("cb-em-err").textContent = "";
  $("cb-em-title").querySelector("span").textContent =
    entry?.kind === "TRANSFER" ? "Chuyển quỹ" : entry?.kind === "ADJUST" ? "Kiểm quỹ" : isIn ? "Phiếu thu" : "Phiếu chi";
  $("cb-em-code").textContent = entry?.code || "";

  const note = $("cb-em-auto");
  note.hidden = manual;
  if (auto) {
    note.innerHTML = `<i class="fa-solid fa-link"></i>Phần mềm tự ghi theo ${e(KIND_FROM[entry.kind])}${entry.ref_code ? ` <b>${e(entry.ref_code)}</b>` : ""}. Số tiền theo chứng từ gốc (muốn đổi thì sửa hóa đơn / phiếu đó); ở đây chỉ đổi được <b>quỹ</b> (vd khách trả bằng chuyển khoản) và ghi chú.`;
  } else if (entry?.kind === "TRANSFER") {
    note.innerHTML = `<i class="fa-solid fa-right-left"></i>Một lần chuyển quỹ gồm 2 dòng (chi ở quỹ này, thu ở quỹ kia). Không sửa được: sai thì xóa (xóa cả 2 dòng) rồi chuyển lại.`;
  } else if (entry?.kind === "ADJUST") {
    note.innerHTML = `<i class="fa-solid fa-scale-balanced"></i>Phần chênh lệch lúc kiểm quỹ (đếm tiền thật so với sổ). Không sửa được: kiểm nhầm thì xóa rồi kiểm lại.`;
  }

  el.amount.value = entry ? fmtMoney(entry.amount) : "";
  el.amount.disabled = !manual;
  el.amount.closest("label").querySelector("em").hidden = !manual; // dấu * bắt buộc: chỉ khi nhập được
  S.emFund = entry?.fund || (S.fund !== "ALL" ? S.fund : "CASH");
  setSeg($("cb-em-fund"), "data-fund", S.emFund);
  $("cb-em-fund").querySelectorAll("button").forEach((b) => (b.disabled = fixed));
  el.date.max = today();
  el.date.value = entry?.date || today();
  el.date.disabled = !manual;

  $("cb-em-cat-label").innerHTML = `${isIn ? "Loại thu" : "Loại chi"}${manual ? " <em>*</em>" : ""}`;
  el.category.placeholder = isIn ? "vd: Thu khác" : "vd: Tiền điện";
  el.category.value = entry?.category || "";
  el.category.disabled = !manual;
  $("cb-em-quick").hidden = !manual;
  $("cb-em-pnl-row").hidden = !manual;
  $("cb-em-pnl-text").textContent = isIn ? "Tính vào lãi lỗ (thu nhập khác của cửa hàng)" : "Tính vào lãi lỗ (chi phí của cửa hàng)";
  el.pnl.checked = entry ? entry.pnl : true;
  S.pnlTouched = !!entry;

  $("cb-em-partner-label").textContent = isIn ? "Người nộp" : "Người nhận";
  el.partner.placeholder = isIn ? "vd: tên người nộp tiền" : "vd: Điện lực, chủ nhà, tên nhân viên";
  el.partner.value = entry?.partner || "";
  el.partner.disabled = !manual;
  el.note.placeholder = isIn ? "" : "vd: tiền điện tháng 11";
  el.note.value = entry?.note || "";
  el.note.disabled = fixed;

  $("cb-em-delete").hidden = !entry || auto;
  $("cb-em-delete").innerHTML = `<i class="fa-solid fa-trash-can"></i> ${entry?.kind === "TRANSFER" ? "Xóa lần chuyển" : "Xóa phiếu"}`;
  $("cb-em-save").hidden = fixed;
  renderQuick();
  setBusy(f, false);

  const start = snapshot(f) + S.emFund;
  showModal(box, () => snapshot(f) + S.emFund !== start);
  if (entry) S.modal.stopEdit = watchEditing("cashbook", entry.id, entry.code); // máy khác mở cùng phiếu -> nhắc
  setTimeout(() => (manual ? el.amount : fixed ? $("cb-em-delete") : el.note).focus(), 60);
}

async function saveEntry(ev) {
  ev.preventDefault();
  if (S.busy) return;
  const f = entryForm();
  const el = f.elements;
  const err = $("cb-em-err");
  err.textContent = "";
  const x = S.entry;
  let body;
  if (!x || x.kind === "MANUAL") {
    const amount = readAmount(el.amount.value);
    const category = el.category.value.trim();
    if (!amount) {
      el.amount.classList.add("invalid");
      err.textContent = "Nhập số tiền";
      return el.amount.focus();
    }
    if (amount > MAX_MONEY) {
      el.amount.classList.add("invalid");
      err.textContent = "Số tiền quá lớn";
      return el.amount.focus();
    }
    if (!category) {
      el.category.classList.add("invalid");
      err.textContent = S.emDir === "IN" ? "Chọn hoặc nhập loại thu" : "Chọn hoặc nhập loại chi";
      return el.category.focus();
    }
    const date = el.date.value;
    if (!date || date > today()) {
      el.date.classList.add("invalid");
      err.textContent = !date ? "Chọn ngày" : "Không ghi phiếu cho ngày chưa tới";
      return el.date.focus();
    }
    body = { amount, fund: S.emFund, category, pnl: el.pnl.checked, partner: el.partner.value.trim(), note: el.note.value.trim() };
    if (!x) Object.assign(body, { direction: S.emDir, date });
    else if (date !== x.date) body.date = date; // giữ giờ cũ nếu không đổi ngày
  } else if (x.auto) {
    body = { fund: S.emFund, note: el.note.value.trim() };
  } else return;

  setBusy(f, true);
  try {
    const r = x ? await api.updateCashEntry(x.id, body) : await api.createCashEntry(body);
    closeModal(true);
    const kind = (r.entry?.direction || S.emDir) === "IN" ? "phiếu thu" : "phiếu chi";
    showCustomAlert(x ? `Đã lưu ${r.entry?.code || kind}` : `Đã ghi ${kind} ${r.entry?.code || ""}: ${money(body.amount)}`, "success");
    loadBook();
    if (S.tab === "pnl") loadReport();
  } catch (e2) {
    err.textContent = e2.message;
  } finally {
    setBusy(f, false);
  }
}

async function deleteEntry() {
  const x = S.entry;
  if (!x || x.auto || S.busy) return;
  const ok = await showConfirm({
    title: x.kind === "TRANSFER" ? "Xóa lần chuyển quỹ?" : `Xóa ${x.code}?`,
    message:
      x.kind === "TRANSFER"
        ? `Xóa cả 2 dòng của lần chuyển ${money(x.amount)} (${x.note}).`
        : `${x.direction === "IN" ? "Phiếu thu" : "Phiếu chi"} ${money(x.amount)}${x.category ? ` (${x.category})` : ""} sẽ bị xóa khỏi sổ quỹ.`,
    confirmText: "Xóa",
    cancelText: "Không",
    type: "danger",
  });
  if (!ok || S.entry !== x) return;
  const f = entryForm();
  setBusy(f, true);
  try {
    await api.deleteCashEntry(x.id);
    closeModal(true);
    showCustomAlert(`Đã xóa ${x.kind === "TRANSFER" ? "lần chuyển quỹ" : x.code}`, "success");
    loadBook();
    if (S.tab === "pnl") loadReport();
  } catch (err) {
    $("cb-em-err").textContent = err.message;
  } finally {
    setBusy(f, false);
  }
}

async function openRow(id) {
  const x = S.data?.entries.find((r) => r.id === id);
  if (x) openEntry({ entry: x });
}

// ================= CHUYỂN QUỸ =================
const transferForm = () => $("cb-transfer-modal").querySelector("form");

function renderTransferHint() {
  const f = transferForm();
  const b = S.balances;
  const hint = $("cb-tm-hint");
  if (!b) return (hint.textContent = "");
  const amount = readAmount(f.elements.amount.value) || 0;
  const have = b[S.tmFrom];
  hint.innerHTML =
    `${FUND_NAME[S.tmFrom]} sổ đang ghi: <b>${money(have)}</b>` +
    (amount > have ? ` · <span class="cb-out-c">lớn hơn số đang có trên sổ</span>` : "");
}

function openTransfer() {
  const box = $("cb-transfer-modal");
  const f = transferForm();
  f.reset();
  f.querySelectorAll(".invalid").forEach((x) => x.classList.remove("invalid"));
  $("cb-tm-err").textContent = "";
  S.tmFrom = S.fund === "BANK" ? "BANK" : "CASH";
  setSeg($("cb-tm-dir"), "data-from", S.tmFrom);
  f.elements.date.max = today();
  f.elements.date.value = today();
  renderTransferHint();
  setBusy(f, false);
  const start = snapshot(f);
  showModal(box, () => snapshot(f) !== start);
  setTimeout(() => f.elements.amount.focus(), 60);
}

async function saveTransfer(ev) {
  ev.preventDefault();
  if (S.busy) return;
  const f = transferForm();
  const el = f.elements;
  const err = $("cb-tm-err");
  err.textContent = "";
  const amount = readAmount(el.amount.value);
  if (!amount || amount > MAX_MONEY) {
    el.amount.classList.add("invalid");
    err.textContent = amount ? "Số tiền quá lớn" : "Nhập số tiền";
    return el.amount.focus();
  }
  if (!el.date.value || el.date.value > today()) {
    el.date.classList.add("invalid");
    err.textContent = !el.date.value ? "Chọn ngày" : "Không ghi cho ngày chưa tới";
    return el.date.focus();
  }
  setBusy(f, true);
  try {
    await api.transferFund({ from: S.tmFrom, amount, note: el.note.value.trim(), date: el.date.value });
    closeModal(true);
    const to = S.tmFrom === "CASH" ? "BANK" : "CASH";
    showCustomAlert(`Đã chuyển ${money(amount)} từ ${FUND_NAME[S.tmFrom].toLowerCase()} sang ${FUND_NAME[to].toLowerCase()}`, "success");
    loadBook();
    if (S.tab === "pnl") loadReport();
  } catch (e2) {
    err.textContent = e2.message;
  } finally {
    setBusy(f, false);
  }
}

// ================= KIỂM QUỸ =================
const countForm = () => $("cb-count-modal").querySelector("form");

function renderCountDiff() {
  const f = countForm();
  const box = $("cb-cm-diff");
  const actual = readAmount(f.elements.actual.value);
  const book = S.balances?.[S.cmFund];
  box.className = "cb-count-diff";
  if (actual === null || book === undefined) return (box.textContent = "");
  const diff = actual - book;
  if (diff === 0) {
    box.classList.add("ok");
    box.innerHTML = `<i class="fa-solid fa-circle-check"></i> Khớp sổ`;
  } else if (diff > 0) {
    box.classList.add("over");
    box.innerHTML = `<i class="fa-solid fa-arrow-up"></i> Thừa ${money(diff)} so với sổ: ghi thêm vào quỹ`;
  } else {
    box.classList.add("short");
    box.innerHTML = `<i class="fa-solid fa-arrow-down"></i> Thiếu ${money(-diff)} so với sổ: ghi giảm quỹ`;
  }
}

function openCount(fund) {
  const box = $("cb-count-modal");
  const f = countForm();
  f.reset();
  f.querySelectorAll(".invalid").forEach((x) => x.classList.remove("invalid"));
  $("cb-cm-err").textContent = "";
  S.cmFund = fund;
  $("cb-cm-title").querySelector("span").textContent = `Kiểm quỹ ${FUND_NAME[fund].toLowerCase()}`;
  $("cb-cm-label").innerHTML = `${fund === "CASH" ? "Tiền đếm được trong két" : "Số dư tài khoản thực tế"} (₫) <em>*</em>`;
  $("cb-cm-book").textContent = S.balances ? money(S.balances[fund]) : "—";
  renderCountDiff();
  setBusy(f, false);
  const start = snapshot(f);
  showModal(box, () => snapshot(f) !== start);
  setTimeout(() => f.elements.actual.focus(), 60);
}

async function saveCount(ev) {
  ev.preventDefault();
  if (S.busy) return;
  const f = countForm();
  const el = f.elements;
  const err = $("cb-cm-err");
  err.textContent = "";
  const actual = readAmount(el.actual.value);
  if (actual === null || actual > MAX_MONEY) {
    el.actual.classList.add("invalid");
    err.textContent = actual === null ? "Nhập số tiền thực tế (không có thì nhập 0)" : "Số tiền quá lớn";
    return el.actual.focus();
  }
  setBusy(f, true);
  try {
    const r = await api.countFund({ fund: S.cmFund, actual, note: el.note.value.trim() });
    closeModal(true);
    showCustomAlert(
      r.diff === 0
        ? `${FUND_NAME[S.cmFund]}: khớp sổ (${money(r.actual)})`
        : `${FUND_NAME[S.cmFund]}: ${r.diff > 0 ? "thừa" : "thiếu"} ${money(Math.abs(r.diff))} so với sổ, đã ghi ${r.entry?.code || "chênh lệch"}. Số dư mới ${money(r.actual)}`,
      "success",
    );
    loadBook();
  } catch (e2) {
    err.textContent = e2.message;
  } finally {
    setBusy(f, false);
  }
}

// ================= ĐỒNG BỘ GIỮA CÁC MÁY =================
// Bán hàng / thu nợ / trả hàng / nhập hàng ở máy nào cũng báo "cashbook:changed"
let remoteTimer = null;
function onCashbookChanged() {
  if (!S.ready) return;
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(() => {
    if (!pageActive()) return; // mở trang lúc nào thì nạp lúc đó
    loadBook();
    if (S.tab === "pnl") loadReport();
  }, 400);
}

// ================= GẮN SỰ KIỆN =================
function bind() {
  const page = $("page-cashbook");

  page.querySelector(".cb-tabs").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-cb-tab]");
    if (b && b.dataset.cbTab !== S.tab) showTab(b.dataset.cbTab);
  });
  page.addEventListener("click", (ev) => {
    const r = ev.target.closest("[data-cb-retry]");
    if (r) return r.dataset.cbRetry === "book" ? loadBook() : loadReport();
    const c = ev.target.closest("[data-cb-count]");
    if (c) openCount(c.dataset.cbCount);
  });

  $("cb-new-in").addEventListener("click", () => openEntry({ dir: "IN" }));
  $("cb-new-out").addEventListener("click", () => openEntry({ dir: "OUT" }));
  $("cb-new-transfer").addEventListener("click", openTransfer);

  // Khoảng ngày (theo tab đang xem)
  $("cb-presets").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-cb-preset]");
    if (!b) return;
    S.range[S.tab].preset = b.dataset.cbPreset;
    renderRange();
    reloadTab();
  });
  ["cb-from", "cb-to"].forEach((id) =>
    $(id).addEventListener("change", () => {
      Object.assign(S.range[S.tab], { preset: null, from: $("cb-from").value, to: $("cb-to").value });
      renderRange();
      reloadTab();
    }),
  );

  // Lọc sổ
  const chips = (boxId, attr, key) =>
    $(boxId).addEventListener("click", (ev) => {
      const b = ev.target.closest(`[${attr}]`);
      if (!b || b.getAttribute(attr) === S[key]) return;
      S[key] = b.getAttribute(attr);
      $(boxId).querySelectorAll(`[${attr}]`).forEach((x) => x.classList.toggle("active", x === b));
      loadBook();
    });
  chips("cb-fund-chips", "data-cb-fund", "fund");
  chips("cb-dir-chips", "data-cb-dir", "dir");
  let qTimer = null;
  $("cb-q").addEventListener("input", (ev) => {
    S.q = ev.target.value.trim();
    $("cb-q-clear").hidden = !ev.target.value;
    clearTimeout(qTimer);
    qTimer = setTimeout(loadBook, 250);
  });
  $("cb-q-clear").addEventListener("click", () => {
    $("cb-q").value = "";
    $("cb-q").dispatchEvent(new Event("input"));
    $("cb-q").focus();
  });
  $("cb-export").addEventListener("click", () => {
    try {
      exportExcel();
    } catch (err) {
      showCustomAlert(`Không xuất được Excel: ${err.message}`, "error");
    }
  });

  const rows = $("cb-rows");
  rows.addEventListener("click", (ev) => {
    const tr = ev.target.closest("[data-cb-id]");
    if (tr) openRow(Number(tr.dataset.cbId));
  });
  rows.addEventListener("keydown", (ev) => {
    const tr = ev.target.closest("[data-cb-id]");
    if (tr && (ev.key === "Enter" || ev.key === " ")) {
      ev.preventDefault();
      openRow(Number(tr.dataset.cbId));
    }
  });

  // Hộp thoại phiếu thu / chi
  const em = $("cb-entry-modal");
  const ef = entryForm();
  bindMoney(ef.elements.amount);
  em.addEventListener("click", (ev) => {
    if (ev.target === em || ev.target.closest("[data-cb-close]")) return closeModal();
    const fb = ev.target.closest("#cb-em-fund [data-fund]");
    if (fb && !fb.disabled) {
      S.emFund = fb.dataset.fund;
      setSeg($("cb-em-fund"), "data-fund", S.emFund);
      return;
    }
    const cat = ev.target.closest("[data-cb-cat]");
    if (cat) {
      ef.elements.category.value = cat.dataset.cbCat;
      ef.elements.category.classList.remove("invalid");
      $("cb-em-err").textContent = "";
      autoPnl();
      renderQuick();
      (readAmount(ef.elements.amount.value) ? ef.elements.partner : ef.elements.amount).focus();
    }
  });
  // Sửa ô nào thì bỏ báo lỗi cũ (lỗi chỉ hiện lại khi bấm Lưu)
  em.addEventListener("input", (ev) => {
    ev.target.classList?.remove("invalid");
    $("cb-em-err").textContent = "";
    if (ev.target.name === "category") {
      autoPnl();
      renderQuick();
    }
  });
  ef.elements.pnl.addEventListener("change", () => (S.pnlTouched = true));
  ef.addEventListener("submit", saveEntry);
  $("cb-em-delete").addEventListener("click", deleteEntry);

  // Chuyển quỹ
  const tm = $("cb-transfer-modal");
  const tf = transferForm();
  bindMoney(tf.elements.amount, renderTransferHint);
  tm.addEventListener("click", (ev) => {
    if (ev.target === tm || ev.target.closest("[data-cb-close]")) return closeModal();
    const b = ev.target.closest("[data-from]");
    if (b) {
      S.tmFrom = b.dataset.from;
      setSeg($("cb-tm-dir"), "data-from", S.tmFrom);
      renderTransferHint();
    }
  });
  tm.addEventListener("input", (ev) => {
    ev.target.classList?.remove("invalid");
    $("cb-tm-err").textContent = "";
  });
  tf.addEventListener("submit", saveTransfer);

  // Kiểm quỹ
  const cm = $("cb-count-modal");
  const cf = countForm();
  bindMoney(cf.elements.actual, renderCountDiff);
  cm.addEventListener("click", (ev) => {
    if (ev.target === cm || ev.target.closest("[data-cb-close]")) closeModal();
  });
  cm.addEventListener("input", (ev) => {
    ev.target.classList?.remove("invalid");
    $("cb-cm-err").textContent = "";
  });
  cf.addEventListener("submit", saveCount);

  // Esc đóng hộp thoại (hộp xác nhận tự chặn Esc của nó)
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && S.modal && !ev.defaultPrevented) {
      ev.preventDefault();
      closeModal();
    }
  });

  onSocketEvents({ "cashbook:changed": onCashbookChanged });
}
