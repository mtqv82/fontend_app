// TRANG BÁO GIÁ / BUILD PC: chọn linh kiện theo ô, kiểm tra tương thích, tính giá, lưu / in / chuyển sang bán hàng
import { fetchProducts } from "./api/products.js";
import { watchEditing } from "./editing.js";
import { fetchCustomers } from "./api/customers.js";
import {
  fetchQuotations,
  getQuotation,
  createQuotation,
  updateQuotation,
  deleteQuotation,
} from "./api/quotations.js";
import { escapeHtml, fmtMoney, parseMoney, moneyToWords } from "./utils/utils.js";
import { showCustomAlert, showConfirm } from "./alert.js";
import { SLOTS, slotOf, slotForCategory, slotHasCategory, canonCategory, detectSpec, specLabel, checkBuild, norm, incompatReason } from "./quote/compat.js";
import { openPicker } from "./quote/quote-picker.js";
import { printQuote, downloadQuoteImage } from "./quote/quote-print.js";
import { cart, addToCart, renderCart, COND_WARRANTY } from "./pos/pos-cart.js";

const e = escapeHtml;
const $ = (id) => document.getElementById(id);
const DRAFT_KEY = "qv_quote_draft";
const STATUSES = ["Mới", "Đã gửi khách", "Đã chốt", "Hủy"];

let products = [];
let productById = new Map();
let customers = [];
let savedList = [];
let uidSeq = 1;
let showProfit = false;

const blank = () => ({
  id: null,
  code: null,
  status: "Mới",
  created_at: null,
  title: "",
  customer: { id: null, name: "", phone: "" },
  priceMode: "retail",
  items: [],
  discount: 0,
  discMode: "amount",
  vat: 0,
  note: "",
  dirty: false,
});
let st = blank();

// ---------------- Tải trang ----------------
export async function loadQuoteHTML() {
  const box = $("page-quotes");
  if (!box) return;
  try {
    box.innerHTML = await (await fetch("./components/quote.html")).text();
  } catch (err) {
    console.error(err);
    return;
  }
  bindEvents();
  restoreDraft();
  renderAll();
}

/** Gọi khi mở trang: nạp lại kho (tồn, giá) và danh bạ */
export async function refreshQuotePage() {
  await loadProducts();
  fetchCustomers()
    .then((c) => (customers = (c || []).filter((x) => x.customer_code !== "KH-LE")))
    .catch(() => {});
  refreshSaved();
}

async function loadProducts() {
  try {
    products = (await fetchProducts()) || [];
  } catch {
    products = [];
  }
  productById = new Map(products.map((p) => [Number(p.id), p]));
  // Cập nhật tồn kho cho món đang báo giá
  st.items.forEach((it) => {
    const p = it.product_id && productById.get(Number(it.product_id));
    if (p) it.stock = Number(p.stock) || 0;
  });
  renderAll();
}

const priceOf = (p, mode = st.priceMode) => {
  const retail = Number(p.retail_price) || 0;
  const dealer = Number(p.dealer_price) || 0;
  return mode === "dealer" ? dealer || retail : retail;
};

// ---------------- Tính tiền ----------------
function totals() {
  const sub = st.items.reduce((s, it) => s + it.qty * it.price, 0);
  const cost = st.items.reduce((s, it) => s + it.qty * (it.cost || 0), 0);
  const disc =
    st.discMode === "percent"
      ? Math.round((sub * Math.min(Math.max(st.discount, 0), 100)) / 100)
      : Math.min(Math.max(st.discount, 0), sub);
  const vatPct = Math.min(Math.max(Number(st.vat) || 0, 0), 100);
  const before = sub - disc;
  const vatAmount = Math.round((before * vatPct) / 100);
  return { sub, cost, disc, vatPct, vatAmount, total: before + vatAmount, count: st.items.reduce((s, it) => s + it.qty, 0) };
}

/** Dữ liệu gọn để in / lưu */
// Tải ảnh PNG báo giá về máy
async function saveImage(q, btn) {
  if (btn) btn.disabled = true;
  try {
    const name = await downloadQuoteImage(q);
    showCustomAlert(`Đã lưu ảnh ${name} (thư mục Tải về / Downloads)`, "success");
  } catch (err) {
    showCustomAlert(err.message || "Không tạo được ảnh báo giá", "error");
  } finally {
    if (btn) btn.disabled = false;
  }
}

function snapshot() {
  const t = totals();
  return {
    code: st.code,
    title: st.title.trim(),
    customer_id: st.customer.id,
    customer_name: st.customer.name.trim(),
    customer_phone: st.customer.phone.trim(),
    price_mode: st.priceMode,
    items: st.items.map((it) => ({
      slot: it.slot,
      product_id: it.product_id,
      sku: it.sku,
      name: it.name,
      category: it.category,
      warranty: it.warranty,
      qty: it.qty,
      price: it.price,
      cost: it.cost,
      custom: !it.product_id,
    })),
    subtotal: t.sub,
    discount: t.disc,
    vat_percent: t.vatPct,
    vat_amount: t.vatAmount,
    total: t.total,
    note: st.note.trim(),
    status: st.status,
    created_at: st.created_at,
  };
}

// ---------------- Lưu nháp (đổi trang / tắt máy không mất) ----------------
let draftTimer;
function changed({ structure = false } = {}) {
  st.dirty = true;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(st));
    } catch {}
  }, 300);
  if (structure) renderSlots();
  renderSide();
  renderEditing();
}
function restoreDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
    if (d && Array.isArray(d.items)) {
      st = { ...blank(), ...d };
      st.items.forEach((it) => (it.uid = uidSeq++));
    }
  } catch {}
}
function clearDraft() {
  localStorage.removeItem(DRAFT_KEY);
}

// ---------------- Vẽ ----------------
function renderAll() {
  if (!$("qt-slots")) return;
  $("qt-title").value = st.title;
  $("qt-cus-name").value = st.customer.name;
  $("qt-cus-phone").value = st.customer.phone;
  $("qt-note").value = st.note;
  $("qt-vat").value = st.vat;
  $("qt-discount").value = st.discMode === "percent" ? String(st.discount) : fmtMoney(st.discount);
  document.querySelectorAll("[data-disc]").forEach((b) => b.classList.toggle("active", b.dataset.disc === st.discMode));
  document.querySelectorAll("[data-qt-price]").forEach((b) => b.classList.toggle("active", b.dataset.qtPrice === st.priceMode));
  renderSlots();
  renderSide();
  renderEditing();
}

// Báo giá đang mở (đã lưu) -> báo các máy khác "Quầy X đang sửa" (js/editing.js)
let editKey = null;
let stopEdit = () => {};
function syncEditing() {
  const k = st.id ? String(st.id) : null;
  if (k === editKey) return;
  stopEdit();
  editKey = k;
  stopEdit = k ? watchEditing("quotations", k, st.code) : () => {};
}

function renderEditing() {
  syncEditing();
  const el = $("qt-editing");
  if (!el) return;
  el.innerHTML = st.id
    ? `Đang sửa <b>${e(st.code)}</b>${st.dirty ? " · <span style='color:#d97706'>chưa lưu thay đổi</span>" : " · đã lưu"}`
    : st.items.length
      ? `Báo giá mới${st.dirty ? " · <span style='color:#d97706'>chưa lưu</span>" : ""}`
      : "";
}

function itemHtml(it) {
  const p = it.product_id ? productById.get(Number(it.product_id)) : null;
  const spec = it.product_id ? detectSpec(it) : null;
  const label = spec ? specLabel(spec) : "";
  const unknown = spec && (spec.unknown || (spec.kind === "ram" && !spec.type) || (spec.kind === "psu" && !spec.watt));
  const stock = Number(it.stock) || 0;
  const stockCls = !it.product_id ? "" : stock <= 0 ? "out" : it.qty > stock ? "low" : "";
  const nowPrice = p ? priceOf(p) : 0;
  const priceChanged = p && nowPrice && nowPrice !== it.price && !it.priceEdited;
  return `<div class="qt-item" data-uid="${it.uid}">
    <div class="qt-item-name">
      ${it.product_id ? `<b title="${e(it.name)}">${e(it.name)}</b>` : `<input type="text" data-f="name" value="${e(it.name)}" placeholder="VD: Công lắp ráp + cài Win" />`}
      <div class="qt-item-sub">
        ${it.sku ? `<span>${e(it.sku)}</span>` : `<span>dòng tự nhập</span>`}
        ${label ? `<span class="qt-spec ${unknown ? "unknown" : ""}">${e(label)}</span>` : ""}
        ${it.warranty ? `<span>BH ${e(it.warranty)}</span>` : ""}
        ${it.product_id ? `<span class="qt-stock ${stockCls}">${stock <= 0 ? "Hết hàng" : `Tồn ${stock}`}</span>` : ""}
        ${priceChanged ? `<a href="#" data-sync="${it.uid}" title="Giá trong kho đã đổi">giá kho: ${fmtMoney(nowPrice)} ↻</a>` : ""}
      </div>
    </div>
    <div class="qt-qty">
      <button type="button" data-step="-1">−</button>
      <input type="text" data-f="qty" value="${it.qty}" inputmode="numeric" />
      <button type="button" data-step="1">+</button>
    </div>
    <input type="text" class="qt-price ${it.price ? "" : "zero"}" data-f="price" value="${fmtMoney(it.price)}" inputmode="numeric" title="Đơn giá" />
    <div class="qt-line" data-line>${fmtMoney(it.qty * it.price)}</div>
    <div class="qt-item-act">
      ${it.product_id ? `<button type="button" class="qp-icon-btn" data-swap="${it.uid}" title="Đổi món khác"><i class="fa-solid fa-arrows-rotate"></i></button>` : ""}
      <button type="button" class="qp-icon-btn" data-del="${it.uid}" title="Bỏ"><i class="fa-solid fa-xmark"></i></button>
    </div>
  </div>`;
}

/** Số món còn hàng chạy được với cấu hình hiện tại, cho các ô linh kiện chính còn trống */
const COUNT_SLOTS = ["cpu", "main", "ram", "vga", "ssd", "psu"];
function compatCounts() {
  const counts = {};
  if (!products.length || !st.items.some((i) => ["CPU", "Mainboard", "RAM"].includes(canonCategory(i.category)))) return counts;
  for (const key of COUNT_SLOTS) {
    if (st.items.some((i) => i.slot === key)) continue;
    const slot = slotOf(key);
    counts[key] = products.filter(
      (p) => slotHasCategory(slot, p.category) && Number(p.stock) > 0 && !incompatReason({ name: p.name, category: p.category, slot: key }, st.items, null)?.hard,
    ).length;
  }
  return counts;
}

function renderSlots() {
  const box = $("qt-slots");
  if (!box) return;
  const used = new Set(st.items.map((i) => i.slot));
  const counts = compatCounts();
  const slotHtml = (slot, label, icon, items, multi) => {
    const body = items.length
      ? items.map(itemHtml).join("") +
        (multi ? `<div class="qt-add-more"><button type="button" data-pick="${slot}">+ thêm ${e(label.split(" (")[0].toLowerCase())} khác</button></div>` : "")
      : `<div class="qt-slot-empty"><button type="button" class="qt-pick-btn" data-pick="${slot}"><i class="fa-solid fa-plus"></i> Chọn ${e(label.split(" (")[0])}${counts[slot] !== undefined ? `<span class="qt-okn ${counts[slot] ? "" : "zero"}">· ${counts[slot] ? `${counts[slot]} món hợp` : "không có món hợp trong kho"}</span>` : ""}</button></div>`;
    return `<div class="qt-slot ${items.length ? "filled" : ""}" data-slot="${slot}">
      <div class="qt-slot-label"><i class="fa-solid ${icon}"></i><span>${e(label)}</span></div>
      <div class="qt-slot-items">${body}</div>
    </div>`;
  };
  let html = SLOTS.map((s) => slotHtml(s.key, s.label, s.icon, st.items.filter((i) => i.slot === s.key), s.multi)).join("");
  const custom = st.items.filter((i) => i.slot === "custom");
  if (custom.length || used.has("custom"))
    html += `<div class="qt-slot filled" data-slot="custom">
      <div class="qt-slot-label"><i class="fa-solid fa-pen-to-square"></i><span>Dịch vụ / dòng tự nhập</span></div>
      <div class="qt-slot-items">${custom.map(itemHtml).join("")}<div class="qt-add-more"><button type="button" data-add-custom>+ thêm dòng</button></div></div>
    </div>`;
  box.innerHTML = html;
}

function renderSide() {
  if (!$("qt-total")) return;
  const t = totals();
  $("qt-count").textContent = t.count;
  $("qt-subtotal").textContent = fmtMoney(t.sub);
  $("qt-total").textContent = fmtMoney(t.total) + " ₫";
  $("qt-words").textContent = t.total ? moneyToWords(t.total) : "";
  $("qt-cost").textContent = fmtMoney(t.cost);
  const margin = t.total - t.vatAmount - t.cost;
  $("qt-margin").textContent = `${fmtMoney(margin)}${t.total ? ` (${Math.round((margin / Math.max(t.total - t.vatAmount, 1)) * 100)}%)` : ""}`;
  $("qt-margin").className = margin >= 0 ? "pos" : "neg";
  $("qt-profit").hidden = !showProfit;
  document.querySelector("#qt-toggle-profit i").className = `fa-solid ${showProfit ? "fa-eye" : "fa-eye-slash"}`;
  // Cập nhật thành tiền từng dòng
  st.items.forEach((it) => {
    const el = document.querySelector(`.qt-item[data-uid="${it.uid}"] [data-line]`);
    if (el) el.textContent = fmtMoney(it.qty * it.price);
  });
  renderCompat();
}

function renderCompat() {
  const box = $("qt-checks");
  const badge = $("qt-compat-badge");
  const powerEl = $("qt-power");
  const r = checkBuild(st.items.map((it) => ({ ...it })));
  const errs = r.checks.filter((c) => c.level === "err").length;
  const warns = r.checks.filter((c) => c.level === "warn").length;

  if (!st.items.length) {
    badge.className = "qt-badge idle";
    badge.textContent = "Chưa có món";
    box.innerHTML = `<div class="qt-checks-empty">Chọn CPU, Main, RAM... hệ thống sẽ tự kiểm tra socket, loại RAM, card onboard, công suất nguồn.</div>`;
    powerEl.hidden = true;
    return;
  }
  badge.className = `qt-badge ${errs ? "err" : warns ? "warn" : "ok"}`;
  badge.textContent = errs ? `${errs} lỗi` : warns ? `${warns} lưu ý` : r.isBuild ? "Tương thích" : "OK";

  if (r.power) {
    const { est, rec, psu } = r.power;
    const pct = psu ? Math.min(100, Math.round((est / psu) * 100)) : 0;
    const cls = !psu ? "" : psu < est ? "err" : psu < rec ? "warn" : "";
    powerEl.hidden = false;
    powerEl.innerHTML = `<div class="qt-power-txt"><span><i class="fa-solid fa-bolt"></i> Máy ăn ~<b>${est}W</b> · nên dùng nguồn ≥ <b>${rec}W</b></span><span>${psu ? `Nguồn ${psu}W` : "chưa có nguồn"}</span></div>
      ${psu ? `<div class="qt-power-bar" title="Tải ${pct}% công suất nguồn"><span class="${cls}" style="width:${pct}%"></span></div>` : ""}`;
  } else powerEl.hidden = true;

  const icon = { err: "fa-circle-xmark", warn: "fa-triangle-exclamation", info: "fa-circle-info", ok: "fa-circle-check" };
  box.innerHTML = r.checks.length
    ? r.checks.map((c) => `<div class="qt-check ${c.level}"><i class="fa-solid ${icon[c.level]}"></i><span>${e(c.text)}</span></div>`).join("")
    : `<div class="qt-checks-empty">Không có gì cần lưu ý.</div>`;

  // Tô đỏ ô có lỗi
  const errText = r.checks.filter((c) => c.level === "err").map((c) => norm(c.text)).join(" | ");
  document.querySelectorAll(".qt-slot").forEach((el) => {
    const its = st.items.filter((i) => i.slot === el.dataset.slot);
    const kindWords = { cpu: "cpu", main: "main", ram: "ram", vga: "vga", psu: "nguon" }[el.dataset.slot];
    const hit = its.some((i) => errText.includes(norm(i.name))) || (kindWords && its.length && errText.includes(kindWords));
    el.classList.toggle("has-err", !!hit);
  });
}

// ---------------- Thao tác món ----------------
const findItem = (uid) => st.items.find((i) => i.uid === Number(uid));

function itemFromProduct(p, slot) {
  return {
    uid: uidSeq++,
    slot,
    product_id: Number(p.id),
    sku: p.sku,
    name: p.name,
    category: p.category,
    warranty: p.warranty || COND_WARRANTY[p.item_condition] || "",
    qty: 1,
    price: priceOf(p),
    cost: Number(p.cost_price) || 0,
    stock: Number(p.stock) || 0,
    priceEdited: false,
  };
}

async function pick(slotKey, swapUid = null) {
  if (!products.length) await loadProducts();
  const slot = slotKey ? slotOf(slotKey) : null;
  const replaceSlot = swapUid ? findItem(swapUid)?.slot : slot && !slot.multi ? slot.key : null;
  const p = await openPicker({
    slotKey,
    products,
    items: swapUid ? st.items.filter((i) => i.uid !== Number(swapUid)) : st.items,
    priceOf,
    replaceSlot: swapUid ? null : replaceSlot,
  });
  if (!p) return;
  const target = slotKey || slotForCategory(p.category);
  const item = itemFromProduct(p, target);
  if (swapUid) {
    const old = findItem(swapUid);
    item.qty = old?.qty || 1;
    st.items = st.items.map((i) => (i.uid === Number(swapUid) ? { ...item, slot: old.slot } : i));
  } else if (!slotOf(target)?.multi && st.items.some((i) => i.slot === target)) {
    // Ô chỉ 1 món: thay món cũ
    const old = st.items.find((i) => i.slot === target);
    st.items = st.items.map((i) => (i === old ? item : i));
  } else {
    const same = st.items.find((i) => i.product_id === item.product_id && i.slot === target);
    if (same) same.qty += 1;
    else st.items.push(item);
  }
  changed({ structure: true });
}

function addCustom() {
  st.items.push({ uid: uidSeq++, slot: "custom", product_id: null, sku: null, name: "", category: null, warranty: "", qty: 1, price: 0, cost: 0, stock: 0, priceEdited: true });
  changed({ structure: true });
  setTimeout(() => {
    const inputs = document.querySelectorAll('[data-slot="custom"] input[data-f="name"]');
    inputs[inputs.length - 1]?.focus();
  }, 30);
}

function setPriceMode(mode) {
  if (mode === st.priceMode) return;
  st.priceMode = mode;
  st.items.forEach((it) => {
    const p = it.product_id && productById.get(Number(it.product_id));
    if (p && !it.priceEdited) it.price = priceOf(p);
  });
  document.querySelectorAll("[data-qt-price]").forEach((b) => b.classList.toggle("active", b.dataset.qtPrice === mode));
  changed({ structure: true });
}

// ---------------- Khách hàng ----------------
function showCusSuggest(q) {
  const box = $("qt-cus-suggest");
  const n = norm(q).trim();
  if (n.length < 1) return (box.hidden = true);
  const list = customers
    .filter((c) => norm(`${c.name} ${c.phone} ${c.customer_code || ""}`).includes(n))
    .slice(0, 8);
  if (!list.length) return (box.hidden = true);
  box.innerHTML = list
    .map((c) => `<div data-cus="${c.id}"><b>${e(c.name)}</b><small>${e(c.phone || "")}${c.customer_type === "Khách thợ" ? " · Thợ" : ""}</small></div>`)
    .join("");
  box.hidden = false;
}
function chooseCustomer(c) {
  st.customer = { id: c.id, name: c.name || "", phone: c.phone || "" };
  $("qt-cus-name").value = st.customer.name;
  $("qt-cus-phone").value = st.customer.phone;
  $("qt-cus-suggest").hidden = true;
  if (c.customer_type === "Khách thợ" && st.priceMode !== "dealer") {
    setPriceMode("dealer");
    showCustomAlert("Khách thợ: đã chuyển sang giá thợ", "success");
  } else changed();
}

// ---------------- Lưu / mở ----------------
async function save() {
  const snap = snapshot();
  if (!snap.items.length) return showCustomAlert("Báo giá chưa có món nào", "warning");
  if (snap.items.some((i) => !i.name.trim())) return showCustomAlert("Có dòng tự nhập chưa ghi tên", "warning");
  try {
    const r = st.id ? await updateQuotation(st.id, snap) : await createQuotation(snap);
    st.id = r.data.id;
    st.code = r.data.code;
    st.created_at = r.data.created_at;
    st.dirty = false;
    localStorage.setItem(DRAFT_KEY, JSON.stringify(st));
    renderEditing();
    showCustomAlert(r.message, "success");
    refreshSaved();
    return r.data;
  } catch (err) {
    showCustomAlert(err.message, "error");
  }
}

async function confirmDiscard() {
  if (!st.dirty || !st.items.length) return true;
  return showConfirm({
    title: "Bỏ báo giá đang soạn?",
    message: "Báo giá hiện tại có thay đổi chưa lưu. Tiếp tục sẽ bỏ các thay đổi này.",
    confirmText: "Bỏ, tiếp tục",
    type: "warning",
  });
}

async function newQuote() {
  if (!(await confirmDiscard())) return;
  st = blank();
  clearDraft();
  renderAll();
  showView("build");
}

async function openSaved(id, { duplicate = false } = {}) {
  if (!(await confirmDiscard())) return;
  try {
    const q = await getQuotation(id);
    if (!products.length) await loadProducts();
    st = {
      ...blank(),
      id: duplicate ? null : q.id,
      code: duplicate ? null : q.code,
      status: duplicate ? "Mới" : q.status,
      created_at: duplicate ? null : q.created_at,
      title: q.title || "",
      customer: { id: q.customer_id, name: q.customer_name || "", phone: q.customer_phone || "" },
      priceMode: q.price_mode || "retail",
      items: (q.items || []).map((it) => {
        const p = it.product_id && productById.get(Number(it.product_id));
        return { ...it, uid: uidSeq++, stock: p ? Number(p.stock) || 0 : 0, priceEdited: false };
      }),
      discount: Number(q.discount) || 0,
      discMode: "amount",
      vat: Number(q.vat_percent) || 0,
      note: q.note || "",
      dirty: duplicate,
    };
    localStorage.setItem(DRAFT_KEY, JSON.stringify(st));
    renderAll();
    showView("build");
    if (duplicate) showCustomAlert(`Đã nhân bản ${q.code} — sửa rồi lưu thành báo giá mới`, "success");
  } catch (err) {
    showCustomAlert(err.message, "error");
  }
}

// ---------------- Danh sách đã lưu ----------------
async function refreshSaved() {
  try {
    savedList = await fetchQuotations($("qt-saved-search")?.value.trim() || "");
  } catch {
    savedList = [];
  }
  const cnt = $("qt-saved-count");
  if (cnt) cnt.textContent = savedList.length || "";
  renderSaved();
}

function renderSaved() {
  const tb = $("qt-saved-body");
  if (!tb) return;
  if (!savedList.length) {
    tb.innerHTML = `<tr><td colspan="7" class="qp-empty"><i class="fa-regular fa-folder-open"></i> Chưa có báo giá nào được lưu.</td></tr>`;
    return;
  }
  tb.innerHTML = savedList
    .map(
      (q) => `<tr data-open="${q.id}">
        <td><span class="qt-code">${e(q.code)}</span></td>
        <td>${new Date(q.created_at).toLocaleDateString("vi-VN")}</td>
        <td><b>${e(q.title || "—")}</b><div class="qp-muted" style="font-size:12px">${q.item_count || 0} món · ${q.price_mode === "dealer" ? "giá thợ" : "giá lẻ"}</div></td>
        <td>${e(q.customer_name || "—")}<div class="qp-muted" style="font-size:12px">${e(q.customer_phone || "")}</div></td>
        <td style="text-align:right"><b>${fmtMoney(q.total)}</b></td>
        <td><select class="qt-st" data-st="${e(q.status)}" data-status-id="${q.id}">${STATUSES.map((s) => `<option ${s === q.status ? "selected" : ""}>${s}</option>`).join("")}</select></td>
        <td><div class="qt-row-act">
          <button type="button" class="qp-icon-btn" data-dup="${q.id}" title="Nhân bản thành báo giá mới"><i class="fa-regular fa-copy"></i></button>
          <button type="button" class="qp-icon-btn" data-print-saved="${q.id}" title="In"><i class="fa-solid fa-print"></i></button>
          <button type="button" class="qp-icon-btn" data-img-saved="${q.id}" title="Tải ảnh PNG"><i class="fa-solid fa-image"></i></button>
          <button type="button" class="qp-icon-btn" data-open-btn="${q.id}" title="Mở để sửa"><i class="fa-solid fa-pen"></i></button>
          <button type="button" class="qp-icon-btn" data-del-saved="${q.id}" title="Xóa"><i class="fa-solid fa-trash"></i></button>
        </div></td>
      </tr>`,
    )
    .join("");
}

function showView(v) {
  document.querySelectorAll("[data-qt-view]").forEach((b) => b.classList.toggle("active", b.dataset.qtView === v));
  $("qt-view-build").hidden = v !== "build";
  $("qt-view-saved").hidden = v !== "saved";
  if (v === "saved") refreshSaved();
}

// ---------------- Chuyển sang bán hàng ----------------

async function toPos() {
  const real = st.items.filter((i) => i.product_id);
  if (!real.length) return showCustomAlert("Chưa có món nào lấy từ kho để bán", "warning");
  if (!products.length) await loadProducts();
  if (cart.length) {
    const ok = await showConfirm({
      title: "Giỏ hàng đang có hàng",
      message: `Giỏ bán hàng đang có ${cart.length} món. Thêm các món của báo giá vào chung giỏ?`,
      confirmText: "Thêm vào giỏ",
      type: "info",
    });
    if (!ok) return;
  }
  const skipped = [];
  for (const it of real) {
    const p = productById.get(Number(it.product_id));
    const stock = Number(p?.stock) || 0;
    if (!p || stock <= 0) {
      skipped.push(`${it.name} (hết hàng)`);
      continue;
    }
    addToCart(p, it.price);
    const line = cart.find((c) => c.sku === p.sku);
    if (line) {
      line.qty = Math.min(stock, (line.qty > 1 ? line.qty - 1 : 0) + it.qty);
      line.price = it.price;
      if (it.qty > stock) skipped.push(`${it.name} (chỉ còn ${stock})`);
    }
  }
  renderCart();
  const custom = st.items.filter((i) => !i.product_id);
  // Khách + giảm giá
  const nameEl = $("pos-cus-name");
  const phoneEl = $("pos-cus-phone");
  if (st.customer.phone && phoneEl) {
    phoneEl.value = st.customer.phone;
    phoneEl.dispatchEvent(new Event("input", { bubbles: true }));
  }
  if (st.customer.name && nameEl && !nameEl.value) nameEl.value = st.customer.name;
  const disc = $("cart-discount");
  const t = totals();
  if (disc && t.disc) {
    disc.value = fmtMoney(t.disc);
    disc.dispatchEvent(new Event("input", { bubbles: true }));
  }
  window.dispatchEvent(new Event("posCartChanged"));

  document.querySelector('.menu-item[data-target="page-pos"]')?.click();
  setTimeout(() => document.querySelector('.qv-pos .qp-tab[data-target="pos-sell-view"]')?.click(), 50);

  if (st.id && st.status !== "Đã chốt") {
    updateQuotation(st.id, { status: "Đã chốt" }).then(() => (st.status = "Đã chốt")).catch(() => {});
  }
  const notes = [];
  if (skipped.length) notes.push("Không thêm được: " + skipped.join(", "));
  if (custom.length) notes.push(`${custom.length} dòng tự nhập (dịch vụ) cần nhập tay vào hóa đơn`);
  showCustomAlert(notes.length ? notes.join(". ") : "Đã chuyển báo giá sang giỏ bán hàng", notes.length ? "warning" : "success");
}

// ---------------- Sự kiện ----------------
function bindEvents() {
  const root = document.querySelector(".qt-page");

  root.addEventListener("click", async (ev) => {
    const t = ev.target;
    const v = t.closest("[data-qt-view]");
    if (v) return showView(v.dataset.qtView);
    const pm = t.closest("[data-qt-price]");
    if (pm) return setPriceMode(pm.dataset.qtPrice);
    if (t.closest("#qt-btn-new")) return newQuote();
    const pk = t.closest("[data-pick]");
    if (pk) return pick(pk.dataset.pick);
    if (t.closest("#qt-btn-search-any")) return pick(null);
    if (t.closest("#qt-btn-add-custom") || t.closest("[data-add-custom]")) return addCustom();
    const sw = t.closest("[data-swap]");
    if (sw) return pick(findItem(sw.dataset.swap)?.slot, sw.dataset.swap);
    const del = t.closest("[data-del]");
    if (del) {
      st.items = st.items.filter((i) => i.uid !== Number(del.dataset.del));
      return changed({ structure: true });
    }
    const sync = t.closest("[data-sync]");
    if (sync) {
      ev.preventDefault();
      const it = findItem(sync.dataset.sync);
      const p = it && productById.get(Number(it.product_id));
      if (p) {
        it.price = priceOf(p);
        it.cost = Number(p.cost_price) || 0;
        changed({ structure: true });
      }
      return;
    }
    const step = t.closest("[data-step]");
    if (step) {
      const it = findItem(step.closest(".qt-item").dataset.uid);
      it.qty = Math.max(1, it.qty + Number(step.dataset.step));
      step.parentElement.querySelector("input").value = it.qty;
      return changed({ structure: true });
    }
    const dm = t.closest("[data-disc]");
    if (dm) {
      st.discMode = dm.dataset.disc;
      st.discount = 0;
      $("qt-discount").value = "0";
      document.querySelectorAll("[data-disc]").forEach((b) => b.classList.toggle("active", b === dm));
      return changed();
    }
    if (t.closest("#qt-toggle-profit")) {
      showProfit = !showProfit;
      return renderSide();
    }
    const cus = t.closest("[data-cus]");
    if (cus) {
      const c = customers.find((x) => String(x.id) === cus.dataset.cus);
      if (c) chooseCustomer(c);
      return;
    }
    if (t.closest("#qt-btn-save")) return save();
    if (t.closest("#qt-btn-print")) {
      const snap = snapshot();
      if (!snap.items.length) return showCustomAlert("Báo giá chưa có món nào", "warning");
      return printQuote(snap);
    }
    if (t.closest("#qt-btn-image")) {
      const snap = snapshot();
      if (!snap.items.length) return showCustomAlert("Báo giá chưa có món nào", "warning");
      return saveImage(snap, t.closest("#qt-btn-image"));
    }
    if (t.closest("#qt-btn-to-pos")) return toPos();

    // --- Danh sách đã lưu
    const dup = t.closest("[data-dup]");
    if (dup) return openSaved(dup.dataset.dup, { duplicate: true });
    const ps = t.closest("[data-print-saved]");
    if (ps) {
      const q = await getQuotation(ps.dataset.printSaved).catch(() => null);
      if (q) printQuote({ ...q, vat_amount: Math.round(((q.subtotal - q.discount) * q.vat_percent) / 100) });
      return;
    }
    const is = t.closest("[data-img-saved]");
    if (is) {
      const q = await getQuotation(is.dataset.imgSaved).catch(() => null);
      if (q) saveImage({ ...q, vat_amount: Math.round(((q.subtotal - q.discount) * q.vat_percent) / 100) }, is);
      return;
    }
    const ds = t.closest("[data-del-saved]");
    if (ds) {
      const q = savedList.find((x) => String(x.id) === ds.dataset.delSaved);
      const ok = await showConfirm({ title: "Xóa báo giá?", message: `Xóa ${q?.code || ""} – không khôi phục được.`, confirmText: "Xóa", type: "danger" });
      if (!ok) return;
      try {
        await deleteQuotation(ds.dataset.delSaved);
        if (String(st.id) === ds.dataset.delSaved) {
          st.id = null;
          st.code = null;
          st.dirty = true;
          renderEditing();
        }
        showCustomAlert("Đã xóa báo giá", "success");
        refreshSaved();
      } catch (err) {
        showCustomAlert(err.message, "error");
      }
      return;
    }
    const op = t.closest("[data-open-btn]") || (!t.closest("select, button") && t.closest("[data-open]"));
    if (op) return openSaved(op.dataset.openBtn || op.dataset.open);
  });

  root.addEventListener("input", (ev) => {
    const t = ev.target;
    if (t.id === "qt-title") return (st.title = t.value), changed();
    if (t.id === "qt-note") return (st.note = t.value), changed();
    if (t.id === "qt-cus-name") {
      st.customer = { ...st.customer, id: null, name: t.value };
      showCusSuggest(t.value);
      return changed();
    }
    if (t.id === "qt-cus-phone") {
      st.customer = { ...st.customer, id: null, phone: t.value };
      const digits = t.value.replace(/\D/g, "");
      const exact = digits.length >= 9 && customers.find((c) => String(c.phone || "").replace(/\D/g, "") === digits);
      if (exact) chooseCustomer(exact);
      return changed();
    }
    if (t.id === "qt-vat") return (st.vat = Number(t.value) || 0), changed();
    if (t.id === "qt-discount") {
      if (st.discMode === "percent") st.discount = Math.min(100, Number(t.value.replace(/[^0-9.]/g, "")) || 0);
      else {
        st.discount = parseMoney(t.value);
        const pos = t.value.length - t.selectionStart;
        t.value = st.discount ? fmtMoney(st.discount) : "";
        t.setSelectionRange(t.value.length - pos, t.value.length - pos);
      }
      return changed();
    }
    const row = t.closest(".qt-item");
    if (row) {
      const it = findItem(row.dataset.uid);
      if (!it) return;
      if (t.dataset.f === "name") it.name = t.value;
      if (t.dataset.f === "qty") it.qty = Math.max(1, parseInt(t.value.replace(/\D/g, ""), 10) || 1);
      if (t.dataset.f === "price") {
        it.price = parseMoney(t.value);
        it.priceEdited = true;
        const pos = t.value.length - t.selectionStart;
        t.value = it.price ? fmtMoney(it.price) : "";
        t.setSelectionRange(Math.max(0, t.value.length - pos), Math.max(0, t.value.length - pos));
        t.classList.toggle("zero", !it.price);
      }
      changed();
    }
  });

  // Ô SL: sửa xong mới vẽ lại (giữ con trỏ khi đang gõ)
  root.addEventListener("change", (ev) => {
    const t = ev.target;
    if (t.dataset?.f === "qty") renderSlots(), renderSide();
    if (t.matches?.(".qt-st[data-status-id]")) {
      t.dataset.st = t.value;
      updateQuotation(t.dataset.statusId, { status: t.value })
        .then(() => {
          if (String(st.id) === t.dataset.statusId) st.status = t.value;
          showCustomAlert(`Đã đổi trạng thái: ${t.value}`, "success");
        })
        .catch((err) => showCustomAlert(err.message, "error"));
    }
  });

  let searchTimer;
  $("qt-saved-search").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(refreshSaved, 250);
  });
  $("qt-cus-name").addEventListener("blur", () => setTimeout(() => ($("qt-cus-suggest").hidden = true), 150));

  // Ctrl+S lưu khi đang ở trang báo giá
  document.addEventListener("keydown", (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s" && $("page-quotes")?.classList.contains("active")) {
      ev.preventDefault();
      save();
    }
  });
}
