import { escapeHtml, fmtMoney } from "../utils/utils.js";
import { updateProductFieldApi } from "../api.js";
import { showCustomAlert } from "../alert.js";
import { allProducts, loadAndRenderTable } from "../product.js";
import { openDeleteModal } from "./product-delete.js";
import { initPosPage } from "../pos.js";
import { refreshSupplierList } from "./product-filter.js";

const PAGE_SIZES = [20, 50, 100, 200];
const MONEY_FIELDS = ["cost_price", "dealer_price", "retail_price", "stock"];

let view = []; // danh sách sau khi lọc
let page = 1;
let pageSize = Number(localStorage.getItem("qv_inv_page_size")) || 50;
if (!PAGE_SIZES.includes(pageSize)) pageSize = 50;

// Bộ lọc đăng ký vào đây để sau khi sửa ô thì lọc lại mà không mất trang/bộ lọc đang chọn
let refilter = null;
export const setRefilter = (fn) => (refilter = fn);
const rerender = () => (refilter ? refilter({ keepPage: true }) : renderTableData(allProducts, { keepPage: true }));

/**
 * Hiển thị danh sách sản phẩm (đã lọc) theo trang.
 * @param {Array} productsToRender
 * @param {{keepPage?: boolean}} [opts] giữ nguyên trang hiện tại (sau khi sửa / tải lại)
 */
export function renderTableData(productsToRender, { keepPage = false } = {}) {
  view = productsToRender || [];
  if (!keepPage) page = 1;
  renderPage();
}

function condClass(c) {
  const s = String(c || "").toLowerCase();
  if (s.includes("like")) return "likenew";
  if (s.includes("cũ") || s.includes("2nd")) return "old";
  return "new";
}

function renderPage() {
  const tbody = document.getElementById("inventory-tbody");
  const totalSpan = document.getElementById("total-items");
  const sumSpan = document.getElementById("inv-sum");
  if (totalSpan) totalSpan.textContent = view.length;
  if (sumSpan) {
    const qty = view.reduce((s, p) => s + (Number(p.stock) || 0), 0);
    const value = view.reduce((s, p) => s + (Number(p.stock) || 0) * (Number(p.cost_price) || 0), 0);
    sumSpan.innerHTML = `· ${fmtMoney(qty)} cái · vốn tồn <span class="qv-cost" title="Bấm để xem (cần mật khẩu xem giá vốn)">${fmtMoney(value)} đ</span>`;
  }
  if (!tbody) return;

  const pages = Math.max(1, Math.ceil(view.length / pageSize));
  page = Math.min(Math.max(1, page), pages);
  const start = (page - 1) * pageSize;
  const rows = view.slice(start, start + pageSize);

  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="14" class="empty-state">Không tìm thấy sản phẩm nào!</td></tr>';
  } else {
    // cost: ô giá vốn (data-cost) -> đang ẩn thì bấm vào hỏi mật khẩu (js/cost-guard.js)
    const cell = (p, field, content, cls = "", cost = false) =>
      `<td class="editable-cell ${cls}" data-id="${p.id}" data-field="${field}"${cost ? " data-cost" : ""} title="${cost ? "Giá vốn: bấm để xem (cần mật khẩu) · nhấp đúp để sửa" : "Nhấp đúp để sửa"}">${content}</td>`;
    tbody.innerHTML = rows
      .map((p, i) => {
        const stock = Number(p.stock) || 0;
        const cond = p.item_condition || p.condition || "";
        return `<tr class="${stock <= 0 ? "inv-row-out" : ""}">
          <td class="inv-idx">${start + i + 1}</td>
          ${cell(p, "name", `<b>${escapeHtml(p.name)}</b><span class="inv-sku">${p.brand ? `<span class="inv-brand">${escapeHtml(p.brand)}</span>` : ""}${escapeHtml(p.sku)}</span>`, "inv-name")}
          ${cell(p, "serial_numbers", p.serial_numbers ? escapeHtml(p.serial_numbers) : '<span class="inv-muted">—</span>', "inv-sn")}
          ${cell(p, "category", escapeHtml(p.category))}
          ${cell(p, "brand", p.brand ? escapeHtml(p.brand) : '<span class="inv-muted">—</span>')}
          ${cell(p, "supplier_name", p.supplier_name ? escapeHtml(p.supplier_name) : '<span class="inv-muted">—</span>', "inv-supplier")}
          ${cell(p, "item_condition", `<span class="inv-cond ${condClass(cond)}">${escapeHtml(cond)}</span>`)}
          ${cell(p, "stock", `<span class="inv-stock ${stock <= 0 ? "out" : ""}">${stock}</span>`, "inv-num")}
          ${cell(p, "cost_price", `<i class="fa-solid fa-lock cg-lock"></i><span class="qv-cost">${fmtMoney(p.cost_price)}</span>`, "inv-num inv-cost", true)}
          ${cell(p, "dealer_price", fmtMoney(p.dealer_price), "inv-num inv-price-dealer")}
          ${cell(p, "retail_price", fmtMoney(p.retail_price), "inv-num inv-price-retail")}
          ${cell(p, "warranty", escapeHtml(p.warranty))}
          ${cell(p, "note", escapeHtml(p.note), "inv-note")}
          <td><button class="btn btn-delete" data-id="${p.id}" title="Xóa"><i class="fa-solid fa-trash"></i></button></td>
        </tr>`;
      })
      .join("");
  }

  // Tooltip đầy đủ cho serial dài
  tbody.querySelectorAll(".inv-sn").forEach((td) => (td.title = td.textContent));
  renderPager(pages, start, rows.length);
  bindTableEvents();
}

function renderPager(pages, start, count) {
  const pager = document.getElementById("inv-pager");
  if (!pager) return;
  if (!view.length) {
    pager.innerHTML = "";
    return;
  }

  // Dãy số trang rút gọn: 1 … 4 5 [6] 7 8 … 20
  const nums = [];
  for (let n = 1; n <= pages; n++) {
    if (n === 1 || n === pages || Math.abs(n - page) <= 2) nums.push(n);
    else if (nums[nums.length - 1] !== "…") nums.push("…");
  }
  const btn = (label, target, { active = false, disabled = false, title = "" } = {}) =>
    `<button data-page="${target}" class="${active ? "active" : ""}" ${disabled ? "disabled" : ""} title="${title}">${label}</button>`;

  pager.innerHTML = `
    <div>Hiển thị <b>${start + 1}–${start + count}</b> trong <b>${view.length}</b> sản phẩm</div>
    <div class="inv-pages">
      ${btn('<i class="fa-solid fa-angles-left"></i>', 1, { disabled: page === 1, title: "Trang đầu" })}
      ${btn('<i class="fa-solid fa-angle-left"></i>', page - 1, { disabled: page === 1, title: "Trang trước" })}
      ${nums.map((n) => (n === "…" ? '<span class="inv-gap">…</span>' : btn(n, n, { active: n === page }))).join("")}
      ${btn('<i class="fa-solid fa-angle-right"></i>', page + 1, { disabled: page === pages, title: "Trang sau" })}
      ${btn('<i class="fa-solid fa-angles-right"></i>', pages, { disabled: page === pages, title: "Trang cuối" })}
    </div>
    <label class="inv-page-size">Mỗi trang
      <select id="inv-page-size">${PAGE_SIZES.map((s) => `<option ${s === pageSize ? "selected" : ""}>${s}</option>`).join("")}</select>
    </label>`;
}

// Gắn sự kiện 1 lần cho bảng & thanh phân trang (ủy quyền sự kiện, không gắn từng ô)
let bound = false;
function bindTableEvents() {
  if (bound) return;
  const tbody = document.getElementById("inventory-tbody");
  const pager = document.getElementById("inv-pager");
  if (!tbody || !pager) return;
  bound = true;

  tbody.addEventListener("dblclick", (e) => {
    const cell = e.target.closest(".editable-cell");
    if (cell && !cell.querySelector("input")) startInlineEdit(cell);
  });
  tbody.addEventListener("click", (e) => {
    const del = e.target.closest(".btn-delete");
    if (del) openDeleteModal(parseInt(del.dataset.id));
  });

  pager.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-page]");
    if (!b || b.disabled) return;
    page = Number(b.dataset.page);
    renderPage();
    document.querySelector(".inv-table-container")?.scrollIntoView({ block: "start", behavior: "smooth" });
  });
  pager.addEventListener("change", (e) => {
    if (e.target.id !== "inv-page-size") return;
    const first = (page - 1) * pageSize; // giữ sản phẩm đầu trang đang xem
    pageSize = Number(e.target.value);
    localStorage.setItem("qv_inv_page_size", pageSize);
    page = Math.floor(first / pageSize) + 1;
    renderPage();
  });
}

function startInlineEdit(cell) {
  const productId = cell.dataset.id;
  const fieldName = cell.dataset.field;
  const product = allProducts.find((p) => p.id == productId);
  if (!product) return;

  let rawValue = product[fieldName] ?? "";
  if (fieldName === "item_condition") rawValue = product.item_condition || product.condition || "";

  cell.innerHTML = "";
  const input = document.createElement("input");
  input.type = "text";
  input.value = rawValue;
  input.className = "inline-edit-input";
  if (cell.hasAttribute("data-cost")) input.classList.add("qv-cost"); // hết giờ xem giá vốn khi đang sửa -> ô cũng mờ
  if (fieldName === "supplier_name") input.setAttribute("list", "inv-supplier-list"); // gợi ý tên NCC
  if (fieldName === "brand") input.setAttribute("list", "inv-brand-list");
  input.style.width = "100%";
  input.style.minWidth = fieldName === "name" ? "250px" : "90px";
  input.style.boxSizing = "border-box";
  cell.appendChild(input);
  input.focus();
  input.select();

  let isSaving = false;
  const saveEdit = async () => {
    if (isSaving) return;
    isSaving = true;

    let newValue = input.value.trim();
    if (newValue === "" && MONEY_FIELDS.includes(fieldName)) newValue = "0";
    if (newValue == rawValue) return rerender();

    input.disabled = true;
    if (await updateProductFieldApi(productId, fieldName, newValue)) {
      if (fieldName === "supplier_name") refreshSupplierList(); // có thể vừa tạo NCC mới
      if (MONEY_FIELDS.includes(fieldName)) product[fieldName] = newValue.replace(/\D/g, "");
      else product[fieldName] = newValue;
      showCustomAlert("Cập nhật thành công!", "success");
      initPosPage();
      // Sửa serial làm đổi tồn kho trên máy chủ -> tải lại cho khớp
      if (fieldName === "serial_numbers") return loadAndRenderTable();
    } else {
      showCustomAlert("Lỗi lưu dữ liệu!", "error");
    }
    rerender();
  };

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") saveEdit();
    if (e.key === "Escape") {
      isSaving = true;
      rerender();
    }
  });
  input.addEventListener("blur", saveEdit);
}
