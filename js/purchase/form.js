// Tab "Phiếu nhập mới": nhập từ NCC hoặc thu mua đồ cũ
import { fetchCategories, fetchBrands } from "../api/products.js";
import { createPurchase, fetchSuppliers, fetchSellers } from "../api/purchases.js";
import { showCustomAlert, showConfirm } from "../alert.js";
import { escapeHtml, fmtMoney } from "../utils/utils.js";
import { attachProductSuggest, invalidateProducts, money, parseMoney } from "./shared.js";

const CONDITIONS = ["Mới 100%", "Like New 99%", "Hàng Cũ (2nd)"];

let poType = "PURCHASE";
let items = [];
let seq = 0;
let paidTouched = false;
let noteTouched = false; // nhân viên tự gõ ghi chú -> không tự điền đè
let categories = [];
let suppliers = [];
let sellers = [];
let onSaved = () => {};

const $ = (id) => document.getElementById(id);

export function initPurchaseForm({ onSavedCallback } = {}) {
  if (onSavedCallback) onSaved = onSavedCallback;

  document.querySelectorAll(".po-type-btn").forEach((btn) =>
    btn.addEventListener("click", () => setType(btn.dataset.poType)),
  );

  attachProductSuggest($("po-product-search"), $("po-product-suggest"), (p) => {
    addExistingItem(p);
    $("po-product-search").value = "";
  });
  $("po-add-new-item").addEventListener("click", addNewItem);

  attachSellerSuggest($("po-partner-name"), $("po-seller-suggest-name"));
  attachSellerSuggest($("po-partner-phone"), $("po-seller-suggest-phone"));

  const tbody = $("po-items-tbody");
  tbody.addEventListener("input", onItemInput);
  tbody.addEventListener("change", onItemInput);
  tbody.addEventListener("focusout", (e) => {
    if (e.target.classList.contains("po-money")) e.target.value = fmtMoney(parseMoney(e.target.value)) || "";
  });
  tbody.addEventListener("click", (e) => {
    const btn = e.target.closest(".po-remove");
    if (!btn) return;
    items = items.filter((it) => it.key !== Number(btn.dataset.key));
    renderItems();
  });

  $("po-note").addEventListener("input", () => (noteTouched = true));
  $("po-paid").addEventListener("input", () => {
    paidTouched = true;
    updateTotals();
  });
  $("po-paid").addEventListener("blur", (e) => (e.target.value = fmtMoney(parseMoney(e.target.value))));
  $("po-reset").addEventListener("click", async () => {
    if (
      items.length &&
      !(await showConfirm({
        title: "Làm lại phiếu?",
        message: "Xóa hết nội dung phiếu đang nhập.",
        confirmText: "Xóa hết",
        type: "danger",
      }))
    )
      return;
    resetForm();
  });
  $("po-save").addEventListener("click", save);

  loadLookups();
  renderItems();
}

export async function loadLookups() {
  const [cats, brands, sups, sels] = await Promise.all([
    fetchCategories(),
    fetchBrands(),
    fetchSuppliers().catch(() => []),
    fetchSellers().catch(() => []),
  ]);
  sellers = sels || [];
  categories = (cats || []).map((c) => c.name ?? c).filter(Boolean);
  const nameOf = (b) => b.name ?? b;

  let dl = $("po-brand-list");
  if (!dl) {
    dl = document.createElement("datalist");
    dl.id = "po-brand-list";
    document.body.appendChild(dl);
  }
  dl.innerHTML = (brands || []).map((b) => `<option value="${escapeHtml(nameOf(b))}">`).join("");
  $("po-supplier-list").innerHTML = (sups || []).map((s) => `<option value="${escapeHtml(s.name)}">`).join("");
  suppliers = sups || [];
}

const plain = (s) =>
  String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").toLowerCase();

// Gợi ý người bán cũ (chỉ ở phiếu thu mua) khi gõ tên hoặc số điện thoại; chọn thì điền cả 4 ô
function attachSellerSuggest(input, list) {
  let matches = [];
  let active = -1;
  const close = () => {
    list.style.display = "none";
    active = -1;
  };
  const render = () => {
    list.innerHTML = matches
      .map(
        (s, i) => `<li class="po-sg ${i === active ? "is-active" : ""}" data-i="${i}">
          <span class="po-sg-avatar"><i class="fa-solid fa-user"></i></span>
          <div class="po-sg-main">
            <div class="po-sg-name">${escapeHtml(s.name)}</div>
            <div class="po-sg-meta">
              ${s.phone ? `<span class="po-sg-sku"><i class="fa-solid fa-phone"></i> ${escapeHtml(s.phone)}</span>` : `<span class="po-sg-none">Chưa có SĐT</span>`}
              ${s.address ? `<span class="po-sg-addr" title="${escapeHtml(s.address)}"><i class="fa-solid fa-location-dot"></i> ${escapeHtml(s.address)}</span>` : ""}
            </div>
          </div>
          <span class="po-sg-hint">Người bán cũ</span>
        </li>`,
      )
      .join("");
    list.style.display = matches.length ? "block" : "none";
  };
  const pick = (s) => {
    $("po-partner-name").value = s.name || "";
    $("po-partner-phone").value = s.phone || "";
    $("po-partner-idcard").value = s.id_card || "";
    $("po-partner-address").value = s.address || "";
    close();
  };
  const search = () => {
    const raw = input.value.trim();
    if (poType !== "BUYBACK" || !raw) return close();
    const isPhone = input === $("po-partner-phone");
    const q = isPhone ? raw.replace(/\D/g, "") : plain(raw);
    if (!q) return close();
    matches = sellers
      .filter((s) => (isPhone ? String(s.phone || "").replace(/\D/g, "").includes(q) : plain(s.name).includes(q)))
      .slice(0, 8);
    active = matches.length ? 0 : -1;
    render();
  };
  input.addEventListener("input", search);
  input.addEventListener("focus", search);
  input.addEventListener("blur", () => setTimeout(close, 150));
  input.addEventListener("keydown", (e) => {
    if (list.style.display === "none") return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
      render();
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault();
      pick(matches[active]);
    } else if (e.key === "Escape") close();
  });
  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-i]");
    if (!li) return;
    e.preventDefault();
    pick(matches[Number(li.dataset.i)]);
  });
}

function setType(type) {
  poType = type === "BUYBACK" ? "BUYBACK" : "PURCHASE";
  document.querySelectorAll(".po-type-btn").forEach((b) => b.classList.toggle("active", b.dataset.poType === poType));
  const isBuy = poType === "BUYBACK";
  document.querySelector(".po-container").classList.toggle("is-buyback", isBuy);
  $("po-partner-title").textContent = isBuy ? "Thông tin người bán" : "Thông tin nhà cung cấp";
  $("po-partner-name-label").textContent = isBuy ? "Họ tên người bán *" : "Tên nhà cung cấp *";
  $("po-partner-name").setAttribute("list", isBuy ? "" : "po-supplier-list");
  $("po-debt-label").textContent = isBuy ? "Còn nợ người bán" : "Còn nợ NCC";
  $("po-save").innerHTML = `<i class="fa-solid fa-floppy-disk"></i> ${isBuy ? "Lưu phiếu thu mua" : "Lưu phiếu & nhập kho"}`;
  // Hàng mới chưa sửa tình trạng -> theo loại phiếu
  items.forEach((it) => {
    if (!it.sku && !it.conditionTouched) it.condition = isBuy ? "Hàng Cũ (2nd)" : "Mới 100%";
  });
  renderItems();
}

function addExistingItem(p) {
  const dup = items.find((it) => it.sku === p.sku);
  if (dup) {
    dup.qty += 1;
    renderItems();
    return;
  }
  items.push({
    key: ++seq,
    sku: p.sku,
    name: p.name,
    category: p.category,
    brand: p.brand,
    condition: p.item_condition,
    stock: p.stock,
    qty: 1,
    cost_price: Number(p.cost_price) || 0,
    cost_price_now: Number(p.cost_price) || 0,
    retail_price: 0,
    retail_now: Number(p.retail_price) || 0,
    serials: "",
  });
  renderItems();
}

function addNewItem() {
  items.push({
    key: ++seq,
    sku: null,
    name: "",
    category: "",
    brand: "",
    condition: poType === "BUYBACK" ? "Hàng Cũ (2nd)" : "Mới 100%",
    qty: 1,
    cost_price: 0,
    retail_price: 0,
    serials: "",
  });
  renderItems();
  const rows = $("po-items-tbody").querySelectorAll("tr[data-key]");
  rows[rows.length - 1]?.querySelector('[data-f="name"]')?.focus();
}

const serialCount = (s) => String(s || "").split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean).length;

function renderItems() {
  const tbody = $("po-items-tbody");
  if (!items.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="empty-state">Chưa có món nào. Tìm hàng có sẵn ở ô trên hoặc bấm "Hàng mới".</td></tr>`;
    updateTotals();
    return;
  }
  const catOptions = (sel) =>
    `<option value="">-- Danh mục --</option>` +
    categories.map((c) => `<option ${c === sel ? "selected" : ""}>${escapeHtml(c)}</option>`).join("");
  const condOptions = (sel) => CONDITIONS.map((c) => `<option ${c === sel ? "selected" : ""}>${c}</option>`).join("");

  tbody.innerHTML = items
    .map((it) => {
      const nameCell = it.sku
        ? `<div class="po-item-name"><span class="po-tag po-tag-old">Có sẵn</span><b>${escapeHtml(it.name)}</b>
             <small>${escapeHtml(it.sku)} · đang tồn ${escapeHtml(it.stock)} · vốn hiện tại ${fmtMoney(it.cost_price_now)}</small></div>`
        : `<div class="po-stack"><span><span class="po-tag po-tag-new">Hàng mới</span></span>
             <input type="text" data-f="name" value="${escapeHtml(it.name)}" placeholder="Tên sản phẩm *" /></div>`;
      const catCell = it.sku
        ? `<small>${escapeHtml(it.category || "")}<br>${escapeHtml(it.brand || "")}</small>`
        : `<div class="po-stack"><select data-f="category">${catOptions(it.category)}</select>
             <input type="text" data-f="brand" list="po-brand-list" value="${escapeHtml(it.brand)}" placeholder="Hãng" /></div>`;
      const condCell = it.sku
        ? `<small>${escapeHtml(it.condition || "")}</small>`
        : `<select data-f="condition">${condOptions(it.condition)}</select>`;
      const retailPh = it.sku ? `Giữ ${fmtMoney(it.retail_now)}` : "Giá bán";
      return `<tr data-key="${it.key}">
        <td>${nameCell}</td>
        <td>${catCell}</td>
        <td>${condCell}</td>
        <td><input type="number" min="1" data-f="qty" value="${it.qty}" /></td>
        <td><input type="text" class="po-money" inputmode="numeric" data-f="cost_price" value="${it.cost_price ? fmtMoney(it.cost_price) : ""}" placeholder="0" /></td>
        <td><input type="text" class="po-money" inputmode="numeric" data-f="retail_price" value="${it.retail_price ? fmtMoney(it.retail_price) : ""}" placeholder="${retailPh}" /></td>
        <td><textarea rows="1" data-f="serials" placeholder="Không bắt buộc">${escapeHtml(it.serials)}</textarea></td>
        <td class="po-line-total" data-line-total>${money(it.qty * it.cost_price)}</td>
        <td><button class="po-remove" data-key="${it.key}" title="Bỏ món này"><i class="fa-solid fa-trash"></i></button></td>
      </tr>`;
    })
    .join("");
  updateTotals();
}

function onItemInput(e) {
  const f = e.target.dataset.f;
  const tr = e.target.closest("tr[data-key]");
  if (!f || !tr) return;
  const it = items.find((x) => x.key === Number(tr.dataset.key));
  if (!it) return;
  const v = e.target.value;
  if (f === "qty") it.qty = Math.max(0, parseInt(v) || 0);
  else if (f === "cost_price" || f === "retail_price") it[f] = parseMoney(v);
  else if (f === "serials") {
    it.serials = v;
    // Có serial -> số lượng = số serial
    const n = serialCount(v);
    if (n > 0) {
      it.qty = n;
      const q = tr.querySelector('[data-f="qty"]');
      if (q) q.value = n;
    }
    e.target.rows = Math.min(6, Math.max(1, v.split("\n").length));
  } else {
    it[f] = v;
    if (f === "condition") it.conditionTouched = true;
  }
  tr.querySelector("[data-line-total]").textContent = money(it.qty * it.cost_price);
  updateTotals();
}

/**
 * Thu mua: ghi chú tự điền mã ngắn cho từng món = NGÀYTHÁNG + giá (đơn vị chục nghìn) + số lượng.
 * VD hôm nay 14/12, main H610, giá 300.000đ, SL 2 -> "1412302" (1412 | 30 | 2). Nhiều món -> cách nhau bằng dấu cách.
 */
function autoNote() {
  if (noteTouched) return;
  let text = "";
  if (poType === "BUYBACK") {
    const d = new Date();
    const day = `${String(d.getDate()).padStart(2, "0")}${String(d.getMonth() + 1).padStart(2, "0")}`;
    text = items
      .filter((it) => it.qty > 0 && it.cost_price > 0)
      .map((it) => `${day}${Math.round(it.cost_price / 1000) / 10}${it.qty}`)
      .join(" ");
  }
  $("po-note").value = text;
}

function updateTotals() {
  autoNote();
  const total = items.reduce((s, it) => s + it.qty * it.cost_price, 0);
  const qty = items.reduce((s, it) => s + it.qty, 0);
  if (!paidTouched) $("po-paid").value = fmtMoney(total);
  const paid = Math.min(total, parseMoney($("po-paid").value));
  $("po-sum-qty").textContent = qty;
  $("po-sum-total").textContent = money(total);
  $("po-sum-debt").textContent = money(total - paid);
}

function resetForm() {
  items = [];
  paidTouched = false;
  noteTouched = false;
  ["po-partner-name", "po-partner-phone", "po-partner-idcard", "po-partner-address", "po-note", "po-product-search"].forEach(
    (id) => ($(id).value = ""),
  );
  $("po-payment-method").selectedIndex = 0;
  renderItems();
}

async function save() {
  const isBuy = poType === "BUYBACK";
  const partnerName = $("po-partner-name").value.trim();
  if (!partnerName) {
    $("po-partner-name").focus();
    return showCustomAlert(isBuy ? "Chưa nhập tên người bán." : "Chưa nhập nhà cung cấp.", "warning");
  }
  if (!items.length) return showCustomAlert("Phiếu chưa có món hàng nào.", "warning");
  for (const it of items) {
    if (!it.sku && !it.name.trim()) return showCustomAlert("Có món hàng mới chưa nhập tên.", "warning");
    if (!it.sku && !it.category) return showCustomAlert(`Chọn danh mục cho "${it.name}".`, "warning");
    if (it.qty <= 0) return showCustomAlert(`Số lượng của "${it.name}" phải lớn hơn 0.`, "warning");
    if (
      !it.cost_price &&
      !(await showConfirm({
        title: "Giá nhập bằng 0",
        message: `"${it.name}" có giá nhập 0 đ. Vẫn lưu?`,
        confirmText: "Vẫn lưu",
      }))
    )
      return;
  }

  const total = items.reduce((s, it) => s + it.qty * it.cost_price, 0);
  const paid = Math.min(total, parseMoney($("po-paid").value));
  const isNewSupplier = !isBuy && !suppliers.some((s) => s.name === partnerName);
  const msg =
    `${isBuy ? "Người bán" : "Nhà cung cấp"}: ${partnerName}${isNewSupplier ? " (mới, sẽ thêm vào danh sách)" : ""}\n` +
    `Số món: ${items.length} · Tổng tiền: ${money(total)}\n` +
    `Đã trả: ${money(paid)}` +
    (total - paid > 0 ? `\nCòn nợ: ${money(total - paid)}` : "");
  const okSave = await showConfirm({
    title: isBuy ? "Lưu phiếu thu mua?" : "Lưu phiếu nhập kho?",
    message: msg,
    confirmText: "Lưu phiếu",
    type: "info",
  });
  if (!okSave) return;

  const btn = $("po-save");
  btn.disabled = true;
  try {
    const res = await createPurchase({
      type: poType,
      partner: {
        name: partnerName,
        phone: $("po-partner-phone").value.trim(),
        id_card: isBuy ? $("po-partner-idcard").value.trim() : "",
        address: isBuy ? $("po-partner-address").value.trim() : "",
      },
      items: items.map((it) => ({
        sku: it.sku || undefined,
        name: it.name.trim(),
        category: it.category,
        brand: (it.brand || "").trim(),
        condition: it.condition,
        qty: it.qty,
        cost_price: it.cost_price,
        retail_price: it.retail_price,
        serials: it.serials,
      })),
      paid_amount: paid,
      payment_method: $("po-payment-method").value,
      note: $("po-note").value.trim(),
    });
    showCustomAlert(`${res.message}. Đã cộng vào kho.`, "success", "Thành công");
    resetForm();
    invalidateProducts();
    loadLookups();
    onSaved(res);
  } catch (err) {
    showCustomAlert(err.message, "error", "Không lưu được phiếu");
  } finally {
    btn.disabled = false;
  }
}
