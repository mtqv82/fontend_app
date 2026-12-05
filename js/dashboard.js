// Trang Tổng quan: số liệu thật từ máy chủ (GET /api/dashboard).
// - Phần "Hôm nay" + "Cần chú ý": hiện trạng, không phụ thuộc kỳ báo cáo.
// - Phần "Báo cáo kinh doanh": theo kỳ chọn ở thanh lọc, so với kỳ liền trước cùng độ dài.
import { escapeHtml, escapeAttr, fmtMoney } from "./utils/utils.js";
import { printHtml } from "./utils/print.js";
import { fetchDashboard, getSettings } from "./api.js";
import { reprintInvoice } from "./invoice.js";
import { setLowStockLimit } from "./products/product-filter.js";

// Màu biểu đồ (bảng màu đã kiểm tra cho người mù màu): doanh thu = xanh dương, lợi nhuận = cam
const C = {
  rev: "#257de0",
  revHover: "#1b64be",
  profit: "#f47230",
  grid: "#e7e7e7",
  axis: "#c2c2c2",
  tick: "#64748b",
  ink: "#334155",
};
const FONT = "'Segoe UI', system-ui, sans-serif";
const WARRANTY_ORDER = ["Mới tiếp nhận", "Đang xử lý", "Đang gửi hãng", "Đang sửa chữa"];
const WEEKDAYS = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
const AUTO_REFRESH_MS = 60000;

const state = {
  preset: "month", // month | lastMonth | 7d | 30d | year | pick
  month: "", // "YYYY-MM" khi chọn tháng
  view: "chart",
  period: null,
  data: null,
  points: [],
  unit: "day",
  chart: null,
  reqId: 0,
  ctrl: null,
  loadedAt: 0,
};

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, "0");
const money = (n) => `${fmtMoney(Math.round(Number(n) || 0))} ₫`;
const pct = (x) => `${(x * 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`;
const sum = (list, key) => list.reduce((s, x) => s + (Number(x[key]) || 0), 0);

// ================== NGÀY ("YYYY-MM-DD", theo lịch, không lệch múi giờ) ==================
const toYmd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const splitYmd = (s) => String(s).split("-").map(Number);
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const addDays = (s, n) => {
  const [y, m, d] = splitYmd(s);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const shiftMonth = (y, m, k) => {
  const t = y * 12 + (m - 1) + k;
  return [Math.floor(t / 12), (t % 12) + 1];
};
const monthFirst = (y, m) => `${y}-${pad(m)}-01`;
const monthLast = (y, m) => `${y}-${pad(m)}-${pad(daysIn(y, m))}`;
const dayOfMonth = (y, m, d) => `${y}-${pad(m)}-${pad(Math.min(d, daysIn(y, m)))}`;
const dmy = (s) => {
  const [y, m, d] = splitYmd(s);
  return `${pad(d)}/${pad(m)}/${y}`;
};
const dm = (s) => {
  const [, m, d] = splitYmd(s);
  return `${pad(d)}/${pad(m)}`;
};
const weekday = (s) => {
  const [y, m, d] = splitYmd(s);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};

/** "01/11 – 30/11/2026" (khác năm thì ghi đủ năm cả 2 đầu) */
export function rangeText(from, to) {
  if (from === to) return dmy(from);
  return `${from.slice(0, 4) === to.slice(0, 4) ? dm(from) : dmy(from)} – ${dmy(to)}`;
}

/**
 * Kỳ báo cáo + kỳ so sánh liền trước cùng độ dài.
 * "Tháng này" / "Năm nay" chưa hết -> so với cùng số ngày của tháng trước / năm trước.
 */
export function computePeriod(preset, month, today) {
  const [ty, tm, td] = splitYmd(today);
  if (preset === "pick" && /^\d{4}-\d{2}$/.test(month || "")) {
    const [y, m] = month.split("-").map(Number);
    if (y !== ty || m !== tm) {
      const [py, pm] = shiftMonth(y, m, -1);
      return { from: monthFirst(y, m), to: monthLast(y, m), prevFrom: monthFirst(py, pm), prevTo: monthLast(py, pm), title: `Tháng ${m}/${y}` };
    }
    preset = "month";
  }
  switch (preset) {
    case "lastMonth": {
      const [y, m] = shiftMonth(ty, tm, -1);
      const [py, pm] = shiftMonth(ty, tm, -2);
      return { from: monthFirst(y, m), to: monthLast(y, m), prevFrom: monthFirst(py, pm), prevTo: monthLast(py, pm), title: `Tháng ${m}/${y}` };
    }
    case "7d":
      return { from: addDays(today, -6), to: today, prevFrom: addDays(today, -13), prevTo: addDays(today, -7), title: "7 ngày gần nhất" };
    case "30d":
      return { from: addDays(today, -29), to: today, prevFrom: addDays(today, -59), prevTo: addDays(today, -30), title: "30 ngày gần nhất" };
    case "year":
      return { from: `${ty}-01-01`, to: today, prevFrom: `${ty - 1}-01-01`, prevTo: dayOfMonth(ty - 1, tm, td), title: `Năm ${ty}` };
    default: {
      const [py, pm] = shiftMonth(ty, tm, -1);
      return { from: monthFirst(ty, tm), to: today, prevFrom: monthFirst(py, pm), prevTo: dayOfMonth(py, pm, td), title: `Tháng ${tm}/${ty}` };
    }
  }
}

/** Tiền rút gọn cho trục biểu đồ: 500 k, 1,5 tr, 2 tỷ */
export function compactMoney(n, digits) {
  const v = Number(n) || 0;
  const a = Math.abs(v);
  const f = (x, unit) =>
    `${x.toLocaleString("vi-VN", { maximumFractionDigits: digits ?? (Math.abs(x) < 10 ? 1 : 0) })} ${unit}`;
  if (a >= 1e9) return f(v / 1e9, "tỷ");
  if (a >= 1e6) return f(v / 1e6, "tr");
  if (a >= 1e3) return f(v / 1e3, "k");
  return v.toLocaleString("vi-VN");
}

/** So với kỳ trước: mũi tên + % (invert: tăng là xấu, vd. tiền khách nợ) */
export function deltaInfo(cur, prev, invert = false) {
  if (prev === null || prev === undefined) return null;
  if (!prev) return { cls: "flat", text: cur ? "Kỳ trước chưa có số liệu" : "Không đổi so với kỳ trước", bare: true };
  const change = ((cur - prev) / Math.abs(prev)) * 100;
  if (Math.abs(change) < 0.05) return { cls: "flat", icon: "fa-equals", text: "Không đổi" };
  const up = change > 0;
  const digits = Math.abs(change) < 10 ? 1 : 0;
  return {
    cls: up !== invert ? "good" : "bad",
    icon: up ? "fa-arrow-up" : "fa-arrow-down",
    text: `${Math.abs(change).toLocaleString("vi-VN", { maximumFractionDigits: digits })}%`,
  };
}

const emptyHtml = (icon, text) => `<div class="qp-empty db-empty"><i class="fa-solid ${icon}"></i>${text}</div>`;

// ================== TẢI TRANG ==================
export async function loadDashboardHTML() {
  try {
    const res = await fetch("./components/dashboard.html");
    if (!res.ok) throw new Error(res.statusText);
    const container = document.getElementById("page-dashboard");
    if (container) {
      container.innerHTML = await res.text();
      initDashboardPage();
    }
  } catch (error) {
    console.error(error);
  }
}

let globalBound = false;
export function initDashboardPage() {
  if (!$("db-page")) return;
  state.chart?.destroy();
  state.chart = null;
  bindEvents();
  if (!globalBound) {
    globalBound = true;
    // Quay lại cửa sổ sau một lúc -> tự cập nhật số liệu (nếu đang xem trang này)
    window.addEventListener("focus", autoRefresh);
    document.addEventListener("visibilitychange", () => !document.hidden && autoRefresh());
  }
  setView(typeof Chart === "undefined" ? "table" : "chart");
  refreshDashboard();
}

function autoRefresh() {
  if (!$("page-dashboard")?.classList.contains("active")) return;
  if (Date.now() - state.loadedAt < AUTO_REFRESH_MS) return;
  refreshDashboard();
}

/** Tải lại số liệu (gọi khi mở trang, đổi kỳ, bấm Làm mới) */
export async function refreshDashboard() {
  if (!$("db-page")) return;
  const today = toYmd(new Date());
  const period = computePeriod(state.preset, state.month, today);
  state.period = period;
  renderFilter(period, today);

  const id = ++state.reqId;
  state.ctrl?.abort();
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  state.ctrl = ctrl;
  setLoading(true);
  try {
    const data = await fetchDashboard(period, { signal: ctrl?.signal });
    if (id !== state.reqId) return;
    state.data = data;
    state.loadedAt = Date.now();
    showError("");
    render(data);
  } catch (err) {
    if (id !== state.reqId || err?.name === "AbortError") return;
    console.error("[Dashboard]", err);
    showError(
      err instanceof TypeError
        ? "Không kết nối được máy chủ. Kiểm tra máy chủ đã bật và địa chỉ trong Cài đặt."
        : err.message || "Không tải được số liệu",
    );
  } finally {
    if (id === state.reqId) setLoading(false);
  }
}

function setLoading(on) {
  $("db-page")?.classList.toggle("is-loading", on);
  const btn = $("db-btn-refresh");
  if (btn) {
    btn.disabled = on;
    btn.querySelector("i")?.classList.toggle("fa-spin", on);
  }
}

function showError(msg) {
  const box = $("db-error");
  if (!box) return;
  box.hidden = !msg;
  $("db-error-text").textContent = msg;
  if (msg && !state.data) $("db-updated").textContent = "Chưa tải được số liệu";
}

// ================== SỰ KIỆN ==================
function bindEvents() {
  const page = $("db-page");
  page.addEventListener("click", (e) => {
    const t = e.target;
    const preset = t.closest("#db-presets [data-preset]");
    if (preset) {
      state.preset = preset.dataset.preset;
      state.month = "";
      return refreshDashboard();
    }
    const view = t.closest("#db-view-seg [data-view]");
    if (view) return setView(view.dataset.view);
    if (t.closest("#db-btn-refresh, #db-btn-retry")) return refreshDashboard();
    if (t.closest("#db-btn-print")) return printReport();
    const inv = t.closest("[data-inv]");
    if (inv) return reprintInvoice(Number(inv.dataset.inv));
    const go = t.closest("[data-go]");
    if (go) return goTo(go.dataset.go, go.dataset.tab);
  });
  $("db-month")?.addEventListener("change", (e) => {
    const v = e.target.value;
    if (!/^\d{4}-\d{2}$/.test(v)) return;
    state.preset = "pick";
    state.month = v;
    refreshDashboard();
  });
}

function setView(view) {
  if (view === "chart" && typeof Chart === "undefined") view = "table";
  state.view = view;
  $("db-chart-box").hidden = view !== "chart";
  $("db-legend").hidden = view !== "chart";
  $("db-series-table").hidden = view !== "table";
  document.querySelectorAll("#db-view-seg [data-view]").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
}

/** Mở trang khác từ thẻ "Cần chú ý" (đặt sẵn bộ lọc phù hợp) */
function goTo(where, tab) {
  const open = (target) => {
    document.querySelector(`.menu-item[data-target="${target}"]`)?.click();
    document.querySelector(".content-wrapper")?.scrollTo({ top: 0 });
  };
  if (where === "stock") {
    const sel = document.getElementById("inv-filter-stock");
    if (sel?.querySelector('option[value="low"]')) sel.value = "low";
    return open("page-inventory");
  }
  if (where === "warranty") {
    open("page-warranties");
    return document.querySelector(`.wv-tabs .w-tab[data-status="${tab || "open"}"]`)?.click();
  }
  if (where === "debt") {
    open("page-customers");
    document.querySelector('#page-customers .tab-btn[data-type="debt"]')?.click();
  }
}

// ================== VẼ ==================
function render(d) {
  const time = new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  $("db-updated").textContent = `Cập nhật lúc ${time} · tự làm mới khi quay lại trang`;
  renderToday(d.today, d.range.today);
  renderRecent(d.recent, d.range.today);
  renderStock(d.stock);
  renderWarranty(d.warranties);
  renderDebt(d.receivables);
  renderKpis(d.current, d.previous, d.range);
  renderSeries(d.series, d.current);
  renderCategories(d.categories);
  renderTop(d.topProducts);
  renderSummary(d.current, d.warranties);
  setLowStockLimit(d.stock.threshold);
  $("db-btn-print").disabled = false;
}

function renderFilter(period, today) {
  document.querySelectorAll("#db-presets [data-preset]").forEach((b) => b.classList.toggle("active", b.dataset.preset === state.preset));
  const input = $("db-month");
  if (input) {
    input.max = today.slice(0, 7);
    input.value = state.preset === "pick" ? state.month : ["month", "lastMonth"].includes(state.preset) ? period.from.slice(0, 7) : "";
    input.closest(".db-month")?.classList.toggle("active", state.preset === "pick");
    input.closest(".db-month")?.classList.toggle("is-empty", !input.value);
    const label = $("db-month-text");
    if (label) label.textContent = input.value ? `Tháng ${input.value.slice(5, 7)}/${input.value.slice(0, 4)}` : "Chọn tháng";
  }
  const tail = period.to === today && period.from !== today ? " (đến hôm nay)" : "";
  $("db-range").innerHTML =
    `<b>${rangeText(period.from, period.to)}</b>${tail}` +
    `<span class="db-muted"> · so với ${rangeText(period.prevFrom, period.prevTo)}</span>`;
}

function setText(id, text, negative = false) {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("neg", negative);
}

function renderToday(t, today) {
  setText("db-today-date", `${weekday(today)}, ${dmy(today)}`);
  setText("db-t-revenue", money(t.revenue));
  setText("db-t-profit", money(t.profit), t.profit < 0);
  setText("db-t-orders", fmtMoney(t.orders));
  setText("db-t-collected", money(t.debtCollected));
  // Dòng phụ dưới mỗi số (ô hẹp thì cắt bớt, rê chuột xem đủ)
  const net = t.revenue - t.vat;
  const note = (id, text) => {
    setText(id, text);
    if ($(id)) $(id).title = text;
  };
  note("db-t-revenue-note", t.orders ? `${fmtMoney(t.items)} sản phẩm${t.discount ? ` · đã trừ CK ${money(t.discount)}` : ""}` : "Chưa có đơn nào");
  note("db-t-profit-note", net > 0 ? `Biên lãi ${pct(t.profit / net)}${t.noCostItems ? " · có món chưa có giá vốn" : ""}` : "Đã trừ giá vốn, VAT");
  note("db-t-orders-note", t.orders ? `TB ${money(t.revenue / t.orders)}/đơn` : "Chưa có đơn nào");
  note("db-t-collected-note", t.debt ? `Bán nợ hôm nay ${money(t.debt)}` : "Hôm nay chưa bán nợ");
}

function renderRecent(list, today) {
  const box = $("db-recent");
  if (!list.length) {
    box.innerHTML = emptyHtml("fa-receipt", "Chưa có hóa đơn nào");
    return;
  }
  box.innerHTML = list
    .map((r) => {
      const [day, time = ""] = String(r.created || "").split(" ");
      const when = !day ? "" : day === today ? `Hôm nay ${time}` : `${dmy(day)} ${time}`;
      const debt = r.debt > 0 ? `<span class="db-st warn sm"><i class="fa-solid fa-book"></i> Nợ ${money(r.debt)}</span>` : "";
      return `<button type="button" class="db-inv" data-inv="${Number(r.id)}" title="Xem / in lại hóa đơn #${Number(r.id)}">
        <span class="db-inv-no">#${Number(r.id)}</span>
        <span class="db-inv-main"><b>${escapeHtml(r.customer)}</b><small>${when} · ${fmtMoney(r.items)} sản phẩm</small></span>
        <span class="db-inv-amt"><b>${money(r.total)}</b>${debt}</span>
      </button>`;
    })
    .join("");
}

const alertHead = (icon, tone, title, sub, num, isMoney = false) => `
  <div class="db-alert-head">
    <span class="db-alert-ico ${tone}"><i class="fa-solid ${icon}"></i></span>
    <div class="db-alert-title"><h4>${title}</h4><small>${sub}</small></div>
    <b class="db-alert-num${isMoney ? " money" : ""}">${num}</b>
  </div>`;
const okLine = (text) => `<div class="db-st good db-ok"><i class="fa-solid fa-circle-check"></i> ${text}</div>`;

function renderStock(s) {
  const out = s.outCount;
  const low = s.lowCount - s.outCount;
  const items = s.low.slice(0, 5);
  const more = s.lowCount - items.length;
  const list = items
    .map((p) => {
      const tag =
        p.stock <= 0
          ? `<span class="db-st crit sm"><i class="fa-solid fa-circle-xmark"></i> Hết hàng</span>`
          : `<span class="db-st warn sm"><i class="fa-solid fa-triangle-exclamation"></i> Còn ${fmtMoney(p.stock)}</span>`;
      return `<li title="${escapeAttr(p.name)}"><span class="db-mini-name">${escapeHtml(p.name)}<small>${escapeHtml(p.sku)}</small></span>${tag}</li>`;
    })
    .join("");
  $("db-stock-card").innerHTML = `
    ${alertHead("fa-boxes-stacked", "stock", "Sắp hết hàng", `Tồn ≤ ${s.threshold} · đổi mức trong Cài đặt`, fmtMoney(s.lowCount))}
    ${
      s.lowCount
        ? `<div class="db-st-row">
            ${out ? `<span class="db-st crit"><i class="fa-solid fa-circle-xmark"></i> ${out} hết hàng</span>` : ""}
            ${low ? `<span class="db-st warn"><i class="fa-solid fa-triangle-exclamation"></i> ${low} sắp hết</span>` : ""}
          </div>
          <ul class="db-mini">${list}</ul>
          ${more > 0 ? `<div class="db-more">và ${fmtMoney(more)} mặt hàng khác</div>` : ""}`
        : okLine("Không có mặt hàng nào sắp hết")
    }
    <div class="db-alert-foot">
      <span title="Tổng (tồn kho × giá vốn) của ${fmtMoney(s.skus)} mã còn hàng">Vốn tồn kho <b>${money(s.value)}</b></span>
      <button type="button" class="db-link" data-go="stock">Xem trong kho <i class="fa-solid fa-arrow-right"></i></button>
    </div>`;
}

function renderWarranty(w) {
  const counts = new Map(w.open.map((s) => [s.status, s.count]));
  const ready = counts.get("Đã xong") || 0;
  const order = [...WARRANTY_ORDER, ...[...counts.keys()].filter((k) => k !== "Đã xong" && !WARRANTY_ORDER.includes(k))];
  const rows = order
    .filter((k) => counts.get(k))
    .map((k) => `<li><span class="db-mini-name">${escapeHtml(k)}</span><b>${fmtMoney(counts.get(k))}</b></li>`)
    .join("");
  $("db-warranty-card").innerHTML = `
    ${alertHead("fa-screwdriver-wrench", "warranty", "Bảo hành đang giữ", "Máy của khách đang ở cửa hàng", fmtMoney(w.openTotal))}
    ${
      w.openTotal
        ? `<div class="db-st-row">
            ${
              w.overdue
                ? `<span class="db-st crit"><i class="fa-solid fa-clock"></i> ${w.overdue} quá hẹn trả</span>`
                : `<span class="db-st good"><i class="fa-solid fa-circle-check"></i> Không phiếu nào quá hẹn</span>`
            }
            ${ready ? `<span class="db-st neutral"><i class="fa-solid fa-box-open"></i> ${ready} xong – chờ khách lấy</span>` : ""}
          </div>
          ${rows ? `<ul class="db-mini db-mini-kv">${rows}</ul>` : ""}`
        : okLine("Không có máy nào đang bảo hành")
    }
    <div class="db-alert-foot">
      <span></span>
      <button type="button" class="db-link" data-go="warranty" data-tab="${w.overdue ? "overdue" : "open"}">
        ${w.overdue ? "Xem phiếu quá hẹn" : "Mở trang Bảo hành"} <i class="fa-solid fa-arrow-right"></i>
      </button>
    </div>`;
}

function renderDebt(r) {
  const top = r.top.slice(0, 4);
  const list = top
    .map((d) => {
      const sub = [d.phone || `${fmtMoney(d.invoices)} hóa đơn`, d.oldest ? `nợ từ ${dmy(d.oldest)}` : ""].filter(Boolean).join(" · ");
      return `<li><span class="db-mini-name">${escapeHtml(d.name)}<small>${escapeHtml(sub)}</small></span><b class="db-mini-amt">${money(d.debt)}</b></li>`;
    })
    .join("");
  $("db-debt-card").innerHTML = `
    ${alertHead("fa-book", "debt", "Khách đang nợ", r.debtors ? `${fmtMoney(r.debtors)} khách · tính đến hiện tại` : "Tính đến hiện tại", money(r.total), true)}
    ${top.length ? `<ul class="db-mini">${list}</ul>` : okLine("Không khách nào đang nợ")}
    <div class="db-alert-foot">
      <span></span>
      <button type="button" class="db-link" data-go="debt">Xem khách nợ <i class="fa-solid fa-arrow-right"></i></button>
    </div>`;
}

const KPIS = [
  {
    key: "revenue",
    label: "Doanh thu",
    icon: "fa-sack-dollar",
    tone: "blue",
    value: (c) => money(c.revenue),
    note: (c) => (c.discount ? `Đã trừ chiết khấu ${money(c.discount)}` : "Sau chiết khấu, đã gồm VAT"),
  },
  {
    key: "profit",
    label: "Lợi nhuận gộp",
    icon: "fa-chart-line",
    tone: "green",
    value: (c) => money(c.profit),
    note: (c) => {
      const net = c.revenue - c.vat;
      return net > 0 ? `Biên lãi ${pct(c.profit / net)} · đã trừ giá vốn, VAT` : "Đã trừ giá vốn, VAT";
    },
    warn: (c) => (c.noCostItems ? `${fmtMoney(c.noCostItems)} món chưa có giá vốn — lãi thực tế có thể thấp hơn` : ""),
  },
  {
    key: "orders",
    label: "Đơn hàng",
    icon: "fa-receipt",
    tone: "indigo",
    value: (c) => fmtMoney(c.orders),
    note: (c) => (c.orders ? `TB ${money(c.revenue / c.orders)}/đơn · ${fmtMoney(c.items)} sản phẩm` : "Chưa có đơn nào"),
  },
  {
    key: "debt",
    label: "Bán nợ chưa thu",
    icon: "fa-book",
    tone: "orange",
    invert: true,
    value: (c) => money(c.debt),
    note: (c) => `Thu nợ trong kỳ: ${money(c.debtCollected)}`,
  },
];

function renderKpis(cur, prev, range) {
  const prevLabel = range.prevFrom ? rangeText(range.prevFrom, range.prevTo) : "";
  $("db-kpis").innerHTML = KPIS.map((k) => {
    const d = deltaInfo(cur[k.key], prev ? prev[k.key] : null, k.invert);
    const prevText = prev ? `Kỳ trước (${prevLabel}): ${k.value(prev)}` : "";
    const warn = k.warn?.(cur);
    const neg = cur[k.key] < 0 ? " neg" : "";
    return `<div class="db-kpi tone-${k.tone}" title="${escapeAttr(prevText)}">
      <div class="db-kpi-top"><span class="db-kpi-ico"><i class="fa-solid ${k.icon}"></i></span><small>${k.label}</small></div>
      <b class="db-kpi-val${neg}">${k.value(cur)}</b>
      ${
        d
          ? `<div class="db-kpi-delta"><span class="db-delta ${d.cls}">${d.icon ? `<i class="fa-solid ${d.icon}"></i> ` : ""}${d.text}</span>${d.bare ? "" : '<span class="db-muted">so với kỳ trước</span>'}</div>`
          : ""
      }
      <em class="db-kpi-note">${k.note(cur)}</em>
      ${warn ? `<div class="db-kpi-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${warn}</div>` : ""}
    </div>`;
  }).join("");
}

// ---------- Biểu đồ doanh thu (cột) + lợi nhuận gộp (đường), cùng 1 trục tiền ----------
const periodLabel = (key, unit) => {
  if (unit === "month") {
    const [y, m] = splitYmd(key);
    return `Tháng ${m}/${y}`;
  }
  return `${weekday(key)}, ${dmy(key)}`;
};

// Đường dọc theo cột đang trỏ chuột
const crosshairPlugin = {
  id: "dbCrosshair",
  beforeDatasetsDraw(chart) {
    const active = chart.getActiveElements?.() || [];
    if (!active.length) return;
    const x = Math.round(active[0].element.x) + 0.5;
    const { top, bottom } = chart.chartArea;
    const { ctx } = chart;
    ctx.save();
    ctx.strokeStyle = C.axis;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();
    ctx.restore();
  },
};

// Ghi số trên cột doanh thu cao nhất (chỉ 1 nhãn, không ghi số lên mọi cột)
const peakPlugin = {
  id: "dbPeak",
  afterDatasetsDraw(chart) {
    const data = chart.data.datasets[0]?.data || [];
    let best = -1;
    data.forEach((v, i) => {
      if (v > 0 && (best < 0 || v > data[best])) best = i;
    });
    const bar = best >= 0 ? chart.getDatasetMeta(0).data[best] : null;
    if (!bar) return;
    const text = compactMoney(data[best], data[best] < 1e7 ? 2 : 1);
    const { ctx, chartArea } = chart;
    ctx.save();
    ctx.font = `600 11px ${FONT}`;
    ctx.fillStyle = C.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    const half = ctx.measureText(text).width / 2;
    const x = Math.min(Math.max(bar.x, chartArea.left + half), chartArea.right - half);
    ctx.fillText(text, x, Math.max(bar.y - 4, chartArea.top + 2));
    ctx.restore();
  },
};

function createChart() {
  return new Chart($("db-chart"), {
    data: {
      labels: [],
      datasets: [
        {
          type: "bar",
          label: "Doanh thu",
          data: [],
          backgroundColor: C.rev,
          hoverBackgroundColor: C.revHover,
          borderRadius: 4, // bo đầu cột, chân cột vuông (borderSkipped mặc định = chân)
          maxBarThickness: 24,
          categoryPercentage: 0.8,
          barPercentage: 0.9,
          order: 2,
        },
        {
          type: "line",
          label: "Lợi nhuận gộp",
          data: [],
          borderColor: C.profit,
          backgroundColor: C.profit,
          borderWidth: 2,
          pointRadius: 0,
          pointHoverRadius: 5,
          pointBorderColor: "#fff",
          pointBorderWidth: 2,
          pointHoverBorderColor: "#fff",
          pointHoverBorderWidth: 2,
          tension: 0,
          order: 1,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 250 },
      layout: { padding: { top: 16 } },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#0f172a",
          titleColor: "#fff",
          bodyColor: "#e2e8f0",
          footerColor: "#cbd5e1",
          padding: 10,
          cornerRadius: 8,
          boxPadding: 4,
          usePointStyle: true,
          titleFont: { family: FONT, size: 12, weight: "700" },
          bodyFont: { family: FONT, size: 12 },
          footerFont: { family: FONT, size: 11.5, weight: "400" },
          callbacks: {
            title: (items) => {
              const p = state.points[items[0]?.dataIndex];
              return p ? periodLabel(p.key, state.unit) : "";
            },
            label: (ctx) => ` ${ctx.dataset.label}: ${money(ctx.parsed.y)}`,
            labelColor: (ctx) => {
              const c = ctx.datasetIndex === 0 ? C.rev : C.profit;
              return { borderColor: c, backgroundColor: c, borderWidth: 2 };
            },
            labelPointStyle: (ctx) => ({ pointStyle: ctx.datasetIndex === 0 ? "rect" : "line", rotation: 0 }),
            footer: (items) => {
              const p = state.points[items[0]?.dataIndex];
              return p ? `${fmtMoney(p.orders)} đơn hàng` : "";
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: C.axis },
          ticks: { color: C.tick, font: { family: FONT, size: 11 }, maxRotation: 0, autoSkip: true, autoSkipPadding: 12 },
        },
        y: {
          beginAtZero: true,
          grace: "5%",
          grid: { color: C.grid, lineWidth: 1 },
          border: { display: false },
          ticks: { color: C.tick, font: { family: FONT, size: 11 }, maxTicksLimit: 6, callback: (v) => compactMoney(v) },
        },
      },
    },
    plugins: [crosshairPlugin, peakPlugin],
  });
}

function renderSeries(series, cur) {
  state.points = series.points;
  state.unit = series.unit;
  const byMonth = series.unit === "month";
  $("db-chart-title").textContent = `Doanh thu & lợi nhuận gộp theo ${byMonth ? "tháng" : "ngày"}`;
  setText("db-leg-rev", money(cur.revenue));
  setText("db-leg-profit", money(cur.profit), cur.profit < 0);
  const hasData = series.points.some((p) => p.orders || p.revenue || p.profit);
  $("db-chart-empty").hidden = hasData;
  renderSeriesTable(series);
  if (typeof Chart === "undefined") return;

  const years = new Set(series.points.map((p) => p.key.slice(0, 4)));
  const labels = series.points.map((p) => {
    if (!byMonth) return dm(p.key);
    const [y, m] = splitYmd(p.key);
    return years.size > 1 ? `T${m}/${String(y).slice(2)}` : `T${m}`;
  });
  if (!state.chart) state.chart = createChart();
  const chart = state.chart;
  chart.data.labels = labels;
  chart.data.datasets[0].data = series.points.map((p) => p.revenue);
  chart.data.datasets[1].data = series.points.map((p) => p.profit);
  // Ít điểm thì hiện chấm (>= 8px, viền trắng) để thấy rõ từng mốc
  chart.data.datasets[1].pointRadius = series.points.length <= 14 ? 4 : 0;
  chart.update();
}

function renderSeriesTable(series) {
  const box = $("db-series-table");
  const rows = series.points.filter((p) => p.orders || p.revenue || p.profit);
  if (!rows.length) {
    box.innerHTML = emptyHtml("fa-table-list", "Chưa có hóa đơn nào trong kỳ này");
    return;
  }
  const unit = series.unit === "month" ? "tháng" : "ngày";
  box.innerHTML = `<table class="qp-table db-table">
    <thead><tr><th>${series.unit === "month" ? "Tháng" : "Ngày"}</th><th class="num">Số đơn</th><th class="num">Doanh thu</th><th class="num">Lợi nhuận gộp</th></tr></thead>
    <tbody>${rows
      .map(
        (p) => `<tr><td>${periodLabel(p.key, series.unit)}</td><td class="num">${fmtMoney(p.orders)}</td>
          <td class="num">${money(p.revenue)}</td><td class="num${p.profit < 0 ? " neg" : ""}">${money(p.profit)}</td></tr>`,
      )
      .join("")}</tbody>
    <tfoot><tr><td>Cộng ${rows.length} ${unit} có bán</td><td class="num">${fmtMoney(sum(rows, "orders"))}</td>
      <td class="num">${money(sum(rows, "revenue"))}</td><td class="num">${money(sum(rows, "profit"))}</td></tr></tfoot>
  </table>`;
}

// ---------- Theo loại hàng: 6 loại lớn nhất + gộp phần còn lại vào "Khác" ----------
export function foldCategories(list, keep = 6) {
  const shown = list.filter((c) => c.name !== "Khác").slice(0, keep);
  const rest = list.filter((c) => !shown.includes(c));
  if (rest.length) shown.push({ name: "Khác", revenue: sum(rest, "revenue"), qty: sum(rest, "qty"), groups: rest.length });
  return shown;
}

function renderCategories(list) {
  const box = $("db-cats");
  const total = sum(list, "revenue");
  if (!list.length || total <= 0) {
    box.innerHTML = emptyHtml("fa-tags", "Chưa bán được hàng trong kỳ");
    return;
  }
  const rows = foldCategories(list);
  const max = Math.max(...rows.map((c) => c.revenue), 1);
  box.innerHTML = rows
    .map((c) => {
      const groups = c.groups > 1 ? ` (${c.groups} loại)` : "";
      const tip = `${c.name}${groups}: ${money(c.revenue)} · ${fmtMoney(c.qty)} sản phẩm`;
      return `<div class="db-cat" title="${escapeAttr(tip)}">
        <div class="db-cat-line">
          <span class="db-cat-name">${escapeHtml(c.name)}${groups ? ` <small>${groups.trim()}</small>` : ""}</span>
          <span class="db-cat-val">${money(c.revenue)} <em>${pct(c.revenue / total)}</em></span>
        </div>
        <div class="db-cat-track"><i style="width:${Math.max((c.revenue / max) * 100, 1.5).toFixed(1)}%"></i></div>
      </div>`;
    })
    .join("");
}

function renderTop(list) {
  const box = $("db-top");
  if (!list.length) {
    box.innerHTML = emptyHtml("fa-box-open", "Chưa bán được sản phẩm nào trong kỳ");
    return;
  }
  // Thanh dưới tên: doanh số so với món bán chạy nhất
  const max = Math.max(...list.map((p) => Number(p.revenue) || 0), 1);
  box.innerHTML = `<table class="qp-table db-table">
    <thead><tr><th class="db-rank">#</th><th>Sản phẩm</th><th class="num">SL</th><th class="num">Doanh số</th><th class="num">Lãi gộp</th></tr></thead>
    <tbody>${list
      .map(
        (p, i) => `<tr>
          <td class="db-rank"><span class="db-rank-no${i < 3 ? " top" : ""}">${i + 1}</span></td>
          <td>
            <div class="db-prod" title="${escapeAttr(p.name)}">${escapeHtml(p.name)}</div>
            <div class="db-prod-sub"><small class="db-muted">${escapeHtml(p.sku)}</small>
              <span class="db-prod-track"><i style="width:${Math.max(((Number(p.revenue) || 0) / max) * 100, 2).toFixed(1)}%"></i></span></div>
          </td>
          <td class="num">${fmtMoney(p.qty)}</td>
          <td class="num">${money(p.revenue)}</td>
          <td class="num${p.profit < 0 ? " neg" : ""}">${money(p.profit)}${
            p.noCost
              ? ` <i class="fa-solid fa-triangle-exclamation db-warn-ico" title="Có món chưa ghi giá vốn — lãi đang tính cao hơn thực tế"></i>`
              : ""
          }</td>
        </tr>`,
      )
      .join("")}</tbody>
  </table>`;
}

function summaryRows(c, w) {
  const net = c.revenue - c.vat;
  return {
    main: [
      ["Doanh thu (sau chiết khấu)", money(c.revenue), ""],
      ["− Thuế VAT", money(c.vat), "minus"],
      ["− Giá vốn hàng bán", money(c.cogs), "minus"],
      ["= Lợi nhuận gộp", `${money(c.profit)}${net > 0 ? ` <small>(${pct(c.profit / net)})</small>` : ""}`, "total"],
    ],
    more: [
      ["Chiết khấu đã giảm cho khách", money(c.discount)],
      ["Thu nợ khách", money(c.debtCollected)],
      ["Nhập hàng từ nhà cung cấp", money(c.purchase)],
      ["Thu mua máy cũ", money(c.buyback)],
      ["Bảo hành: nhận / trả khách", `${fmtMoney(w.received)} / ${fmtMoney(w.returned)} phiếu`],
    ],
  };
}

function renderSummary(c, w) {
  const { main, more } = summaryRows(c, w);
  const row = ([label, value, cls = ""]) => `<div class="db-pl-row ${cls}"><span>${label}</span><b>${value}</b></div>`;
  $("db-pl").innerHTML = `${main.map(row).join("")}
    ${c.noCostItems ? `<div class="db-kpi-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${fmtMoney(c.noCostItems)} món chưa có giá vốn (tính là 0)</div>` : ""}
    <div class="db-pl-sep"></div>
    ${more.map(row).join("")}`;
}

// ================== IN BÁO CÁO (A4) ==================
async function printReport() {
  const d = state.data;
  const p = state.period;
  if (!d || !p) return;
  let shop = "";
  try {
    shop = (await getSettings())?.name || "";
  } catch {
    // không lấy được tên cửa hàng -> in không có tên
  }
  const c = d.current;
  const prev = d.previous;
  const td = (v, cls = "") => `<td${cls ? ` class="${cls}"` : ""}>${v}</td>`;
  const kpi = [
    ["Doanh thu", "revenue", money],
    ["Lợi nhuận gộp", "profit", money],
    ["Số đơn hàng", "orders", fmtMoney],
    ["Sản phẩm bán ra", "items", fmtMoney],
    ["Bán nợ chưa thu", "debt", money, true],
    ["Thu nợ khách", "debtCollected", money],
    ["Nhập hàng từ NCC", "purchase", money],
    ["Thu mua máy cũ", "buyback", money],
  ]
    .map(([label, key, f, invert]) => {
      const dl = deltaInfo(c[key], prev ? prev[key] : null, invert);
      const sign = dl?.icon === "fa-arrow-up" ? "▲ " : dl?.icon === "fa-arrow-down" ? "▼ " : "";
      return `<tr>${td(label)}${td(f(c[key]), "r")}${td(prev ? f(prev[key]) : "—", "r")}${td(dl ? sign + dl.text : "—", "r")}</tr>`;
    })
    .join("");
  const { main, more } = summaryRows(c, d.warranties);
  const pl = [...main, ...more].map(([l, v, cls]) => `<tr class="${cls === "total" ? "b" : ""}">${td(l)}${td(v, "r")}</tr>`).join("");
  const cats = d.categories.length
    ? d.categories
        .map((x) => `<tr>${td(escapeHtml(x.name))}${td(fmtMoney(x.qty), "r")}${td(money(x.revenue), "r")}${td(pct(x.revenue / (sum(d.categories, "revenue") || 1)), "r")}</tr>`)
        .join("")
    : `<tr><td colspan="4" class="c">Chưa bán được hàng</td></tr>`;
  const top = d.topProducts.length
    ? d.topProducts
        .map((x, i) => `<tr>${td(i + 1, "c")}${td(`${escapeHtml(x.name)}${x.noCost ? " *" : ""}`)}${td(escapeHtml(x.sku))}${td(fmtMoney(x.qty), "r")}${td(money(x.revenue), "r")}${td(money(x.profit), "r")}</tr>`)
        .join("")
    : `<tr><td colspan="6" class="c">Chưa bán được sản phẩm nào</td></tr>`;
  const days = d.series.points.filter((x) => x.orders || x.revenue || x.profit);
  const daily = days.length
    ? days.map((x) => `<tr>${td(periodLabel(x.key, d.series.unit))}${td(fmtMoney(x.orders), "r")}${td(money(x.revenue), "r")}${td(money(x.profit), "r")}</tr>`).join("") +
      `<tr class="b">${td("Cộng")}${td(fmtMoney(sum(days, "orders")), "r")}${td(money(sum(days, "revenue")), "r")}${td(money(sum(days, "profit")), "r")}</tr>`
    : `<tr><td colspan="4" class="c">Chưa có hóa đơn</td></tr>`;
  const img = state.view === "chart" && state.chart?.width > 0 && days.length ? state.chart.toBase64Image() : "";
  const s = d.stock;
  const w = d.warranties;
  const now = new Date();
  const body = `
    <div class="hd">
      ${shop ? `<div class="shop">${escapeHtml(shop)}</div>` : ""}
      <h1>BÁO CÁO KINH DOANH</h1>
      <div>Kỳ báo cáo: <b>${dmy(p.from)} – ${dmy(p.to)}</b> · So với: ${dmy(p.prevFrom)} – ${dmy(p.prevTo)}</div>
      <div class="muted">In lúc ${pad(now.getHours())}:${pad(now.getMinutes())} ngày ${dmy(toYmd(now))}</div>
    </div>
    <h2>1. Chỉ số chính</h2>
    <table><tr><th>Chỉ số</th><th>Kỳ này</th><th>Kỳ trước</th><th>Thay đổi</th></tr>${kpi}</table>
    <h2>2. Kết quả kinh doanh</h2>
    <table>${pl}</table>
    ${c.noCostItems ? `<p class="muted">* ${fmtMoney(c.noCostItems)} món chưa có giá vốn (tính là 0) — lợi nhuận thực tế có thể thấp hơn.</p>` : ""}
    ${img ? `<h2>3. Biểu đồ doanh thu (cột) & lợi nhuận gộp (đường)</h2><img class="chart" src="${img}" alt="">` : ""}
    <h2>${img ? 4 : 3}. Chi tiết theo ${d.series.unit === "month" ? "tháng" : "ngày"}</h2>
    <table><tr><th>${d.series.unit === "month" ? "Tháng" : "Ngày"}</th><th>Số đơn</th><th>Doanh thu</th><th>Lợi nhuận gộp</th></tr>${daily}</table>
    <h2>${img ? 5 : 4}. Doanh số theo loại hàng</h2>
    <table><tr><th>Loại hàng</th><th>SL bán</th><th>Doanh số</th><th>Tỷ trọng</th></tr>${cats}</table>
    <h2>${img ? 6 : 5}. Sản phẩm bán chạy</h2>
    <table><tr><th>#</th><th>Sản phẩm</th><th>Mã</th><th>SL</th><th>Doanh số</th><th>Lãi gộp</th></tr>${top}</table>
    <h2>${img ? 7 : 6}. Hiện trạng lúc in</h2>
    <table>
      <tr>${td("Vốn tồn kho")}${td(`${money(s.value)} (${fmtMoney(s.units)} sản phẩm / ${fmtMoney(s.skus)} mã)`, "r")}</tr>
      <tr>${td(`Mặt hàng tồn ≤ ${s.threshold}`)}${td(`${fmtMoney(s.lowCount)} (trong đó ${fmtMoney(s.outCount)} hết hàng)`, "r")}</tr>
      <tr>${td("Máy bảo hành đang giữ")}${td(`${fmtMoney(w.openTotal)} phiếu (${fmtMoney(w.overdue)} quá hẹn)`, "r")}</tr>
      <tr>${td("Khách đang nợ")}${td(`${money(d.receivables.total)} (${fmtMoney(d.receivables.debtors)} khách)`, "r")}</tr>
    </table>`;
  const css = `
    body { font-size: 12px; }
    .hd { text-align: center; margin-bottom: 10px; }
    .shop { font-weight: 700; font-size: 14px; text-transform: uppercase; }
    h1 { font-size: 18px; margin: 4px 0; }
    h2 { font-size: 13.5px; margin: 14px 0 6px; }
    td.r, th { text-align: right; white-space: nowrap; }
    th:first-child, td:first-child { text-align: left; white-space: normal; }
    td.c { text-align: center; }
    tr.b td { font-weight: 700; background: #f3f4f6; }
    .muted { color: #555; font-size: 11px; }
    img.chart { display: block; width: 100%; max-height: 260px; object-fit: contain; border: 1px solid #ddd; }
    table, img.chart { page-break-inside: auto; }
    tr { page-break-inside: avoid; }`;
  printHtml(`Bao cao kinh doanh ${p.from} - ${p.to}`, body, { size: "A4 portrait", css });
}
