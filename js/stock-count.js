// Trang "Kiểm kê kho": lập phiếu kiểm kê -> in phiếu / xuất Excel để đếm -> nhập số thực tế (gõ tay, nhập file
// Excel đã điền, hoặc quét serial) -> xem mã thiếu / thừa, in báo cáo lệch -> chốt phiếu -> (tùy chọn) cân bằng kho.
// Chỉ "Cân bằng kho" (phiếu đã chốt) mới sửa tồn kho, hoàn tác được. Máy chủ: backend/controllers/stock-count.ctrl.js
import * as api from "./api/stock-counts.js";
import { CLIENT_ID } from "./api/stock-counts.js";
import { onSocketEvents } from "./api/socket.js";
import { getSettings } from "./api/warranties.js";
import { fetchProducts } from "./api/products.js";
import { allProducts } from "./product.js";
import { showCustomAlert, showConfirm } from "./alert.js";
import { costVisible } from "./cost-guard.js";
import { escapeHtml as e, fmtMoney } from "./utils/utils.js";
import { printHtml } from "./utils/print.js";

const $ = (id) => document.getElementById(id);
const MAX_QTY = 1000000;
const OPEN_KEY = "qv_kk_open"; // phiếu đang mở: F5 mở lại đúng phiếu
const WITH_APP_KEY = "qv_kk_with_app";
const NO_CAT = "__kk_chua_phan_loai__"; // giá trị lọc "Chưa phân loại" (không dùng ký tự lạ: HTML đổi mất trong value của option)
const SEGS = [
  ["all", "Tất cả"],
  ["none", "Chưa đếm"],
  ["match", "Khớp"],
  ["settled", "Đã bù đơn"], // chỉ hiện khi có
  ["diff", "Lệch"],
  ["short", "Thiếu"],
  ["over", "Thừa"],
];

const S = {
  ready: false,
  view: "list", // list | detail
  list: [],
  count: null, // phiếu đang mở { ..., items }
  byId: new Map(),
  q: "",
  cat: "",
  status: "all",
  pending: new Map(), // itemId -> { busy, patch } (đang lưu)
  snByItem: new Map(), // itemId -> serial của dòng (S.count.serials)
  openId: null, // phiếu cần mở khi vào trang (F5)
  products: null,
  modal: null,
};

// ---------------- Định dạng ----------------
const pad = (n) => String(n).padStart(2, "0");
function fmtTime(s) {
  const d = s instanceof Date ? s : new Date(s);
  if (!s || isNaN(d)) return "";
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
const fmtNum = (n) => (Number(n) || 0).toLocaleString("vi-VN");
const signed = (n) => (n > 0 ? `+${fmtNum(n)}` : n < 0 ? `−${fmtNum(-n)}` : "0");
const signedMoney = (n) => (n > 0 ? `+${fmtMoney(n)}` : n < 0 ? `−${fmtMoney(-n)}` : "0");
const fold = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
const catName = (c) => c || "Chưa phân loại";

// ---------------- Trạng thái từng dòng ----------------
const uncounted = (it) => it.counted_qty === null || it.counted_qty === undefined;
/** Lệch lúc đếm (chưa tính đơn bù) */
const rawDiff = (it) => (uncounted(it) ? null : it.counted_qty - it.system_qty);
/**
 * "Đã bù đơn": phần nhập / bán sau lúc lấy số tính vào số trên app, cùng chiều với chỗ lệch và không quá chỗ lệch.
 * Giống settleAdj trong backend/controllers/stock-count.ctrl.js
 */
function adjOf(it, settled = it.settled) {
  const d = rawDiff(it);
  const later = it.later_change || 0;
  if (!settled || !d || !later) return 0;
  if (d < 0 && later < 0) return Math.max(later, d);
  if (d > 0 && later > 0) return Math.min(later, d);
  return 0;
}
/** Lệch sau khi tính đơn bù */
const diffOf = (it) => (uncounted(it) ? null : rawDiff(it) - adjOf(it));
/** none | match | settled (khớp nhờ đơn bù) | short | over */
function statusOf(it) {
  const d = diffOf(it);
  if (d === null) return "none";
  if (d < 0) return "short";
  if (d > 0) return "over";
  return adjOf(it) ? "settled" : "match";
}
/** Có thể bấm "Đã bù đơn": đang lệch và có nhập / bán sau đó cùng chiều */
const canSettle = (it) => !it.settled && adjOf(it, true) !== 0;
const isOpen = () => S.count?.status === "OPEN";

function summarize(items) {
  const s = { total: items.length, counted: 0, match: 0, settled: 0, short: 0, shortQty: 0, over: 0, overQty: 0, none: 0, shortVal: 0, overVal: 0, later: 0 };
  for (const it of items) {
    const st = statusOf(it);
    if (st === "none") s.none++;
    else s.counted++;
    if (st === "match") s.match++;
    if (st === "settled") s.settled++;
    if (st === "short") {
      const d = -diffOf(it);
      s.short++;
      s.shortQty += d;
      s.shortVal += d * it.cost_price;
    }
    if (st === "over") {
      const d = diffOf(it);
      s.over++;
      s.overQty += d;
      s.overVal += d * it.cost_price;
    }
    if (restLater(it)) s.later++;
  }
  return s;
}

/** Phần nhập / bán sau lúc lấy số chưa tính vào (trừ phần đã bù đơn) */
const restLater = (it) => (it.later_change || 0) - adjOf(it);
const laterText = (n) => (n < 0 ? `bán / xuất ${fmtNum(-n)}` : `nhập thêm ${fmtNum(n)}`);
const laterTitle = (it) =>
  `Sau lúc lấy số trên app: ${laterText(restLater(it))} (theo thẻ kho). ` +
  `Nếu đếm mã này sau lúc đó thì số đúng để so là ${fmtNum(it.system_qty + it.later_change)}.`;
const settleText = (it) => `đã bù đơn ${signed(adjOf(it))}`;

// ---------------- Serial ----------------
// S.count.serials: [{ item_id, serial, state: found | wait | missing, on_app, applied, app_status, app_sku }]
const APP_ST = { SOLD: "đã bán", LOST: "đã đánh dấu mất", DEFECTIVE: "hàng lỗi", IN_STOCK: "trong kho" };
function indexSerials() {
  S.snByItem = new Map();
  for (const s of S.count?.serials || []) {
    if (!S.snByItem.has(s.item_id)) S.snByItem.set(s.item_id, []);
    S.snByItem.get(s.item_id).push(s);
  }
}
const snList = (it) => S.snByItem.get(it.id) || [];
/** ok: thấy + đúng mã trong kho; extra: thấy nhưng lạ; wait: chưa thấy; missing: không thấy (ghi lúc chốt) */
function snStat(it) {
  const s = { ok: 0, extra: 0, wait: 0, missing: 0 };
  for (const x of snList(it)) {
    if (x.state === "found") x.on_app ? s.ok++ : s.extra++;
    else if (x.state === "missing") s.missing++;
    else s.wait++;
  }
  s.total = s.ok + s.wait + s.missing; // serial trong kho trên app
  s.checked = s.ok + s.extra > 0; // đã quét serial cho mã này
  return s;
}
/** Serial lạ: ghi rõ tình trạng trên app */
function appText(x, it) {
  if (!x.app_status) return "chưa có trên app";
  const st = APP_ST[x.app_status] || x.app_status;
  return x.app_sku && it && x.app_sku.toLowerCase() !== String(it.sku).toLowerCase() ? `${st}, mã ${x.app_sku}` : st;
}
const appliedText = (x) => (x.applied === "LOST" ? "đã đánh dấu mất khi cân bằng kho" : x.applied === "ADDED" ? "đã thêm vào kho khi cân bằng kho" : "");

// ---------------- Cân bằng kho ----------------
/** Dòng này cân bằng thì đổi gì: lệch, serial mất / thêm / giữ nguyên, tồn hiện tại -> tồn mới */
function balInfo(it) {
  const list = snList(it).filter((x) => !x.applied);
  const lost = list.filter((x) => x.state === "missing").map((x) => x.serial);
  const add = list.filter((x) => x.state === "found" && !x.on_app && !x.app_status).map((x) => x.serial);
  const keep = list.filter((x) => x.state === "found" && !x.on_app && x.app_status).map((x) => x.serial);
  const diff = uncounted(it) ? 0 : diffOf(it);
  const now = it.current_stock ?? 0;
  return { diff, lost, add, keep, now, next: now + diff };
}
const balanceable = (it) => {
  if (it.deleted || it.adjusted_qty !== null || uncounted(it)) return false;
  const b = balInfo(it);
  return !!(b.diff || b.lost.length || b.add.length);
};
const isBalanced = () => !!S.count?.balanced_at;
const adjustedText = (it) => (it.adjusted_qty ? `đã cân bằng kho ${signed(it.adjusted_qty)}` : "đã cân bằng serial");

// ================= KHUNG TRANG =================
export async function loadStockCountHTML() {
  try {
    const res = await fetch("./components/stock-count.html");
    if (!res.ok) throw new Error(res.statusText);
    const box = $("page-stockcount");
    if (!box) return;
    box.innerHTML = await res.text();
    try {
      S.openId = Number(sessionStorage.getItem(OPEN_KEY)) || null;
    } catch {}
    if (S.openId) S.view = "detail";
    bind();
    S.ready = true;
  } catch (err) {
    console.error("Lỗi tải trang Kiểm kê kho:", err);
  }
}

/** Mở trang (bấm menu): nạp lại danh sách hoặc phiếu đang xem */
export function refreshStockCountPage() {
  if (!S.ready) return;
  if (S.view === "detail" && (S.count || S.openId)) openCount(S.count?.id || S.openId, { soft: !!S.count });
  else loadList();
}

const pageActive = () => $("page-stockcount")?.classList.contains("active");

function showView(v) {
  S.view = v;
  $("kk-list-view").hidden = v !== "list";
  $("kk-detail-view").hidden = v !== "detail";
  if (v === "list") {
    try {
      sessionStorage.removeItem(OPEN_KEY);
    } catch {}
  }
}

// ================= DANH SÁCH PHIẾU =================
const badge = (status) =>
  status === "DONE"
    ? `<span class="kk-badge done"><i class="fa-solid fa-lock"></i> Đã chốt</span>`
    : `<span class="kk-badge open"><i class="fa-solid fa-pen-to-square"></i> Đang kiểm</span>`;

async function loadList() {
  showView("list");
  const tb = $("kk-counts");
  if (!S.list.length) tb.innerHTML = `<tr><td colspan="8" class="kk-loading"><i class="fa-solid fa-spinner fa-spin"></i> Đang tải...</td></tr>`;
  try {
    S.list = await api.fetchCounts();
    renderList();
  } catch (err) {
    tb.innerHTML = `<tr><td colspan="8"><div class="kk-empty is-error"><i class="fa-solid fa-plug-circle-xmark"></i><b>${e(err.message)}</b>
      <button type="button" class="qp-btn qp-btn-ghost qp-btn-sm" data-kk-retry>Thử lại</button></div></td></tr>`;
  }
}

function renderList() {
  const tb = $("kk-counts");
  $("kk-list-count").textContent = S.list.length ? `${S.list.length} phiếu` : "";
  if (!S.list.length) {
    tb.innerHTML = `<tr><td colspan="8"><div class="kk-empty"><i class="fa-solid fa-clipboard-list"></i><b>Chưa có phiếu kiểm kê nào</b>
      <span>Bấm "Lập phiếu kiểm kê" để bắt đầu.</span></div></td></tr>`;
    return;
  }
  tb.innerHTML = S.list
    .map((c) => {
      const pct = c.total ? Math.round((c.counted * 100) / c.total) : 0;
      return `<tr class="kk-count-row" data-kk-open="${c.id}" tabindex="0" title="Mở phiếu">
        <td><b class="kk-code">${e(c.code)}</b></td>
        <td class="kk-count-title">${e(c.title)}</td>
        <td>${fmtTime(c.snapshot_at)}</td>
        <td>${badge(c.status)}${c.balanced_at ? `<small class="kk-bal-tag" title="Đã cân bằng kho lúc ${fmtTime(c.balanced_at)}"><i class="fa-solid fa-scale-balanced"></i> đã cân bằng kho</small>` : ""}</td>
        <td><div class="kk-mini"><div class="kk-prog"><span style="width:${pct}%"></span></div><small>${fmtNum(c.counted)}/${fmtNum(c.total)}</small></div></td>
        <td class="num">${c.matched || c.settled_n
          ? `<span class="kk-t-match">${fmtNum(c.matched)}</span>${c.settled_n ? ` <small class="kk-t-settled" title="Khớp sau khi bù đơn">+${fmtNum(c.settled_n)} bù đơn</small>` : ""}`
          : "<span class='kk-dash'>—</span>"}</td>
        <td class="num">${c.short_n ? `<span class="kk-t-short">${fmtNum(c.short_n)} mã <small>(−${fmtNum(c.short_qty)})</small></span>` : "<span class='kk-dash'>—</span>"}</td>
        <td class="num">${c.over_n ? `<span class="kk-t-over">${fmtNum(c.over_n)} mã <small>(+${fmtNum(c.over_qty)})</small></span>` : "<span class='kk-dash'>—</span>"}</td>
      </tr>`;
    })
    .join("");
}

// ================= LẬP PHIẾU =================
async function openNew() {
  const m = $("kk-new-modal");
  $("kk-new-err").textContent = "";
  $("kk-new-cats").innerHTML = `<span class="kk-muted"><i class="fa-solid fa-spinner fa-spin"></i> Đang tải...</span>`;
  $("kk-new-sum").textContent = "";
  $("kk-new-open").hidden = true;
  $("kk-new-ok").disabled = true;
  openModal(m);
  try {
    S.scope = await api.fetchScope();
  } catch (err) {
    $("kk-new-cats").innerHTML = "";
    $("kk-new-err").textContent = err.message;
    return;
  }
  $("kk-new-title").value = S.scope.default_title || "";
  $("kk-new-cats").innerHTML = S.scope.categories.length
    ? S.scope.categories
        .map(
          (c, i) => `<label class="kk-cat"><input type="checkbox" value="${i}" checked />
            <span>${e(catName(c.category))}</span><small data-kk-catn="${i}"></small></label>`,
        )
        .join("")
    : `<span class="kk-muted">Kho chưa có sản phẩm nào.</span>`;
  const open = S.scope.open || [];
  const warn = $("kk-new-open");
  warn.hidden = !open.length;
  if (open.length) {
    warn.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i><div>Đang có ${open.length} phiếu chưa chốt:
      ${open.map((o) => `<button type="button" class="kk-link" data-kk-goto="${o.id}">${e(o.code)} · ${e(o.title)}</button>`).join(", ")}.
      Vẫn lập phiếu mới được.</div>`;
  }
  updateNewSum();
  $("kk-new-title").focus();
  $("kk-new-title").select();
}

function newSelection() {
  const boxes = [...$("kk-new-cats").querySelectorAll("input[type=checkbox]")];
  const picked = boxes.filter((b) => b.checked).map((b) => S.scope.categories[Number(b.value)]);
  return { all: picked.length === boxes.length, picked };
}

function updateNewSum() {
  if (!S.scope) return;
  const inStock = $("kk-new-instock").checked;
  S.scope.categories.forEach((c, i) => {
    const el = $("kk-new-cats").querySelector(`[data-kk-catn="${i}"]`);
    if (el) el.textContent = `${fmtNum(inStock ? c.in_stock : c.total)} mã`;
  });
  const { picked } = newSelection();
  const n = picked.reduce((a, c) => a + (inStock ? c.in_stock : c.total), 0);
  $("kk-new-sum").innerHTML = picked.length
    ? `Phiếu sẽ có <b>${fmtNum(n)}</b> mã hàng${inStock ? " (đang có tồn trên app)" : ""}.`
    : `<span class="kk-red">Chọn ít nhất 1 loại hàng.</span>`;
  $("kk-new-ok").disabled = !picked.length || !n;
}

async function submitNew(ev) {
  ev.preventDefault();
  const btn = $("kk-new-ok");
  if (btn.disabled) return;
  const { all, picked } = newSelection();
  btn.disabled = true;
  $("kk-new-err").textContent = "";
  try {
    const r = await api.createCount({
      title: $("kk-new-title").value.trim(),
      categories: all ? undefined : picked.map((c) => c.category),
      only_in_stock: $("kk-new-instock").checked,
    });
    closeModal($("kk-new-modal"));
    S.list = [];
    resetFilters();
    await openCount(r.id);
    showCustomAlert(`Đã lập phiếu ${r.code} (${fmtNum(r.items)} mã). In phiếu hoặc xuất Excel để đi đếm.`, "success", "Đã lập phiếu");
  } catch (err) {
    $("kk-new-err").textContent = err.message;
    btn.disabled = false;
  }
}

// ================= 1 PHIẾU =================
function resetFilters() {
  S.q = "";
  S.cat = "";
  S.status = "all";
  if ($("kk-q")) $("kk-q").value = "";
}

function setCount(c) {
  if (S.count?.id !== c.id) resetFilters();
  S.count = c;
  S.byId = new Map(c.items.map((it) => [it.id, it]));
  indexSerials();
}

async function openCount(id, { soft = false } = {}) {
  if (!id) return loadList();
  try {
    const c = await api.fetchCount(id);
    S.openId = null;
    if (soft && S.count?.id === id && S.view === "detail") return applyRemote(c);
    setCount(c);
    showView("detail");
    try {
      sessionStorage.setItem(OPEN_KEY, String(id));
    } catch {}
    renderDetail();
    if (!soft) $("page-stockcount")?.closest(".content-wrapper")?.scrollTo?.({ top: 0 });
  } catch (err) {
    S.openId = null;
    if (err.status === 404) {
      S.count = null;
      showCustomAlert(err.message, "warning");
      return loadList();
    }
    if (!S.count) {
      showView("list");
      loadList();
    }
    showCustomAlert(err.message, "error", "Không mở được phiếu");
  }
}

function scopeText(c) {
  const cats = c.scope ? `Loại: ${c.scope.map(catName).join(", ")}` : "Tất cả loại hàng";
  return `${cats}${c.only_in_stock ? " (chỉ hàng có tồn)" : " (cả hàng tồn 0)"}`;
}

function renderHead() {
  const c = S.count;
  const open = isOpen();
  $("kk-d-title").textContent = c.title;
  $("kk-d-badge").outerHTML = badge(c.status).replace("<span ", '<span id="kk-d-badge" ');
  $("kk-d-meta").innerHTML = [
    `<b>${e(c.code)}</b>`,
    `Số trên app lấy lúc <b>${fmtTime(c.snapshot_at)}</b>`,
    e(scopeText(c)),
    c.done_at ? `Chốt lúc ${fmtTime(c.done_at)}` : "",
    c.balanced_at ? `<span class="kk-bal-tag"><i class="fa-solid fa-scale-balanced"></i> Cân bằng kho lúc ${fmtTime(c.balanced_at)}</span>` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const bal = isBalanced();
  const canBal = !open && c.items.some(balanceable);
  $("kk-finish").hidden = !open;
  $("kk-reopen").hidden = open || bal;
  $("kk-balance").hidden = !canBal;
  $("kk-balance").innerHTML = `<i class="fa-solid fa-scale-balanced"></i> ${bal ? "Cân bằng thêm" : "Cân bằng kho"}`;
  $("kk-unbalance").hidden = !bal;
  $("kk-delete").disabled = bal;
  $("kk-delete").title = bal ? "Phiếu đã cân bằng kho: hoàn tác cân bằng kho trước rồi mới xóa được" : "";
  $("kk-import").disabled = !open;
  $("kk-scan").disabled = !open;
  $("kk-resnap").disabled = !open;
  $("kk-add-wrap").hidden = !open;
  $("kk-detail-view").classList.toggle("is-done", !open);
  renderFoot();
}

function renderTiles() {
  const s = summarize(S.count.items);
  const pct = s.total ? Math.round((s.counted * 100) / s.total) : 0;
  const on = (k) => (S.status === k ? " on" : "");
  $("kk-tiles").innerHTML = `
    <button type="button" class="kk-tile prog${on("none")}" data-kk-filter="none" title="Lọc mã chưa đếm">
      <span class="kk-tile-label"><i class="fa-solid fa-list-check"></i> Đã đếm</span>
      <b>${fmtNum(s.counted)}<small> / ${fmtNum(s.total)} mã</small></b>
      <div class="kk-prog"><span style="width:${pct}%"></span></div>
      <small>${s.none ? `Còn ${fmtNum(s.none)} mã chưa đếm` : "Đã đếm hết"}</small>
    </button>
    <button type="button" class="kk-tile match${on("match")}" data-kk-filter="match" title="Lọc mã khớp">
      <span class="kk-tile-label"><i class="fa-solid fa-circle-check"></i> Khớp</span>
      <b>${fmtNum(s.match)}<small> mã</small></b>
      <small>${s.settled ? `Thêm ${fmtNum(s.settled)} mã khớp sau khi bù đơn` : "Số đếm bằng số trên app"}</small>
    </button>
    <button type="button" class="kk-tile short${on("short")}" data-kk-filter="short" title="Lọc mã thiếu">
      <span class="kk-tile-label"><i class="fa-solid fa-circle-minus"></i> Thiếu</span>
      <b>${fmtNum(s.short)}<small> mã</small></b>
      <small>${s.short ? `Thiếu tổng ${fmtNum(s.shortQty)} cái` : "Không có mã nào thiếu"}</small>
    </button>
    <button type="button" class="kk-tile over${on("over")}" data-kk-filter="over" title="Lọc mã thừa">
      <span class="kk-tile-label"><i class="fa-solid fa-circle-plus"></i> Thừa</span>
      <b>${fmtNum(s.over)}<small> mã</small></b>
      <small>${s.over ? `Thừa tổng ${fmtNum(s.overQty)} cái` : "Không có mã nào thừa"}</small>
    </button>
    <div class="kk-tile val">
      <span class="kk-tile-label"><i class="fa-solid fa-scale-unbalanced"></i> Giá trị lệch (giá vốn)</span>
      <b><span class="qv-cost">${signedMoney(s.overVal - s.shortVal)}</span></b>
      <small>Thiếu <span class="qv-cost">−${fmtMoney(s.shortVal)}</span> · Thừa <span class="qv-cost">+${fmtMoney(s.overVal)}</span></small>
    </div>`;
}

function renderLater() {
  const box = $("kk-later");
  const n = S.count.items.filter((it) => restLater(it)).length;
  box.hidden = !n;
  if (!n) return;
  const noneCounted = S.count.items.every((it) => statusOf(it) === "none");
  const canAny = isOpen() && S.count.items.some(canSettle);
  box.innerHTML = `<i class="fa-solid fa-circle-info"></i><div><b>${fmtNum(n)} mã có bán / nhập thêm sau lúc lấy số trên app</b>
    (cột "Trên app" có ghi "sau đó"). Nếu đếm các mã này sau lúc bán / nhập thì số lệch có thể chỉ do việc đó: rê chuột vào chữ "sau đó" để xem số đúng để so.
    ${canAny ? `Hàng đã xuất / nhập trước lúc đếm mà quên lên đơn, giờ đã làm đơn bù: bấm <b>Đã bù đơn?</b> ở cột Lệch của dòng đó.` : ""}
    ${isOpen() && noneCounted ? `Chưa đếm mã nào: bấm <button type="button" class="kk-link" data-kk-resnap>Lấy lại số trên app</button> để lấy số mới nhất.` : ""}</div>`;
}

function renderSeg() {
  const s = summarize(S.count.items);
  const n = { all: s.total, none: s.none, match: s.match, settled: s.settled, diff: s.short + s.over, short: s.short, over: s.over };
  $("kk-seg").innerHTML = SEGS.filter(([k]) => k !== "settled" || s.settled || S.status === k).map(
    ([k, label]) => `<button type="button" role="tab" class="kk-seg-btn${S.status === k ? " on" : ""} kk-seg-${k}" data-kk-status="${k}"
      aria-selected="${S.status === k}">${label} <small>${fmtNum(n[k])}</small></button>`,
  ).join("");
}

function renderCats() {
  const sel = $("kk-cat");
  const cats = [];
  const seen = new Set();
  for (const it of S.count.items) {
    const k = it.category || NO_CAT;
    if (!seen.has(k)) {
      seen.add(k);
      cats.push(k);
    }
  }
  if (S.cat && !seen.has(S.cat)) S.cat = "";
  sel.innerHTML =
    `<option value="">Tất cả loại (${fmtNum(cats.length)})</option>` +
    cats.map((k) => `<option value="${e(k)}">${e(k === NO_CAT ? catName("") : k)}</option>`).join("");
  sel.value = S.cat;
}

function visibleItems() {
  const q = fold(S.q.trim());
  return S.count.items.filter((it) => {
    if (S.cat && (it.category || NO_CAT) !== S.cat) return false;
    const st = statusOf(it);
    if (S.status === "diff" ? st !== "short" && st !== "over" : S.status !== "all" && st !== S.status) return false;
    if (q && !fold(`${it.sku} ${it.name} ${it.brand}`).includes(q) && !snList(it).some((x) => fold(x.serial).includes(q))) return false;
    return true;
  });
}

function diffHtml(it) {
  const base = diffCore(it);
  if (it.adjusted_qty === null || it.adjusted_qty === undefined) return base;
  return `${base}<small class="kk-adj-note" title="Tồn kho trên app đã sửa theo số đếm (thẻ kho ghi Kiểm kê)"><i class="fa-solid fa-scale-balanced"></i> ${e(adjustedText(it))}</small>`;
}
function diffCore(it) {
  const st = statusOf(it);
  if (st === "none") return `<span class="kk-dash">—</span>`;
  if (st === "match") return `<span class="kk-pill match"><i class="fa-solid fa-check"></i> Khớp</span>`;
  const adj = adjOf(it);
  const open = isOpen();
  const pill =
    st === "settled"
      ? `<span class="kk-pill settled" title="Lệch lúc đếm ${signed(rawDiff(it))}, khớp sau khi tính đơn bù ${signed(adj)}"><i class="fa-solid fa-check"></i> Đã bù đơn</span>`
      : `<span class="kk-pill ${st}"${adj ? ` title="Lệch lúc đếm ${signed(rawDiff(it))}, ${settleText(it)}"` : ""}>${signed(diffOf(it))}</span>`;
  let sub = "";
  if (adj) {
    const parts = [
      st === "settled" ? "" : settleText(it),
      open ? `<button type="button" class="kk-link" data-kk-unsettle="${it.id}" title="Bỏ đánh dấu đã bù đơn" tabindex="-1">bỏ</button>` : "",
    ].filter(Boolean);
    if (parts.length) sub = `<small class="kk-settle-note">${parts.join(" ")}</small>`;
  } else if (open && canSettle(it)) {
    sub = `<button type="button" class="kk-settle-btn" data-kk-settle="${it.id}" tabindex="-1"
      title="Hàng đã xuất / nhập trước lúc đếm, quên lên đơn và đã làm đơn bù sau đó">Đã bù đơn?</button>`;
  }
  return pill + sub;
}
const appHtml = (it) => {
  const rest = restLater(it);
  return `<b>${fmtNum(it.system_qty)}</b>${rest ? `<small class="kk-later-tag" title="${e(laterTitle(it))}">sau đó ${signed(rest)}</small>` : ""}`;
};
const valHtml = (it) => {
  const d = diffOf(it);
  return d ? `<span class="qv-cost">${signedMoney(d * it.cost_price)}</span>` : "";
};

/** Nút S/N của dòng: đã thấy / serial trong kho, lạ, không thấy. Bấm -> hộp serial */
function snChip(it) {
  const list = snList(it);
  if (!list.length) return "";
  const s = snStat(it);
  // Mã không có serial trong kho trên app (chỉ có serial lạ): "S/N +1 lạ" thay vì "S/N 0/0 · +1 lạ"
  const parts = s.total ? [`S/N ${fmtNum(s.ok)}/${fmtNum(s.total)}`] : [`S/N +${fmtNum(s.extra)} lạ`];
  if (s.extra && s.total) parts.push(`+${fmtNum(s.extra)} lạ`);
  if (s.missing) parts.push(`${fmtNum(s.missing)} không thấy`);
  const cls = s.extra || s.missing ? "bad" : s.checked && !s.wait ? "ok" : s.checked ? "warn" : "";
  const title = s.checked
    ? `Serial: đã thấy ${s.ok}${s.wait ? `, chưa thấy ${s.wait}` : ""}${s.missing ? `, không thấy ${s.missing}` : ""}${s.extra ? `, lạ ${s.extra}` : ""}. Bấm để xem.`
    : `Mã có ${s.total} serial trong kho trên app. Bấm để tích / quét serial.`;
  return `<button type="button" class="kk-sn ${cls}" data-kk-sn="${it.id}" tabindex="-1" title="${e(title)}"><i class="fa-solid fa-barcode"></i> ${parts.join(" · ")}</button>`;
}
function nameHtml(it) {
  const sub = [it.brand, it.deleted ? "đã xóa khỏi app" : ""].filter(Boolean).map(e);
  if (it.auto_zero) sub.push(`<span class="kk-auto0" title="Chưa nhập số, lúc chốt chọn &quot;Coi là 0&quot;. Mở lại phiếu thì trả về chưa đếm.">coi là 0 lúc chốt</span>`);
  const chip = snChip(it);
  return `<div class="kk-name">${e(it.name)}</div>${sub.length || chip ? `<small>${sub.join(" · ")}${chip ? ` ${chip}` : ""}</small>` : ""}`;
}

function rowHtml(it, no) {
  const st = statusOf(it);
  const ro = !isOpen();
  return `<tr class="kk-row st-${st}${it.deleted ? " is-deleted" : ""}" data-id="${it.id}">
    <td class="kk-c-no">${no}</td>
    <td class="kk-c-sku"><span class="kk-sku">${e(it.sku)}</span></td>
    <td class="kk-c-name">${nameHtml(it)}</td>
    <td class="num kk-c-app">${appHtml(it)}</td>
    <td class="num kk-c-real"><input class="kk-qty" data-id="${it.id}" type="text" inputmode="numeric" maxlength="7" autocomplete="off"
      value="${it.counted_qty ?? ""}" placeholder="${ro ? "" : "—"}" aria-label="Thực tế ${e(it.sku)}"${ro ? " readonly tabindex=\"-1\"" : ""} /></td>
    <td class="num kk-c-diff">${diffHtml(it)}</td>
    <td class="num kk-c-val">${valHtml(it)}</td>
    <td class="kk-c-note"><input class="kk-note-in" data-id="${it.id}" type="text" maxlength="255" autocomplete="off" value="${e(it.note)}"
      placeholder="${ro ? "" : "Ghi chú..."}" aria-label="Ghi chú ${e(it.sku)}"${ro ? " readonly tabindex=\"-1\"" : ""} /></td>
    <td class="kk-c-x">${ro ? "" : `<button type="button" class="kk-x" data-kk-del="${it.id}" title="Bỏ mã này khỏi phiếu" tabindex="-1"><i class="fa-solid fa-xmark"></i></button>`}</td>
  </tr>`;
}

function renderTable() {
  const list = visibleItems();
  const tb = $("kk-items");
  if (!list.length) {
    tb.innerHTML = `<tr><td colspan="9"><div class="kk-empty"><i class="fa-solid fa-filter-circle-xmark"></i>
      <b>${S.count.items.length ? "Không có mã nào theo bộ lọc này" : "Phiếu chưa có mã nào"}</b></div></td></tr>`;
  } else {
    const perCat = new Map();
    for (const it of list) perCat.set(it.category, (perCat.get(it.category) || 0) + 1);
    let html = "";
    let cat;
    list.forEach((it, i) => {
      if (it.category !== cat) {
        cat = it.category;
        html += `<tr class="kk-group"><td colspan="9">${e(catName(cat))} <small>${fmtNum(perCat.get(cat))} mã</small></td></tr>`;
      }
      html += rowHtml(it, i + 1);
    });
    tb.innerHTML = html;
  }
}

/** Dòng ghi chú cuối bảng: theo trạng thái phiếu (đang kiểm / đã chốt / đã cân bằng kho) */
function renderFoot() {
  $("kk-foot").innerHTML = isOpen()
    ? `<i class="fa-solid fa-keyboard"></i> Gõ số đếm được vào cột <b>Thực tế</b>, Enter để xuống dòng dưới (↑ ↓ di chuyển, Esc trả lại số cũ). Để trống = chưa đếm. App tự lưu từng dòng.
      Mã có serial: bấm nút <b>S/N</b> ở tên hàng để tích / quét serial.`
    : isBalanced()
      ? `<i class="fa-solid fa-lock"></i> Phiếu đã chốt lúc ${fmtTime(S.count.done_at)}, cân bằng kho lúc ${fmtTime(S.count.balanced_at)}.
        Muốn sửa số: menu <b>⋯</b> &gt; "Hoàn tác cân bằng kho" rồi "Mở lại phiếu".`
      : `<i class="fa-solid fa-lock"></i> Phiếu đã chốt lúc ${fmtTime(S.count.done_at)}. Bấm "Cân bằng kho" để sửa tồn kho trên app theo số đếm, hoặc "Mở lại phiếu" nếu cần sửa số.`;
}

/** Cập nhật số liệu tổng (ô thống kê, nút lọc, ghi chú) - không vẽ lại bảng */
function renderSummary() {
  renderTiles();
  renderSeg();
  renderLater();
}

function renderDetail() {
  renderHead();
  renderSummary();
  renderCats();
  renderTable();
}

/** Cập nhật 1 dòng trong bảng (không vẽ lại cả bảng, giữ ô đang gõ) */
function updateRow(it, { inputs = false } = {}) {
  const tr = $("kk-items").querySelector(`tr[data-id="${it.id}"]`);
  if (!tr) return;
  const st = statusOf(it);
  tr.classList.remove("st-none", "st-match", "st-settled", "st-short", "st-over");
  tr.classList.add(`st-${st}`);
  tr.querySelector(".kk-c-name").innerHTML = nameHtml(it);
  tr.querySelector(".kk-c-app").innerHTML = appHtml(it);
  tr.querySelector(".kk-c-diff").innerHTML = diffHtml(it);
  tr.querySelector(".kk-c-val").innerHTML = valHtml(it);
  if (inputs) {
    const q = tr.querySelector(".kk-qty");
    if (q && q !== document.activeElement && !q.classList.contains("is-invalid")) q.value = it.counted_qty ?? "";
    const n = tr.querySelector(".kk-note-in");
    if (n && n !== document.activeElement) n.value = it.note || "";
  }
}

function setSaveState(id, state) {
  const tr = $("kk-items").querySelector(`tr[data-id="${id}"]`);
  if (!tr) return;
  tr.classList.toggle("is-saving", state === "saving");
  tr.classList.toggle("is-error", state === "error");
  if (state === "saved") {
    tr.classList.add("is-saved");
    clearTimeout(tr._kkT);
    tr._kkT = setTimeout(() => tr.classList.remove("is-saved"), 900);
  }
}

// ================= LƯU SỐ ĐẾM (từng dòng, nối đuôi nhau) =================
function queueSave(id, patch) {
  let p = S.pending.get(id);
  if (!p) S.pending.set(id, (p = { busy: false, patch: {} }));
  Object.assign(p.patch, patch);
  if (!p.busy) flush(id);
}

async function flush(id) {
  const p = S.pending.get(id);
  const countId = S.count?.id;
  const patch = p.patch;
  p.patch = {};
  p.busy = true;
  setSaveState(id, "saving");
  let ok = false;
  try {
    const r = await api.saveItems(countId, [{ id, ...patch }]);
    if (S.count?.id === countId) {
      const newer = Object.keys(p.patch).length > 0;
      for (const it of r.items || []) mergeItem(it, newer);
    }
    ok = true;
  } catch (err) {
    p.patch = {};
    setSaveState(id, "error");
    showCustomAlert(err.message, "error", "Chưa lưu được");
    if (S.count?.id === countId) setTimeout(() => openCount(countId, { soft: true }), 300); // lấy lại số đúng từ máy chủ
  } finally {
    p.busy = false;
    if (Object.keys(p.patch).length) flush(id);
    else {
      S.pending.delete(id);
      if (ok) setSaveState(id, "saved");
    }
  }
}

/** Gộp dòng máy chủ trả về. keepLocal: đang còn thay đổi chưa gửi -> giữ số / ghi chú đang gõ */
function mergeItem(srv, keepLocal = false) {
  const it = S.byId.get(srv.id);
  if (!it) return;
  const local = keepLocal ? { counted_qty: it.counted_qty, note: it.note } : {};
  Object.assign(it, srv, local);
  updateRow(it, { inputs: !keepLocal });
  renderSummary();
}

/** Chờ các dòng đang lưu xong (trước khi chốt / nhập file) */
async function drainPending(timeout = 15000) {
  const t0 = Date.now();
  while (S.pending.size && Date.now() - t0 < timeout) await new Promise((r) => setTimeout(r, 100));
  return !S.pending.size;
}

function commitQty(inp) {
  if (!isOpen()) return true;
  const it = S.byId.get(Number(inp.dataset.id));
  if (!it) return true;
  const raw = inp.value.trim();
  if (raw !== "" && (!/^\d+$/.test(raw) || Number(raw) > MAX_QTY)) {
    inp.classList.add("is-invalid");
    inp.title = `Nhập số nguyên từ 0 đến ${fmtNum(MAX_QTY)}`;
    return false;
  }
  inp.classList.remove("is-invalid");
  inp.title = "";
  const qty = raw === "" ? null : Number(raw);
  inp.value = qty ?? "";
  if (qty === it.counted_qty) return true;
  it.counted_qty = qty;
  updateRow(it);
  renderSummary();
  queueSave(it.id, { counted: qty });
  return true;
}

function commitNote(inp) {
  if (!isOpen()) return;
  const it = S.byId.get(Number(inp.dataset.id));
  if (!it) return;
  const v = inp.value.trim().slice(0, 255);
  inp.value = v;
  if (v === (it.note || "")) return;
  it.note = v;
  queueSave(it.id, { note: v });
}

function moveFocus(from, step) {
  const cls = from.classList.contains("kk-qty") ? ".kk-qty" : ".kk-note-in";
  const list = [...$("kk-items").querySelectorAll(`${cls}:not([readonly])`)];
  const next = list[list.indexOf(from) + step];
  if (!next) return;
  next.focus();
  next.select();
  next.closest("tr")?.scrollIntoView({ block: "nearest" });
}

// ================= THÊM / BỎ MÃ =================
async function productList() {
  if (allProducts?.length) return allProducts;
  if (!S.products) S.products = await fetchProducts();
  return S.products || [];
}

let suggestIdx = -1;
let suggestItems = [];
async function showSuggest() {
  const q = fold($("kk-add").value.trim());
  const ul = $("kk-add-list");
  if (!q || !S.count) {
    ul.hidden = true;
    return;
  }
  const inCount = new Set(S.count.items.map((it) => it.product_id));
  const all = await productList();
  suggestItems = all.filter((p) => !inCount.has(p.id) && fold(`${p.sku} ${p.name}`).includes(q)).slice(0, 12);
  suggestIdx = suggestItems.length ? 0 : -1;
  ul.innerHTML = suggestItems.length
    ? suggestItems
        .map(
          (p, i) => `<li class="${i === suggestIdx ? "on" : ""}" data-kk-pick="${i}">
            <b>${e(p.name)}</b><small>${e(p.sku)} · ${e(catName(p.category))} · tồn trên app ${fmtNum(p.stock)}</small></li>`,
        )
        .join("")
    : `<li class="kk-suggest-empty">Không tìm thấy mã nào (hoặc mã đã có trong phiếu)</li>`;
  ul.hidden = false;
}

async function pickSuggest(i) {
  const p = suggestItems[i];
  if (!p || !S.count) return;
  $("kk-add-list").hidden = true;
  $("kk-add").value = "";
  try {
    const r = await api.addItem(S.count.id, p.id);
    resetFilters();
    await openCount(S.count.id);
    focusItem(r.item?.id);
    showCustomAlert(`Đã thêm ${p.sku} vào phiếu. Gõ số đếm được vào cột Thực tế.`, "success");
  } catch (err) {
    if (err.data?.item_id) {
      resetFilters();
      renderDetail();
      focusItem(err.data.item_id);
    }
    showCustomAlert(err.message, "warning");
  }
}

function focusItem(id) {
  const inp = id && $("kk-items").querySelector(`.kk-qty[data-id="${id}"]`);
  if (!inp) return;
  inp.closest("tr").scrollIntoView({ block: "center" });
  inp.focus();
  inp.select();
}

async function removeRow(id) {
  const it = S.byId.get(id);
  if (!it) return;
  const ok = await showConfirm({
    title: "Bỏ mã này khỏi phiếu?",
    message: `${it.sku} · ${it.name}\nChỉ bỏ khỏi phiếu kiểm kê, sản phẩm trên app không bị xóa.`,
    confirmText: "Bỏ khỏi phiếu",
    cancelText: "Giữ lại",
    type: "warning",
  });
  if (!ok) return;
  try {
    await api.removeItem(S.count.id, id);
    S.count.items = S.count.items.filter((x) => x.id !== id);
    S.count.serials = (S.count.serials || []).filter((x) => x.item_id !== id);
    S.byId.delete(id);
    indexSerials();
    renderSummary();
    renderCats();
    renderTable();
  } catch (err) {
    showCustomAlert(err.message, "error");
  }
}

// ================= ĐÃ BÙ ĐƠN =================
// Hàng đã xuất (hoặc nhập) trước lúc đếm mà quên lên đơn, sau đó làm đơn bù -> thẻ kho có "sau đó" ->
// tính phần đó vào số trên app cho dòng này (chỉ tới mức bằng chỗ lệch). Không sửa tồn kho.
async function settle(id, on) {
  if (!isOpen() || !S.byId.has(id)) return;
  if (!(await drainPending())) return showCustomAlert("Còn dòng chưa lưu xong, thử lại sau ít giây.", "warning");
  const it = S.byId.get(id);
  if (!it) return;
  if (on) {
    const d = rawDiff(it);
    const adj = adjOf(it, true);
    if (!adj) return;
    const left = d - adj;
    const ok = await showConfirm({
      title: "Đã bù đơn?",
      message:
        `${it.sku} · ${it.name}\n` +
        `Lệch lúc đếm ${signed(d)}. Sau lúc lấy số trên app có ${laterText(it.later_change)} (theo thẻ kho).\n` +
        `Chỉ bấm khi hàng đã xuất / nhập TRƯỚC lúc đếm mà quên lên đơn, sau đó mới làm đơn bù.\n` +
        `App tính ${signed(adj)} vào số trên app: ${left ? `lệch còn ${signed(left)}` : "khớp"}. Báo cáo ghi riêng là "Đã bù đơn".`,
      confirmText: "Đã bù đơn",
      cancelText: "Thôi",
      type: "info",
    });
    if (!ok || !S.byId.has(id)) return;
  }
  try {
    const r = await api.settleItem(S.count.id, id, on);
    if (r.item) mergeItem(r.item);
  } catch (err) {
    showCustomAlert(err.message, "error");
    openCount(S.count.id, { soft: true });
  }
}

// ================= CHỐT / MỞ LẠI / LẤY LẠI SỐ / XÓA =================
async function finish() {
  if (!(await drainPending())) return showCustomAlert("Còn dòng chưa lưu xong, thử lại sau ít giây.", "warning");
  const s = summarize(S.count.items);
  // Mã đã quét serial mà còn serial chưa thấy: lúc chốt ghi là "không thấy"
  let snWait = 0;
  for (const it of S.count.items) {
    const st = snStat(it);
    if (st.checked) snWait += st.wait;
  }
  const after =
    (snWait ? `${fmtNum(snWait)} serial chưa thấy (của các mã đã quét serial) sẽ ghi là "không thấy".\n` : "") +
    `Sau khi chốt không sửa số được nữa (bấm "Mở lại phiếu" nếu cần). Tồn kho chưa đổi: chốt xong bấm "Cân bằng kho" nếu muốn sửa tồn theo số đếm.`;
  let uncounted = "keep";
  if (s.none) {
    const v = await choose({
      title: "Chốt phiếu kiểm kê",
      message:
        `Còn ${fmtNum(s.none)} mã chưa nhập số thực tế. Các mã này tính thế nào?\n` +
        `• Coi là 0: không thấy hàng, báo cáo ghi là thiếu (mở lại phiếu thì các mã này trở về chưa đếm).\n• Để "Chưa đếm": báo cáo ghi riêng là chưa đếm.\n` +
        after,
      buttons: [
        { value: null, label: "Quay lại", kind: "ghost" },
        { value: "keep", label: "Để \"Chưa đếm\"", kind: "soft" },
        { value: "zero", label: "Coi là 0 (không thấy hàng)", kind: "primary" },
      ],
    });
    if (!v) return;
    uncounted = v;
  } else {
    const ok = await showConfirm({
      title: "Chốt phiếu kiểm kê?",
      message:
        `Đã đếm đủ ${fmtNum(s.total)} mã: ${fmtNum(s.match)} khớp${s.settled ? `, ${fmtNum(s.settled)} đã bù đơn` : ""}, ` +
        `${fmtNum(s.short)} thiếu, ${fmtNum(s.over)} thừa.\n` +
        after,
      confirmText: "Chốt phiếu",
      cancelText: "Quay lại",
      type: "info",
    });
    if (!ok) return;
  }
  try {
    await api.finishCount(S.count.id, uncounted);
    await openCount(S.count.id, { soft: true });
    showCustomAlert(
      `Đã chốt phiếu. Có thể in hoặc xuất Excel báo cáo lệch${S.count?.items.some(balanceable) ? `, bấm "Cân bằng kho" để sửa tồn kho theo số đếm` : ""}.`,
      "success",
      "Đã chốt phiếu",
    );
  } catch (err) {
    showCustomAlert(err.message, "error", "Chưa chốt được");
    openCount(S.count.id, { soft: true });
  }
}

async function reopen() {
  try {
    const zero = S.count.items.filter((it) => it.auto_zero).length;
    await api.reopenCount(S.count.id);
    await openCount(S.count.id, { soft: true });
    if (zero) showCustomAlert(`${fmtNum(zero)} mã lúc chốt "Coi là 0" đã trở về chưa đếm.`, "success", "Đã mở lại phiếu");
  } catch (err) {
    showCustomAlert(err.message, "error");
    openCount(S.count.id, { soft: true });
  }
}

async function resnap() {
  closeMenu();
  if (!isOpen()) return;
  const ok = await showConfirm({
    title: "Lấy lại số trên app?",
    message:
      `Cột "Trên app" của mọi dòng đổi thành tồn kho hiện tại, giờ lấy số đổi thành bây giờ.\n` +
      `Dùng khi lập phiếu từ trước mà giờ mới bắt đầu đếm. Số thực tế đã nhập giữ nguyên.`,
    confirmText: "Lấy lại số",
    cancelText: "Thôi",
    type: "warning",
  });
  if (!ok) return;
  try {
    await drainPending();
    await api.resnapshot(S.count.id);
    await openCount(S.count.id, { soft: true });
    showCustomAlert("Đã lấy lại số tồn trên app.", "success");
  } catch (err) {
    showCustomAlert(err.message, "error");
  }
}

async function removeCount() {
  closeMenu();
  const c = S.count;
  if (c.balanced_at) return showCustomAlert('Phiếu đã cân bằng kho. Bấm "Hoàn tác cân bằng kho" (menu ⋯) trước rồi mới xóa được.', "warning");
  const ok = await showConfirm({
    title: `Xóa phiếu ${c.code}?`,
    message: `${c.title}\nXóa cả số đếm đã nhập, không khôi phục được. Tồn kho trên app không bị ảnh hưởng.`,
    confirmText: "Xóa phiếu",
    cancelText: "Thôi",
    type: "danger",
  });
  if (!ok) return;
  try {
    await api.deleteCount(c.id);
    S.count = null;
    S.list = [];
    loadList();
    showCustomAlert(`Đã xóa phiếu ${c.code}`, "success");
  } catch (err) {
    showCustomAlert(err.message, "error");
  }
}

// Đổi tên phiếu ngay tại tiêu đề
function startRename() {
  const inp = $("kk-d-title-input");
  inp.value = S.count.title;
  $("kk-d-title").hidden = true;
  $("kk-d-rename").hidden = true;
  inp.hidden = false;
  inp.focus();
  inp.select();
}
async function endRename(save) {
  const inp = $("kk-d-title-input");
  if (inp.hidden) return;
  const t = inp.value.trim();
  inp.hidden = true;
  $("kk-d-title").hidden = false;
  $("kk-d-rename").hidden = false;
  if (!save || !t || t === S.count.title) return;
  try {
    await api.updateCount(S.count.id, { title: t });
    S.count.title = t;
    renderHead();
  } catch (err) {
    showCustomAlert(err.message, "error");
  }
}

// ================= SERIAL =================
/** Gộp kết quả quét: máy chủ trả về các dòng bị đổi + serial của các dòng đó */
async function applyScan(r) {
  if (!S.count) return;
  if ((r.items || []).some((it) => !S.byId.has(it.id))) {
    await openCount(S.count.id, { soft: true }); // có mã vừa thêm vào phiếu: nạp lại cả phiếu
    return;
  }
  const ids = new Set(r.item_ids || []);
  S.count.serials = (S.count.serials || []).filter((x) => !ids.has(x.item_id)).concat(r.serials || []);
  indexSerials();
  for (const it of r.items || []) mergeItem(it, S.pending.has(it.id));
  renderSnModal();
}

// Máy quét bắn liên tục: gửi lần lượt, lần trước xong mới gửi lần sau
let scanChain = Promise.resolve();
function runScan(serials, opts = {}) {
  const p = scanChain.then(async () => {
    if (!S.count || !isOpen()) throw new Error("Phiếu đã chốt, không quét được nữa.");
    await drainPending();
    const r = await api.scanSerials(S.count.id, serials, opts);
    await applyScan(r);
    return r;
  });
  scanChain = p.catch(() => {});
  return p;
}

/** Chữ báo kết quả 1 serial: { cls: ok | warn | bad | muted, text } */
function scanText(x) {
  const it = S.byId.get(x.item_id);
  const who = x.sku ? `${x.sku}${x.name ? ` · ${x.name}` : ""}` : it ? `${it.sku} · ${it.name}` : "";
  const add = x.added ? " (vừa thêm mã vào phiếu)" : "";
  switch (x.result) {
    case "found":
      return { cls: "ok", text: `${x.serial}: đã thấy, ${who}${add}` };
    case "extra":
      return { cls: "warn", text: `${x.serial}: serial lạ (${appText(x, it)}), tính thừa cho ${who}${add}` };
    case "already":
      return { cls: "muted", text: `${x.serial}: đã quét rồi (${who})` };
    case "unknown":
      return { cls: "bad", text: `${x.serial}: không có trên app` };
    case "removed":
      return { cls: "muted", text: `${x.serial}: đã bỏ đánh dấu` };
    default:
      return { cls: "muted", text: `${x.serial}: chưa đánh dấu` };
  }
}
/** Số Thực tế đang khác số serial đã thấy (đã gõ tay): app không tự đổi */
function manualNote(it) {
  const s = snStat(it);
  const n = s.ok + s.extra;
  return !uncounted(it) && n && it.counted_qty !== n
    ? `Cột Thực tế đang là ${fmtNum(it.counted_qty)} (gõ tay), khác số serial đã thấy (${fmtNum(n)}): app không tự đổi, sửa tay nếu cần.`
    : "";
}

// ---------------- Hộp serial của 1 mã ----------------
function openSn(id) {
  if (!S.byId.has(id)) return;
  S.snItem = id;
  snMsg("", "");
  $("kk-sn-input").value = "";
  openModal($("kk-sn-modal"));
  renderSnModal();
  if (isOpen()) $("kk-sn-input").focus();
}
function snMsg(cls, text) {
  const el = $("kk-sn-msg");
  el.className = `kk-sn-msg${cls ? ` ${cls}` : ""}`;
  el.textContent = text;
}
function renderSnModal() {
  const m = $("kk-sn-modal");
  if (m.hidden || !S.snItem) return;
  const it = S.byId.get(S.snItem);
  if (!it) return closeModal(m);
  const open = isOpen();
  const s = snStat(it);
  $("kk-sn-title").textContent = `${it.sku} · ${it.name}`;
  $("kk-sn-sub").innerHTML = [
    `Trong kho trên app: <b>${fmtNum(s.total)}</b> serial`,
    `Đã thấy: <b class="kk-green">${fmtNum(s.ok)}</b>`,
    s.wait ? `Chưa thấy: <b>${fmtNum(s.wait)}</b>` : "",
    s.missing ? `Không thấy: <b class="kk-red">${fmtNum(s.missing)}</b>` : "",
    s.extra ? `Lạ: <b class="kk-orange">${fmtNum(s.extra)}</b>` : "",
    `Thực tế: <b>${uncounted(it) ? "chưa đếm" : fmtNum(it.counted_qty)}</b>`,
  ]
    .filter(Boolean)
    .join(" · ");
  $("kk-sn-scan-wrap").hidden = !open;
  const rank = (x) => (x.state === "found" ? (x.on_app ? 3 : 0) : x.state === "missing" ? 1 : 2);
  const list = [...snList(it)].sort((a, b) => rank(a) - rank(b));
  $("kk-sn-list").innerHTML = list.length
    ? list
        .map((x) => {
          const code = `<span class="kk-sn-code">${e(x.serial)}</span>`;
          const done = appliedText(x);
          if (x.state === "found" && !x.on_app) {
            return `<li class="kk-sn-row extra"><i class="fa-solid fa-triangle-exclamation"></i>${code}
              <small>lạ: ${e(appText(x, it))}${done ? ` · ${e(done)}` : ""}</small>
              ${open ? `<button type="button" class="kk-x" data-kk-sn-untick="${e(x.serial)}" title="Bỏ (quét nhầm)"><i class="fa-solid fa-xmark"></i></button>` : ""}</li>`;
          }
          if (x.state === "missing") {
            return `<li class="kk-sn-row missing"><i class="fa-solid fa-circle-xmark"></i>${code}<small>không thấy${done ? ` · ${e(done)}` : ""}</small></li>`;
          }
          const on = x.state === "found";
          return `<li class="kk-sn-row ${on ? "ok" : "wait"}"><label><input type="checkbox" data-kk-sn-tick="${e(x.serial)}"${on ? " checked" : ""}${open ? "" : " disabled"} />
            ${code}<small>${on ? "đã thấy" : "chưa thấy"}</small></label></li>`;
        })
        .join("")
    : `<li class="kk-sn-empty">Mã này không có serial nào trong kho trên app.${open ? " Quét serial thấy được để thêm (tính là serial lạ)." : ""}</li>`;
  const note = manualNote(it);
  $("kk-sn-hint").innerHTML = open
    ? `<i class="fa-solid fa-circle-info"></i> Tích serial thấy được, hoặc quét bằng máy quét. Cột Thực tế tự theo số serial đã thấy (nếu chưa gõ tay số khác).
      Serial lạ (đã bán, của mã khác, chưa có trên app) tính thừa cho mã này. Lúc chốt, serial chưa thấy ghi là "không thấy".${note ? `<br><b class="kk-orange">${e(note)}</b>` : ""}`
    : `<i class="fa-solid fa-lock"></i> Phiếu đã chốt. Cân bằng kho: serial không thấy đánh dấu mất, serial lạ chưa có trên app được thêm vào kho;
      serial lạ đã có trên app (đã bán, mã khác) giữ nguyên, kiểm tra tay.`;
}
async function snScan(serials, found = true) {
  const it = S.byId.get(S.snItem);
  if (!it) return;
  try {
    const r = await runScan(serials, { itemId: it.id, found });
    const x = r.results?.[0];
    if (!x) return;
    let { cls, text } = scanText(x);
    if (x.result === "found" && x.item_id !== it.id) {
      cls = "warn";
      text = `${x.serial}: là serial của mã ${x.sku}, đã tính cho mã đó.`;
    }
    const now = S.byId.get(it.id);
    const note = now ? manualNote(now) : "";
    snMsg(cls, note && x.item_id === it.id ? `${text}. ${note}` : text);
  } catch (err) {
    snMsg("bad", err.message);
    renderSnModal();
  }
}

// ---------------- Quét serial cả phiếu ----------------
const SCAN = { n: 0, found: 0, extra: 0, already: 0, unknown: 0 };
async function openScan() {
  if (!isOpen()) return;
  Object.assign(SCAN, { n: 0, found: 0, extra: 0, already: 0, unknown: 0 });
  $("kk-scan-log").innerHTML = "";
  $("kk-scan-text").value = "";
  renderScanSum();
  openModal($("kk-scan-modal"));
  $("kk-scan-input").value = "";
  $("kk-scan-input").focus();
  try {
    const list = await productList();
    $("kk-sku-list").innerHTML = list.map((p) => `<option value="${e(p.sku)}">${e(p.name)}</option>`).join("");
  } catch {}
}
function renderScanSum() {
  $("kk-scan-sum").innerHTML = SCAN.n
    ? [
        `Đã quét <b>${fmtNum(SCAN.n)}</b>`,
        `thấy <b class="kk-green">${fmtNum(SCAN.found)}</b>`,
        SCAN.extra ? `lạ <b class="kk-orange">${fmtNum(SCAN.extra)}</b>` : "",
        SCAN.already ? `quét trùng ${fmtNum(SCAN.already)}` : "",
        SCAN.unknown ? `không có trên app <b class="kk-red">${fmtNum(SCAN.unknown)}</b>` : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
}
const ICONS = { ok: "fa-circle-check", warn: "fa-triangle-exclamation", bad: "fa-circle-xmark", muted: "fa-minus" };
function logScan(cls, text, unknownSerial = null) {
  const ul = $("kk-scan-log");
  const li = document.createElement("li");
  li.className = cls;
  li.innerHTML = `<i class="fa-solid ${ICONS[cls] || ICONS.muted}"></i><div><span>${e(text)}</span>${
    unknownSerial
      ? `<form class="kk-scan-assign" data-serial="${e(unknownSerial)}">
          <input type="text" list="kk-sku-list" maxlength="100" placeholder="Mã SKU của hàng này..." autocomplete="off" spellcheck="false" />
          <button type="submit" class="qp-btn qp-btn-soft qp-btn-sm">Tính thừa cho mã này</button></form>`
      : ""
  }</div>`;
  ul.prepend(li);
  while (ul.children.length > 200) ul.lastElementChild.remove();
  return li;
}
async function scanGlobal(serials) {
  try {
    const r = await runScan(serials);
    for (const x of r.results || []) {
      SCAN.n++;
      if (x.result === "found") SCAN.found++;
      else if (x.result === "extra") SCAN.extra++;
      else if (x.result === "already") SCAN.already++;
      else if (x.result === "unknown") SCAN.unknown++;
      const t = scanText(x);
      logScan(t.cls, t.text, x.result === "unknown" ? x.serial : null);
    }
  } catch (err) {
    logScan("bad", err.message);
  }
  renderScanSum();
}
async function pasteScan() {
  const lines = [...new Set($("kk-scan-text").value.split(/[\r\n\t,;]+/).map((s) => s.trim()).filter(Boolean))];
  if (!lines.length) return;
  const btn = $("kk-scan-paste-ok");
  btn.disabled = true;
  try {
    for (let i = 0; i < lines.length; i += 2000) await scanGlobal(lines.slice(i, i + 2000));
    $("kk-scan-text").value = "";
  } finally {
    btn.disabled = false;
    $("kk-scan-input").focus();
  }
}
/** Serial không có trên app: người dùng chọn mã hàng -> tính là serial lạ (thừa) của mã đó */
async function assignUnknown(form) {
  const serial = form.dataset.serial;
  const sku = form.querySelector("input").value.trim();
  const btn = form.querySelector("button");
  if (!sku || btn.disabled || !S.count) return;
  btn.disabled = true;
  try {
    let it = S.count.items.find((x) => String(x.sku).toLowerCase() === sku.toLowerCase());
    if (!it) {
      const p = (await productList()).find((x) => String(x.sku).toLowerCase() === sku.toLowerCase());
      if (!p) throw new Error(`Không có mã ${sku} trên app`);
      let newId;
      try {
        newId = (await api.addItem(S.count.id, p.id)).item?.id;
      } catch (err) {
        if (!err.data?.item_id) throw err;
        newId = err.data.item_id;
      }
      await openCount(S.count.id, { soft: true });
      it = S.byId.get(newId);
      if (!it) throw new Error("Không thêm được mã vào phiếu, tải lại phiếu.");
    }
    const r = await runScan([serial], { itemId: it.id });
    const x = r.results?.[0];
    if (x?.result === "extra" || x?.result === "found") SCAN.unknown = Math.max(0, SCAN.unknown - 1);
    if (x?.result === "extra") SCAN.extra++;
    if (x?.result === "found") SCAN.found++;
    const t = x ? scanText(x) : { cls: "muted", text: serial };
    const li = form.closest("li");
    li.className = t.cls;
    li.innerHTML = `<i class="fa-solid ${ICONS[t.cls] || ICONS.muted}"></i><div><span>${e(t.text)}</span></div>`;
    renderScanSum();
  } catch (err) {
    showCustomAlert(err.message, "error");
    btn.disabled = false;
  }
}

// ================= CÂN BẰNG KHO =================
async function openBalance() {
  if (!S.count || isOpen()) return;
  await openCount(S.count.id, { soft: true }); // lấy tồn kho mới nhất
  if (!S.count || isOpen()) return;
  const rows = S.count.items.filter(balanceable);
  const done = S.count.items.filter((it) => it.adjusted_qty !== null).length;
  if (!rows.length) {
    return showCustomAlert(done ? "Các mã lệch đã cân bằng kho hết rồi." : "Không có mã nào lệch, không cần cân bằng kho.", "success");
  }
  const tr = rows
    .map((it) => {
      const b = balInfo(it);
      const s = snStat(it);
      const warns = [];
      const bad = b.next < 0;
      if (bad) warns.push(`<span class="kk-red">Tồn mới sẽ âm (đã bán / xuất sau lúc lấy số): sửa tay ở trang Sản phẩm.</span>`);
      if (b.diff && !s.checked && it.serial_stock > 0) {
        warns.push(`Mã có ${fmtNum(it.serial_stock)} serial trong kho nhưng chưa quét serial: tồn đổi, serial giữ nguyên (sửa serial tay).`);
      }
      if (s.checked) {
        const snAfter = it.serial_stock - b.lost.length + b.add.length;
        if (!bad && snAfter !== b.next) warns.push(`Sau khi cân bằng: tồn ${fmtNum(b.next)}, serial trong kho ${fmtNum(snAfter)} (lệch nhau, kiểm tra tay).`);
      }
      if (b.keep.length) warns.push(`Serial lạ đã có trên app giữ nguyên, kiểm tra tay: ${e(listShort(b.keep, 4))}`);
      const sn = [
        b.lost.length ? `<span class="kk-red" title="${e(b.lost.join(", "))}">mất ${fmtNum(b.lost.length)}</span>` : "",
        b.add.length ? `<span class="kk-green" title="${e(b.add.join(", "))}">thêm ${fmtNum(b.add.length)}</span>` : "",
        b.keep.length ? `<span title="${e(b.keep.join(", "))}">giữ ${fmtNum(b.keep.length)}</span>` : "",
      ].filter(Boolean);
      return `<tr class="${bad ? "is-bad" : ""}">
        <td><input type="checkbox" data-kk-bal="${it.id}"${bad ? " disabled" : " checked"} aria-label="Cân bằng ${e(it.sku)}" /></td>
        <td><span class="kk-sku">${e(it.sku)}</span></td>
        <td><div class="kk-name">${e(it.name)}</div>${warns.map((w) => `<small class="kk-bal-warn">${w}</small>`).join("")}</td>
        <td class="num">${b.diff ? `<span class="kk-pill ${b.diff < 0 ? "short" : "over"}">${signed(b.diff)}</span>` : `<span class="kk-dash">0</span>`}</td>
        <td class="num">${fmtNum(b.now)} → <b class="${bad ? "kk-red" : ""}">${fmtNum(b.next)}</b></td>
        <td>${sn.join(" · ") || `<span class="kk-dash">—</span>`}</td>
      </tr>`;
    })
    .join("");
  $("kk-bal-body").innerHTML = `
    <p class="kk-hint"><i class="fa-solid fa-circle-info"></i> Tồn mới = tồn hiện tại trên app + lệch, nên hàng bán / nhập sau lúc lấy số vẫn giữ.
      Thẻ kho ghi loại "Kiểm kê" kèm mã phiếu ${e(S.count.code)}. Hoàn tác được: menu <b>⋯</b> &gt; "Hoàn tác cân bằng kho".</p>
    ${done ? `<p class="kk-muted">${fmtNum(done)} mã đã cân bằng trước đó.</p>` : ""}
    <div class="kk-bal-wrap"><table class="kk-bal-table">
      <thead><tr><th><input type="checkbox" id="kk-bal-all" checked aria-label="Chọn tất cả" /></th><th>Mã SKU</th><th>Tên sản phẩm</th>
        <th class="num">Lệch</th><th class="num">Tồn trên app</th><th>Serial</th></tr></thead>
      <tbody>${tr}</tbody></table></div>`;
  updateBalOk();
  openModal($("kk-bal-modal"));
}
function updateBalOk() {
  const boxes = [...$("kk-bal-body").querySelectorAll("[data-kk-bal]:not(:disabled)")];
  const n = boxes.filter((b) => b.checked).length;
  const all = $("kk-bal-all");
  if (all) {
    all.checked = n > 0 && n === boxes.length;
    all.indeterminate = n > 0 && n < boxes.length;
    all.disabled = !boxes.length;
  }
  $("kk-bal-ok").disabled = !n;
  $("kk-bal-ok").innerHTML = `<i class="fa-solid fa-scale-balanced"></i> Cân bằng ${fmtNum(n)} mã`;
}
async function confirmBalance() {
  const btn = $("kk-bal-ok");
  const ids = [...$("kk-bal-body").querySelectorAll("[data-kk-bal]:checked:not(:disabled)")].map((b) => Number(b.dataset.kkBal));
  if (!ids.length || btn.disabled || !S.count) return;
  btn.disabled = true;
  try {
    const r = await api.balanceCount(S.count.id, ids);
    closeModal($("kk-bal-modal"));
    await openCount(S.count.id, { soft: true });
    const parts = [`Đã cân bằng kho ${fmtNum(r.balanced)} mã (sửa tồn ${fmtNum(r.stock_changed)} mã)`];
    if (r.serial_lost) parts.push(`${fmtNum(r.serial_lost)} serial đánh dấu mất`);
    if (r.serial_added) parts.push(`thêm ${fmtNum(r.serial_added)} serial vào kho`);
    if (r.serial_kept) parts.push(`${fmtNum(r.serial_kept)} serial giữ nguyên (kiểm tra tay)`);
    showCustomAlert(`${parts.join(", ")}.`, "success", "Đã cân bằng kho");
  } catch (err) {
    showCustomAlert(err.message, "error", "Chưa cân bằng được");
    btn.disabled = false;
  }
}
async function unbalance() {
  closeMenu();
  const c = S.count;
  if (!c?.balanced_at) return;
  const n = c.items.filter((it) => it.adjusted_qty !== null).length;
  const ok = await showConfirm({
    title: "Hoàn tác cân bằng kho?",
    message:
      `${c.code} · ${c.title}\n` +
      `Tồn kho của ${fmtNum(n)} mã trở về như trước khi cân bằng (thẻ kho ghi thêm dòng "Kiểm kê" ngược lại). ` +
      `Serial đã đánh dấu mất trở về trong kho, serial đã thêm bị bỏ.\nHàng bán / nhập sau lúc cân bằng vẫn giữ.`,
    confirmText: "Hoàn tác",
    cancelText: "Thôi",
    type: "warning",
  });
  if (!ok) return;
  try {
    const r = await api.unbalanceCount(c.id);
    await openCount(c.id, { soft: true });
    showCustomAlert(
      `Đã hoàn tác cân bằng kho ${fmtNum(r.reverted)} mã${r.serial_kept ? `. ${fmtNum(r.serial_kept)} serial đã đổi sau đó (đã bán...) giữ nguyên` : ""}.`,
      "success",
      "Đã hoàn tác",
    );
  } catch (err) {
    showCustomAlert(err.message, "error", "Chưa hoàn tác được");
    openCount(c.id, { soft: true });
  }
}

// ================= IN / EXCEL =================
let storeCache = null;
async function store() {
  if (!storeCache) {
    const s = await getSettings();
    storeCache = s && !s.error ? s : {};
  }
  return storeCache;
}

const PRINT_CSS = `
  body { font-size: 12px; }
  .hd { display: flex; justify-content: space-between; gap: 12px; border-bottom: 2px solid #111; padding-bottom: 6px; }
  .hd .store { font-size: 15px; text-transform: uppercase; }
  .hd .right { text-align: right; white-space: nowrap; }
  .muted { color: #555; }
  h1 { text-align: center; font-size: 19px; margin: 12px 0 2px; letter-spacing: .5px; }
  .sub { text-align: center; color: #333; margin-bottom: 10px; }
  .fill { display: flex; gap: 24px; margin: 6px 0 10px; }
  .fill span { flex: 1; border-bottom: 1px dotted #555; padding-bottom: 2px; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  th { font-size: 11.5px; }
  td.c, th.c { text-align: center; }
  td.n, th.n { text-align: right; white-space: nowrap; }
  td.sku { white-space: nowrap; font-family: Consolas, monospace; font-size: 11.5px; }
  td.box { width: 72px; }
  td.notecol { width: 22%; }
  tr.grp td { background: #eef2f7; font-weight: 700; }
  h2 { font-size: 14px; margin: 14px 0 6px; }
  .sum td { text-align: center; }
  .sum b { font-size: 15px; }
  .short { color: #b91c1c; font-weight: 700; }
  .over { color: #b45309; font-weight: 700; }
  .ok { padding: 8px 10px; border: 1px solid #16a34a; color: #166534; background: #f0fdf4; }
  .warn { padding: 6px 10px; border: 1px solid #d97706; color: #92400e; background: #fffbeb; margin-bottom: 8px; }
  .sign { display: flex; justify-content: space-around; margin-top: 26px; text-align: center; page-break-inside: avoid; }
  .sign div { min-width: 200px; } .sign small { color: #555; }
  .sign .space { height: 64px; }
`;

function headHtml(st, title, c) {
  const contact = [st.address, st.phoneSales ? `ĐT: ${st.phoneSales}` : ""].filter(Boolean).join(" · ");
  return `<div class="hd">
      <div><b class="store">${e(st.name || "")}</b>${contact ? `<div class="muted">${e(contact)}</div>` : ""}</div>
      <div class="right">Mã phiếu: <b>${e(c.code)}</b><br><span class="muted">In lúc ${fmtTime(new Date())}</span></div>
    </div>
    <h1>${e(title)}</h1>
    <div class="sub">${e(c.title)} · Số trên app lấy lúc ${fmtTime(c.snapshot_at)} · ${e(scopeText(c))}</div>`;
}
const signHtml = (a, b) =>
  `<div class="sign"><div><b>${a}</b><br><small>(Ký, ghi rõ họ tên)</small><div class="space"></div></div>
    <div><b>${b}</b><br><small>(Ký, ghi rõ họ tên)</small><div class="space"></div></div></div>`;

function groupByCat(items) {
  const out = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (last && last[0] === it.category) last[1].push(it);
    else out.push([it.category, [it]]);
  }
  return out;
}

async function printSheet() {
  const c = S.count;
  if (!c.items.length) return showCustomAlert("Phiếu chưa có mã nào.", "warning");
  const withApp = $("kk-with-app").checked;
  const st = await store();
  const cols = withApp ? 6 : 5;
  let no = 0;
  const body = groupByCat(c.items)
    .map(
      ([cat, list]) =>
        `<tr class="grp"><td colspan="${cols}">${e(catName(cat))} (${list.length} mã)</td></tr>` +
        list
          .map(
            (it) => `<tr><td class="c">${++no}</td><td class="sku">${e(it.sku)}</td>
              <td>${e(it.name)}${it.brand ? ` <span class="muted">· ${e(it.brand)}</span>` : ""}</td>
              ${withApp ? `<td class="n">${fmtNum(it.system_qty)}</td>` : ""}<td class="box"></td><td class="notecol"></td></tr>`,
          )
          .join(""),
    )
    .join("");
  const html = `${headHtml(st, "PHIẾU KIỂM KÊ KHO", c)}
    <div class="fill"><span>Ngày đếm:</span><span>Người đếm:</span></div>
    <table><thead><tr><th class="c">STT</th><th>Mã SKU</th><th>Tên sản phẩm</th>${withApp ? `<th class="n">Trên app</th>` : ""}
      <th>Thực tế</th><th>Ghi chú</th></tr></thead><tbody>${body}</tbody></table>
    ${signHtml("Người kiểm kê", "Người đối chiếu")}`;
  printHtml(`Phiếu kiểm kê ${c.code}`, html, { size: "A4 portrait", css: PRINT_CSS });
}

function laterNote(it) {
  const rest = restLater(it);
  return [
    adjOf(it) && statusOf(it) !== "settled" ? `Lệch lúc đếm ${signed(rawDiff(it))}, ${settleText(it)}` : "",
    rest ? `Sau lúc lấy số: ${laterText(rest)} (nếu đếm sau đó thì số đúng là ${fmtNum(it.system_qty + it.later_change)})` : "",
  ]
    .filter(Boolean)
    .join(". ");
}

/** Ghi chú 1 dòng trong báo cáo: ghi chú tay, coi là 0, đơn bù / sau đó, đã cân bằng kho */
const itemNote = (it) =>
  [
    it.note,
    it.auto_zero ? "Chưa nhập số, lúc chốt coi là 0" : "",
    laterNote(it),
    it.adjusted_qty !== null && it.adjusted_qty !== undefined ? adjustedText(it).replace(/^đ/, "Đ") : "",
  ]
    .filter(Boolean)
    .join(". ");

/** Serial không thấy / serial lạ của cả phiếu: [{ it, x }] */
function snIssues() {
  const missing = [];
  const extra = [];
  for (const it of S.count.items) {
    for (const x of snList(it)) {
      if (x.state === "missing") missing.push({ it, x });
      else if (x.state === "found" && !x.on_app) extra.push({ it, x });
    }
  }
  return { missing, extra };
}

async function printReport() {
  const c = S.count;
  const s = summarize(c.items);
  const cost = costVisible();
  const st = await store();
  const sn = snIssues();
  const snTable = (title, desc, list, col, val) =>
    list.length
      ? `<h2>${title} (${fmtNum(list.length)})</h2><p class="muted">${desc}</p>
        <table><thead><tr><th class="c">STT</th><th>Mã SKU</th><th>Tên sản phẩm</th><th>Serial</th><th>${col}</th></tr></thead><tbody>${list
          .map(({ it, x }, i) => `<tr><td class="c">${i + 1}</td><td class="sku">${e(it.sku)}</td><td>${e(it.name)}</td><td class="sku">${e(x.serial)}</td><td>${e(val(it, x))}</td></tr>`)
          .join("")}</tbody></table>`
      : "";
  const snHtml =
    snTable("Serial không thấy", "Serial đang trong kho trên app mà lúc đếm không thấy (chỉ tính mã đã quét serial).", sn.missing, "Ghi chú", (it, x) => appliedText(x)) +
    snTable("Serial lạ", "Serial quét thấy mà không nằm trong kho của mã đó trên app.", sn.extra, "Trên app", (it, x) =>
      [appText(x, it), appliedText(x)].filter(Boolean).join(". "),
    );
  const diffs = c.items.filter((it) => ["short", "over"].includes(statusOf(it)));
  const none = c.items.filter((it) => statusOf(it) === "none");
  const settled = c.items.filter((it) => statusOf(it) === "settled");
  const sumRow = `<table class="sum"><tr><th>Tổng số mã</th><th>Đã đếm</th><th>Khớp</th>${settled.length ? "<th>Đã bù đơn</th>" : ""}<th>Thiếu</th><th>Thừa</th><th>Chưa đếm</th>${cost ? "<th>Giá trị lệch (giá vốn)</th>" : ""}</tr>
    <tr><td><b>${fmtNum(s.total)}</b></td><td><b>${fmtNum(s.counted)}</b></td><td><b>${fmtNum(s.match)}</b></td>${settled.length ? `<td><b>${fmtNum(s.settled)}</b> mã</td>` : ""}
    <td><b class="short">${fmtNum(s.short)}</b> mã<br>${s.shortQty ? `(−${fmtNum(s.shortQty)} cái)` : ""}</td>
    <td><b class="over">${fmtNum(s.over)}</b> mã<br>${s.overQty ? `(+${fmtNum(s.overQty)} cái)` : ""}</td>
    <td><b>${fmtNum(s.none)}</b></td>${cost ? `<td><b>${signedMoney(s.overVal - s.shortVal)}</b></td>` : ""}</tr></table>`;
  const diffTable = diffs.length
    ? `<table><thead><tr><th class="c">STT</th><th>Mã SKU</th><th>Tên sản phẩm</th><th class="n">Trên app</th><th class="n">Thực tế</th><th class="n">Lệch</th>
        ${cost ? `<th class="n">Giá trị lệch</th>` : ""}<th>Ghi chú</th></tr></thead><tbody>${diffs
        .map((it, i) => {
          const d = diffOf(it);
          const note = itemNote(it);
          return `<tr><td class="c">${i + 1}</td><td class="sku">${e(it.sku)}</td><td>${e(it.name)}</td><td class="n">${fmtNum(it.system_qty)}</td>
            <td class="n">${fmtNum(it.counted_qty)}</td><td class="n ${d < 0 ? "short" : "over"}">${signed(d)}</td>
            ${cost ? `<td class="n">${signedMoney(d * it.cost_price)}</td>` : ""}<td>${e(note)}</td></tr>`;
        })
        .join("")}</tbody></table>`
    : `<p class="ok">Không có mã nào lệch: số đếm thực tế khớp với số trên app${settled.length ? " (sau khi tính các đơn bù)" : ""}.</p>`;
  const settledTable = settled.length
    ? `<h2>Đã bù đơn (${fmtNum(settled.length)} mã)</h2>
      <p class="muted">Lệch lúc đếm, sau đó đã làm đơn bù (hàng đã xuất / nhập trước lúc đếm mà quên lên đơn) nên giờ khớp.</p>
      <table><thead><tr><th class="c">STT</th><th>Mã SKU</th><th>Tên sản phẩm</th><th class="n">Trên app</th><th class="n">Thực tế</th><th class="n">Lệch lúc đếm</th>
        <th class="n">Đơn bù</th><th>Ghi chú</th></tr></thead><tbody>${settled
        .map((it, i) => {
          const d = rawDiff(it);
          return `<tr><td class="c">${i + 1}</td><td class="sku">${e(it.sku)}</td><td>${e(it.name)}</td><td class="n">${fmtNum(it.system_qty)}</td>
            <td class="n">${fmtNum(it.counted_qty)}</td><td class="n ${d < 0 ? "short" : "over"}">${signed(d)}</td><td class="n">${signed(adjOf(it))}</td>
            <td>${e(itemNote(it))}</td></tr>`;
        })
        .join("")}</tbody></table>`
    : "";
  const noneTable = none.length
    ? `<h2>Chưa đếm (${fmtNum(none.length)} mã)</h2><table><thead><tr><th class="c">STT</th><th>Mã SKU</th><th>Tên sản phẩm</th><th class="n">Trên app</th><th>Ghi chú</th></tr></thead>
        <tbody>${none.map((it, i) => `<tr><td class="c">${i + 1}</td><td class="sku">${e(it.sku)}</td><td>${e(it.name)}</td><td class="n">${fmtNum(it.system_qty)}</td><td>${e(it.note)}</td></tr>`).join("")}</tbody></table>`
    : "";
  const html = `${headHtml(st, "BÁO CÁO KIỂM KÊ KHO", c)}
    ${c.status === "OPEN"
      ? `<div class="warn">Phiếu chưa chốt: số liệu có thể còn thay đổi.</div>`
      : `<div class="sub">Chốt lúc ${fmtTime(c.done_at)}${c.balanced_at ? ` · Đã cân bằng kho lúc ${fmtTime(c.balanced_at)}` : " · Chưa cân bằng kho (tồn kho trên app chưa sửa)"}</div>`}
    ${sumRow}
    <h2>Hàng lệch (${fmtNum(diffs.length)} mã)</h2>${diffTable}
    ${settledTable}
    ${noneTable}
    ${snHtml}
    ${signHtml("Người kiểm kê", "Người duyệt")}`;
  printHtml(`Báo cáo kiểm kê ${c.code}`, html, { size: "A4 portrait", css: PRINT_CSS });
}

function saveWorkbook(rows, sheet, file, widths, textCols = []) {
  if (typeof XLSX === "undefined") throw new Error("Chưa tải được thư viện Excel");
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = widths.map((wch) => ({ wch }));
  // Mã SKU luôn là chữ (mã kiểu 00123 không bị Excel đổi thành số)
  for (const { col, from } of textCols) {
    for (let r = from; r < rows.length; r++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c: col })];
      if (cell && cell.v !== undefined && cell.v !== "") Object.assign(cell, { t: "s", v: String(cell.v), z: "@" });
    }
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheet);
  XLSX.writeFile(wb, file);
}

function exportSheet() {
  const c = S.count;
  if (!c.items.length) return showCustomAlert("Phiếu chưa có mã nào.", "warning");
  const withApp = $("kk-with-app").checked;
  const head = ["STT", "Mã SKU", "Tên sản phẩm", "Loại", "Hãng", ...(withApp ? ["Trên app"] : []), "Thực tế", "Ghi chú"];
  const rows = [
    [`PHIẾU KIỂM KÊ KHO: ${c.title}`],
    [`Mã phiếu: ${c.code}`, null, `Số trên app lấy lúc: ${fmtTime(c.snapshot_at)}`],
    [`Ghi số đếm được vào cột "Thực tế" (để trống = chưa đếm). Xong vào app: Kiểm kê kho > mở phiếu > Nhập Excel đã điền. Không sửa cột Mã SKU.`],
    [],
    head,
    ...c.items.map((it, i) => [
      i + 1, it.sku, it.name, catName(it.category), it.brand || null,
      ...(withApp ? [it.system_qty] : []), it.counted_qty ?? null, it.note || null,
    ]),
  ];
  try {
    saveWorkbook(rows, "KiemKe", `Kiem_ke_${c.code}.xlsx`, [6, 18, 50, 16, 14, ...(withApp ? [10] : []), 10, 32], [{ col: 1, from: 5 }]);
  } catch (err) {
    showCustomAlert(`Không xuất được file Excel: ${err.message}`, "error");
  }
}

function exportReport() {
  const c = S.count;
  const s = summarize(c.items);
  const cost = costVisible();
  const diffs = c.items.filter((it) => ["short", "over"].includes(statusOf(it)));
  const none = c.items.filter((it) => statusOf(it) === "none");
  const settled = c.items.filter((it) => statusOf(it) === "settled");
  const rows = [
    [`BÁO CÁO KIỂM KÊ KHO: ${c.title}`],
    [
      `Mã phiếu: ${c.code}`, null, `Số trên app lấy lúc: ${fmtTime(c.snapshot_at)}`, null,
      c.status === "DONE" ? `Chốt lúc: ${fmtTime(c.done_at)}` : "Phiếu chưa chốt",
      ...(c.balanced_at ? [null, `Cân bằng kho lúc: ${fmtTime(c.balanced_at)}`] : []),
    ],
    [],
    ["Tổng số mã", s.total],
    ["Đã đếm", s.counted],
    ["Khớp", s.match],
    ...(settled.length ? [["Đã bù đơn (khớp sau khi tính đơn bù)", s.settled]] : []),
    ["Thiếu (mã)", s.short, "Thiếu (cái)", s.shortQty],
    ["Thừa (mã)", s.over, "Thừa (cái)", s.overQty],
    ["Chưa đếm", s.none],
    ...(cost ? [["Giá trị lệch (giá vốn)", s.overVal - s.shortVal]] : []),
    [],
    [`HÀNG LỆCH (${diffs.length} mã)`],
  ];
  const headRow = rows.length;
  rows.push(["STT", "Mã SKU", "Tên sản phẩm", "Loại", "Trên app", "Thực tế", "Lệch", ...(cost ? ["Giá trị lệch"] : []), "Ghi chú"]);
  diffs.forEach((it, i) => {
    const d = diffOf(it);
    rows.push([
      i + 1, it.sku, it.name, catName(it.category), it.system_qty, it.counted_qty, d,
      ...(cost ? [d * it.cost_price] : []), itemNote(it) || null,
    ]);
  });
  if (!diffs.length) rows.push(["Không có mã nào lệch"]);
  if (settled.length) {
    rows.push([], [`ĐÃ BÙ ĐƠN (${settled.length} mã): lệch lúc đếm, đã làm đơn bù nên giờ khớp`],
      ["STT", "Mã SKU", "Tên sản phẩm", "Loại", "Trên app", "Thực tế", "Lệch lúc đếm", "Đơn bù", "Ghi chú"]);
    settled.forEach((it, i) => rows.push([
      i + 1, it.sku, it.name, catName(it.category), it.system_qty, it.counted_qty, rawDiff(it), adjOf(it),
      itemNote(it) || null,
    ]));
  }
  if (none.length) {
    rows.push([], [`CHƯA ĐẾM (${none.length} mã)`], ["STT", "Mã SKU", "Tên sản phẩm", "Loại", "Trên app", null, null, ...(cost ? [null] : []), "Ghi chú"]);
    none.forEach((it, i) => rows.push([i + 1, it.sku, it.name, catName(it.category), it.system_qty, null, null, ...(cost ? [null] : []), it.note || null]));
  }
  const sn = snIssues();
  if (sn.missing.length) {
    rows.push([], [`SERIAL KHÔNG THẤY (${sn.missing.length}): đang trong kho trên app mà lúc đếm không thấy`], ["STT", "Mã SKU", "Tên sản phẩm", "Serial", "Ghi chú"]);
    sn.missing.forEach(({ it, x }, i) => rows.push([i + 1, it.sku, it.name, x.serial, appliedText(x) || null]));
  }
  if (sn.extra.length) {
    rows.push([], [`SERIAL LẠ (${sn.extra.length}): quét thấy mà không nằm trong kho của mã đó trên app`], ["STT", "Mã SKU", "Tên sản phẩm", "Serial", "Trên app"]);
    sn.extra.forEach(({ it, x }, i) => rows.push([i + 1, it.sku, it.name, x.serial, [appText(x, it), appliedText(x)].filter(Boolean).join(". ")]));
  }
  try {
    saveWorkbook(rows, "BaoCao", `Bao_cao_kiem_ke_${c.code}.xlsx`, [8, 18, 50, 16, 10, 10, 8, ...(cost ? [14] : []), 50], [{ col: 1, from: headRow + 1 }]);
  } catch (err) {
    showCustomAlert(`Không xuất được file Excel: ${err.message}`, "error");
  }
}

// ---------------- Nhập file Excel đã điền ----------------
const norm = (v) => fold(String(v ?? "")).replace(/\s+/g, " ").trim();

function findSheet(wb) {
  const names = [...wb.SheetNames].sort((a, b) => (b === "KiemKe") - (a === "KiemKe"));
  for (const name of names) {
    const ws = wb.Sheets[name];
    if (!ws?.["!ref"]) continue;
    const start = XLSX.utils.decode_range(ws["!ref"]).s.r;
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
    for (let h = 0; h < Math.min(rows.length, 40); h++) {
      const cols = (rows[h] || []).map(norm);
      const cSku = cols.findIndex((v) => ["ma sku", "sku", "ma hang", "ma san pham"].includes(v));
      const cQty = cols.findIndex((v) => v.startsWith("thuc te") || v === "so dem" || v === "so luong thuc te");
      if (cSku < 0 || cQty < 0) continue;
      return { sheet: name, start, header: h, rows, cSku, cQty, cNote: cols.findIndex((v) => v.startsWith("ghi chu")) };
    }
  }
  return null;
}

function readEntries(f) {
  const bySku = new Map();
  const invalid = [];
  const dupes = new Set();
  let blank = 0;
  for (let i = f.header + 1; i < f.rows.length; i++) {
    const r = f.rows[i] || [];
    const sku = String(r[f.cSku] ?? "").trim();
    if (!sku) continue;
    const row = f.start + i + 1; // số dòng trong Excel
    const raw = r[f.cQty];
    const note = f.cNote >= 0 ? String(r[f.cNote] ?? "").trim() : "";
    let counted;
    if (raw === null || raw === undefined || String(raw).trim() === "") counted = undefined;
    else if (typeof raw === "number") counted = Number.isInteger(raw) && raw >= 0 && raw <= MAX_QTY ? raw : NaN;
    else {
      const t = String(raw).trim();
      counted = /^\d+$/.test(t) && Number(t) <= MAX_QTY ? Number(t) : NaN;
    }
    if (Number.isNaN(counted)) {
      invalid.push({ row, sku, value: String(raw) });
      continue;
    }
    if (counted === undefined && !note) {
      blank++;
      continue;
    }
    const key = sku.toLowerCase();
    if (bySku.has(key)) dupes.add(sku);
    const entry = { row, sku };
    if (counted !== undefined) entry.counted = counted;
    if (note) entry.note = note;
    bySku.set(key, entry); // mã lặp: lấy dòng cuối
  }
  return { entries: [...bySku.values()], invalid, blank, dupes: [...dupes] };
}

const listShort = (arr, n = 8) => (arr.length > n ? `${arr.slice(0, n).join(", ")}... (tổng ${arr.length})` : arr.join(", "));
let importData = null;

async function readImportFile(file) {
  if (!file || !S.count) return;
  if (typeof XLSX === "undefined") return showCustomAlert("Chưa tải được thư viện Excel", "error");
  let wb;
  try {
    wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  } catch (err) {
    return showCustomAlert(`Không đọc được file Excel: ${err.message}`, "error");
  }
  const f = findSheet(wb);
  if (!f) {
    return showCustomAlert('Không thấy cột "Mã SKU" và "Thực tế" trong file. Dùng file xuất từ nút "Xuất Excel" của phiếu này.', "error", "File không đúng mẫu");
  }
  const { entries, invalid, blank, dupes } = readEntries(f);
  const itemBySku = new Map(S.count.items.map((it) => [String(it.sku).toLowerCase(), it]));
  const prodBySku = new Map((await productList()).map((p) => [String(p.sku).toLowerCase(), p]));
  const toAdd = [];
  const unknown = [];
  const overwrite = [];
  let inCount = 0;
  for (const en of entries) {
    const it = itemBySku.get(en.sku.toLowerCase());
    if (it) {
      inCount++;
      if (en.counted !== undefined && it.counted_qty !== null && it.counted_qty !== en.counted) overwrite.push(`${it.sku}: ${it.counted_qty} → ${en.counted}`);
    } else if (prodBySku.has(en.sku.toLowerCase())) toAdd.push(en.sku);
    else unknown.push(en.sku);
  }
  const send = entries.filter((en) => !unknown.includes(en.sku));
  importData = { send, unknown };
  const li = (cls, icon, html) => `<li class="${cls}"><i class="fa-solid ${icon}"></i><div>${html}</div></li>`;
  $("kk-imp-body").innerHTML = `
    <p class="kk-imp-file"><i class="fa-solid fa-file-excel"></i> <b>${e(file.name)}</b> · trang tính <b>${e(f.sheet)}</b></p>
    <ul class="kk-imp-list">
      ${li(send.length ? "ok" : "err", send.length ? "fa-circle-check" : "fa-circle-xmark", send.length ? `<b>${fmtNum(send.length)}</b> mã có số thực tế / ghi chú sẽ được nhập vào phiếu.` : "Không có dòng nào có số thực tế để nhập.")}
      ${overwrite.length ? li("warn", "fa-pen-to-square", `<b>${fmtNum(overwrite.length)}</b> mã đã có số trong app sẽ đổi theo file: ${e(listShort(overwrite, 5))}`) : ""}
      ${toAdd.length ? li("info", "fa-plus", `<b>${fmtNum(toAdd.length)}</b> mã có trên app nhưng chưa có trong phiếu sẽ được thêm vào phiếu: ${e(listShort(toAdd))}`) : ""}
      ${unknown.length ? li("err", "fa-ban", `<b>${fmtNum(unknown.length)}</b> mã không có trên app, bỏ qua: ${e(listShort(unknown))}`) : ""}
      ${invalid.length ? li("err", "fa-triangle-exclamation", `<b>${fmtNum(invalid.length)}</b> dòng số thực tế không hợp lệ (phải là số nguyên từ 0), bỏ qua: ${e(listShort(invalid.map((x) => `dòng ${x.row} (${x.sku}: ${x.value})`), 5))}`) : ""}
      ${dupes.length ? li("warn", "fa-clone", `Mã bị lặp trong file, lấy dòng cuối: ${e(listShort(dupes))}`) : ""}
      ${blank ? li("muted", "fa-minus", `${fmtNum(blank)} dòng để trống cột Thực tế: giữ nguyên trong app.`) : ""}
      ${inCount < S.count.items.length ? li("muted", "fa-circle-info", `Phiếu có ${fmtNum(S.count.items.length)} mã, file có số cho ${fmtNum(inCount)} mã trong phiếu.`) : ""}
    </ul>`;
  $("kk-imp-ok").disabled = !send.length;
  $("kk-imp-ok").innerHTML = `<i class="fa-solid fa-check"></i> Nhập ${fmtNum(send.length)} mã`;
  openModal($("kk-imp-modal"));
  $("kk-imp-ok").focus();
}

async function confirmImport() {
  const btn = $("kk-imp-ok");
  if (!importData?.send.length || btn.disabled) return;
  btn.disabled = true;
  try {
    await drainPending();
    const r = await api.saveItems(S.count.id, importData.send, { addMissing: true });
    closeModal($("kk-imp-modal"));
    await openCount(S.count.id);
    const skipped = [...new Set([...importData.unknown, ...(r.unknown || [])])];
    showCustomAlert(
      `Đã nhập số cho ${fmtNum(r.updated)} mã${r.added ? `, thêm ${fmtNum(r.added)} mã vào phiếu` : ""}${skipped.length ? `. Bỏ qua ${fmtNum(skipped.length)} mã không có trên app` : ""}.`,
      "success",
      "Đã nhập Excel",
    );
    importData = null;
  } catch (err) {
    showCustomAlert(err.message, "error", "Chưa nhập được");
  } finally {
    btn.disabled = false;
  }
}

// ================= HỘP THOẠI =================
function openModal(m) {
  S.modal = m;
  m.hidden = false;
  requestAnimationFrame(() => m.classList.add("show"));
}
function closeModal(m) {
  if (!m || m.hidden) return;
  m.classList.remove("show");
  m.hidden = true;
  if (S.modal === m) S.modal = null;
  m.dispatchEvent(new Event("kk-closed"));
}

/** Hộp chọn nhiều nút. Đóng (Esc / ×) = null */
function choose({ title, message, buttons }) {
  return new Promise((resolve) => {
    const m = $("kk-choice");
    $("kk-choice-h").textContent = title;
    $("kk-choice-msg").textContent = message;
    $("kk-choice-btns").innerHTML = buttons
      .map((b, i) => `<button type="button" class="qp-btn qp-btn-${b.kind || "ghost"}" data-kk-choice="${i}">${e(b.label)}</button>`)
      .join("");
    let value = null;
    const onClick = (ev) => {
      const b = ev.target.closest("[data-kk-choice]");
      if (!b) return;
      value = buttons[Number(b.dataset.kkChoice)].value;
      closeModal(m);
    };
    $("kk-choice-btns").addEventListener("click", onClick);
    m.addEventListener(
      "kk-closed",
      () => {
        $("kk-choice-btns").removeEventListener("click", onClick);
        resolve(value);
      },
      { once: true },
    );
    openModal(m);
    $("kk-choice-btns").querySelector("button")?.focus();
  });
}

function closeMenu() {
  $("kk-menu").hidden = true;
  $("kk-more").setAttribute("aria-expanded", "false");
}

// ================= MÁY KHÁC SỬA =================
/** Cập nhật phiếu đang xem theo dữ liệu mới, giữ ô đang gõ và các dòng đang lưu */
function applyRemote(c) {
  const sameRows = c.items.length === S.count.items.length && c.items.every((it, i) => it.id === S.count.items[i].id);
  const statusChanged = c.status !== S.count.status;
  if (!sameRows || statusChanged) {
    const act = document.activeElement;
    const focus =
      act?.dataset?.id && $("kk-items").contains(act) ? { id: act.dataset.id, cls: act.classList.contains("kk-qty") ? "kk-qty" : "kk-note-in", val: act.value } : null;
    for (const it of c.items) {
      const old = S.byId.get(it.id);
      if (old && S.pending.has(it.id)) Object.assign(it, { counted_qty: old.counted_qty, note: old.note }); // giữ số đang lưu
    }
    S.count = c;
    S.byId = new Map(c.items.map((it) => [it.id, it]));
    indexSerials();
    renderDetail();
    renderSnModal();
    if (statusChanged && c.status !== "OPEN") closeModal($("kk-scan-modal"));
    if (focus && !statusChanged) {
      const el = $("kk-items").querySelector(`.${focus.cls}[data-id="${focus.id}"]`);
      if (el) {
        el.value = focus.val;
        el.focus();
      }
    }
    return;
  }
  Object.assign(S.count, { ...c, items: S.count.items });
  indexSerials();
  for (const srv of c.items) {
    const it = S.byId.get(srv.id);
    const keep = S.pending.has(srv.id);
    Object.assign(it, srv, keep ? { counted_qty: it.counted_qty, note: it.note } : {});
    updateRow(it, { inputs: !keep });
  }
  renderHead();
  renderSummary();
  renderSnModal();
}

let remoteTimer = null;
function onRemote(p) {
  if (!S.ready || !p || p.client === CLIENT_ID) return;
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(() => {
    if (!pageActive()) return; // mở trang lúc nào thì nạp lại lúc đó
    if (S.view === "list") loadList();
    else if (S.count && S.count.id === p.id) {
      api
        .fetchCount(p.id)
        .then(applyRemote)
        .catch((err) => {
          if (err.status === 404) {
            showCustomAlert("Phiếu này vừa bị xóa trên máy khác.", "warning");
            S.count = null;
            loadList();
          }
        });
    }
  }, 500);
}

// ================= GẮN SỰ KIỆN =================
function bind() {
  const page = $("page-stockcount");

  // Danh sách
  $("kk-new").addEventListener("click", openNew);
  $("kk-counts").addEventListener("click", (ev) => {
    if (ev.target.closest("[data-kk-retry]")) return loadList();
    const tr = ev.target.closest("[data-kk-open]");
    if (tr) openCount(Number(tr.dataset.kkOpen));
  });
  $("kk-counts").addEventListener("keydown", (ev) => {
    const tr = ev.target.closest("[data-kk-open]");
    if (tr && (ev.key === "Enter" || ev.key === " ")) {
      ev.preventDefault();
      openCount(Number(tr.dataset.kkOpen));
    }
  });

  // Lập phiếu
  $("kk-new-form").addEventListener("submit", submitNew);
  $("kk-new-cats").addEventListener("change", updateNewSum);
  $("kk-new-instock").addEventListener("change", updateNewSum);
  $("kk-new-modal").addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-kk-cats]");
    if (t) {
      $("kk-new-cats").querySelectorAll("input[type=checkbox]").forEach((b) => (b.checked = t.dataset.kkCats === "all"));
      updateNewSum();
    }
    const g = ev.target.closest("[data-kk-goto]");
    if (g) {
      closeModal($("kk-new-modal"));
      openCount(Number(g.dataset.kkGoto));
    }
  });

  // Phiếu
  $("kk-back").addEventListener("click", () => {
    S.count = null;
    loadList();
  });
  $("kk-d-rename").addEventListener("click", startRename);
  $("kk-d-title").addEventListener("dblclick", startRename);
  $("kk-d-title-input").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      endRename(true);
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      endRename(false);
    }
  });
  $("kk-d-title-input").addEventListener("blur", () => endRename(true));

  $("kk-print").addEventListener("click", printSheet);
  $("kk-export").addEventListener("click", exportSheet);
  try {
    $("kk-with-app").checked = localStorage.getItem(WITH_APP_KEY) === "1";
  } catch {}
  $("kk-with-app").addEventListener("change", (ev) => {
    try {
      localStorage.setItem(WITH_APP_KEY, ev.target.checked ? "1" : "0");
    } catch {}
  });
  $("kk-import").addEventListener("click", () => isOpen() && $("kk-import-file").click());
  $("kk-import-file").addEventListener("change", (ev) => {
    const f = ev.target.files[0];
    ev.target.value = ""; // chọn lại cùng file vẫn đọc lại
    readImportFile(f);
  });
  $("kk-imp-ok").addEventListener("click", confirmImport);
  $("kk-report-print").addEventListener("click", printReport);
  $("kk-report-xlsx").addEventListener("click", exportReport);
  $("kk-finish").addEventListener("click", finish);
  $("kk-reopen").addEventListener("click", reopen);
  $("kk-more").addEventListener("click", (ev) => {
    ev.stopPropagation();
    const m = $("kk-menu");
    m.hidden = !m.hidden;
    $("kk-more").setAttribute("aria-expanded", String(!m.hidden));
  });
  document.addEventListener("click", (ev) => {
    if (!$("kk-menu").hidden && !ev.target.closest(".kk-more")) closeMenu();
    if (!$("kk-add-list").hidden && !ev.target.closest(".kk-add")) $("kk-add-list").hidden = true;
  });
  $("kk-resnap").addEventListener("click", resnap);
  $("kk-delete").addEventListener("click", removeCount);
  $("kk-unbalance").addEventListener("click", unbalance);

  // Cân bằng kho
  $("kk-balance").addEventListener("click", openBalance);
  $("kk-bal-ok").addEventListener("click", confirmBalance);
  $("kk-bal-body").addEventListener("change", (ev) => {
    if (ev.target.id === "kk-bal-all") {
      $("kk-bal-body").querySelectorAll("[data-kk-bal]:not(:disabled)").forEach((b) => (b.checked = ev.target.checked));
    }
    updateBalOk();
  });

  // Serial: hộp của 1 mã
  $("kk-sn-list").addEventListener("change", (ev) => {
    const b = ev.target.closest("[data-kk-sn-tick]");
    if (!b || !isOpen()) return;
    b.disabled = true;
    snScan([b.dataset.kkSnTick], b.checked);
  });
  $("kk-sn-list").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-kk-sn-untick]");
    if (!b || !isOpen()) return;
    b.disabled = true;
    snScan([b.dataset.kkSnUntick], false);
  });
  $("kk-sn-input").addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter") return;
    ev.preventDefault();
    const v = ev.target.value.trim();
    ev.target.value = "";
    if (v) snScan([v]);
  });

  // Serial: quét cả phiếu
  $("kk-scan").addEventListener("click", openScan);
  $("kk-scan-input").addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter") return;
    ev.preventDefault();
    const v = ev.target.value.trim();
    ev.target.value = "";
    if (v) scanGlobal([v]);
  });
  $("kk-scan-paste-ok").addEventListener("click", pasteScan);
  $("kk-scan-log").addEventListener("submit", (ev) => {
    const f = ev.target.closest(".kk-scan-assign");
    if (!f) return;
    ev.preventDefault();
    assignUnknown(f);
  });

  // Lọc
  $("kk-tiles").addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-kk-filter]");
    if (!t) return;
    S.status = S.status === t.dataset.kkFilter ? "all" : t.dataset.kkFilter;
    renderSummary();
    renderTable();
  });
  $("kk-seg").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-kk-status]");
    if (!b) return;
    S.status = b.dataset.kkStatus;
    renderSummary();
    renderTable();
  });
  $("kk-cat").addEventListener("change", (ev) => {
    S.cat = ev.target.value;
    renderTable();
  });
  let qTimer = null;
  $("kk-q").addEventListener("input", (ev) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => {
      S.q = ev.target.value;
      renderTable();
    }, 150);
  });
  $("kk-later").addEventListener("click", (ev) => ev.target.closest("[data-kk-resnap]") && resnap());

  // Gõ số thực tế / ghi chú
  const tb = $("kk-items");
  tb.addEventListener("input", (ev) => {
    const t = ev.target;
    if (!t.classList.contains("kk-qty")) return;
    const clean = t.value.replace(/\D/g, "");
    if (clean !== t.value) t.value = clean;
    t.classList.remove("is-invalid");
  });
  tb.addEventListener("change", (ev) => {
    if (ev.target.classList.contains("kk-qty")) commitQty(ev.target);
    else if (ev.target.classList.contains("kk-note-in")) commitNote(ev.target);
  });
  tb.addEventListener("keydown", (ev) => {
    const t = ev.target;
    const qty = t.classList.contains("kk-qty");
    if (!qty && !t.classList.contains("kk-note-in")) return;
    if (t.readOnly) return;
    const commit = () => (qty ? commitQty(t) : (commitNote(t), true));
    if (ev.key === "Enter" || ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      if (!commit()) return;
      moveFocus(t, ev.key === "ArrowUp" || (ev.key === "Enter" && ev.shiftKey) ? -1 : 1);
    } else if (ev.key === "Escape") {
      const it = S.byId.get(Number(t.dataset.id));
      if (!it) return;
      ev.preventDefault();
      ev.stopPropagation();
      t.value = qty ? it.counted_qty ?? "" : it.note || "";
      t.classList.remove("is-invalid");
    }
  });
  tb.addEventListener("focusin", (ev) => {
    if (ev.target.classList.contains("kk-qty") && !ev.target.readOnly) ev.target.select();
  });
  // Bấm chuột vào ô Thực tế: chọn sẵn cả số để gõ đè (Chrome đặt con trỏ sau lúc focus -> chọn lại khi nhả chuột).
  // Bấm lần nữa trong ô đang gõ thì đặt con trỏ như thường.
  let selectOnUp = null;
  tb.addEventListener("mousedown", (ev) => {
    const t = ev.target;
    selectOnUp = t.classList?.contains("kk-qty") && !t.readOnly && t !== document.activeElement ? t : null;
  });
  tb.addEventListener("mouseup", (ev) => {
    if (selectOnUp && ev.target === selectOnUp && document.activeElement === selectOnUp) {
      ev.preventDefault();
      selectOnUp.select();
    }
    selectOnUp = null;
  });
  tb.addEventListener("click", (ev) => {
    const d = ev.target.closest("[data-kk-del]");
    if (d) removeRow(Number(d.dataset.kkDel));
    const s = ev.target.closest("[data-kk-settle]");
    if (s) settle(Number(s.dataset.kkSettle), true);
    const u = ev.target.closest("[data-kk-unsettle]");
    if (u) settle(Number(u.dataset.kkUnsettle), false);
    const sn = ev.target.closest("[data-kk-sn]");
    if (sn) openSn(Number(sn.dataset.kkSn));
  });

  // Thêm mã
  let sTimer = null;
  $("kk-add").addEventListener("input", () => {
    clearTimeout(sTimer);
    sTimer = setTimeout(showSuggest, 120);
  });
  $("kk-add").addEventListener("focus", () => $("kk-add").value.trim() && showSuggest());
  $("kk-add").addEventListener("keydown", (ev) => {
    const ul = $("kk-add-list");
    if (ev.key === "Escape") {
      ul.hidden = true;
      return;
    }
    if (ul.hidden || !suggestItems.length) return;
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      suggestIdx = (suggestIdx + (ev.key === "ArrowDown" ? 1 : -1) + suggestItems.length) % suggestItems.length;
      ul.querySelectorAll("li").forEach((li, i) => li.classList.toggle("on", i === suggestIdx));
      ul.children[suggestIdx]?.scrollIntoView({ block: "nearest" });
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      pickSuggest(suggestIdx);
    }
  });
  $("kk-add-list").addEventListener("mousedown", (ev) => {
    const li = ev.target.closest("[data-kk-pick]");
    if (!li) return;
    ev.preventDefault();
    pickSuggest(Number(li.dataset.kkPick));
  });

  // Hộp thoại: nút đóng, bấm ra ngoài, Esc
  page.addEventListener("click", (ev) => {
    const m = ev.target.closest(".kk-modal");
    if (!m) return;
    if (ev.target === m || ev.target.closest("[data-kk-close]")) closeModal(m);
  });
  document.addEventListener(
    "keydown",
    (ev) => {
      if (ev.key === "Escape" && S.modal) {
        ev.preventDefault();
        ev.stopPropagation();
        closeModal(S.modal);
      }
    },
    true,
  );

  onSocketEvents({ "stock-counts:changed": onRemote });
}
