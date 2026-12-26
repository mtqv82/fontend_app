// Tiện ích dùng chung cho trang Nhập hàng & Thu mua
import { fetchProducts } from "../api/products.js";
import { escapeHtml, fmtMoney } from "../utils/utils.js";

export const TYPE_LABELS = {
  PURCHASE: "Nhập từ NCC",
  BUYBACK: "Thu mua đồ cũ",
};

export const MOVEMENT_LABELS = {
  OPENING: "Tồn đầu kỳ",
  CREATE: "Tạo sản phẩm",
  PURCHASE: "Nhập NCC",
  BUYBACK: "Thu mua",
  PURCHASE_CANCEL: "Hủy phiếu nhập",
  PURCHASE_EDIT: "Sửa phiếu nhập",
  SALE: "Bán hàng",
  RETURN: "Khách trả hàng",
  INVOICE_EDIT: "Sửa hóa đơn",
  ADJUST: "Điều chỉnh tay",
  IMPORT: "Nhập Excel",
  STOCKTAKE: "Kiểm kê",
};

export const money = (n) => `${fmtMoney(n)} đ`;
export { parseMoney, moneyToWords } from "../utils/utils.js";

export function fmtDateTime(d) {
  if (!d) return "";
  const dt = new Date(d);
  if (isNaN(dt)) return String(d);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(dt.getDate())}/${p(dt.getMonth() + 1)}/${dt.getFullYear()} ${p(dt.getHours())}:${p(dt.getMinutes())}`;
}

export const debounce = (fn, ms = 300) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};

// ---- Danh sách sản phẩm (để tìm nhanh), tải lại sau mỗi lần nhập kho ----
let productCache = null;
export async function getProducts(force = false) {
  if (!productCache || force) {
    const rows = await fetchProducts();
    productCache = Array.isArray(rows) ? rows : [];
  }
  return productCache;
}
export const invalidateProducts = () => {
  productCache = null;
};

const normalize = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase();

/**
 * Gắn ô tìm sản phẩm có gợi ý.
 * @param {HTMLInputElement} input
 * @param {HTMLUListElement} list
 * @param {(product) => void} onPick
 * @param {{ autoSelect?: boolean, exclude?: (product) => boolean }} [options]
 *   autoSelect = false: Enter không tự lấy gợi ý đầu (ô vừa tìm vừa gõ tên tự do)
 */
export function attachProductSuggest(input, list, onPick, { autoSelect = true, exclude } = {}) {
  let matches = [];
  let active = -1;

  const close = () => {
    list.style.display = "none";
    active = -1;
  };

  const render = () => {
    if (!matches.length) {
      list.innerHTML = `<li style="cursor: default; color: #94a3b8">Không tìm thấy sản phẩm</li>`;
    } else {
      list.innerHTML = matches
        .map(
          (p, i) => `<li class="po-sg ${i === active ? "is-active" : ""}" data-i="${i}">
            <div class="po-sg-main">
              <div class="po-sg-name">${escapeHtml(p.name)}</div>
              <div class="po-sg-meta">
                <span class="po-sg-sku">${escapeHtml(p.sku)}</span>
                ${p.item_condition ? `<span class="po-sg-cond">${escapeHtml(p.item_condition)}</span>` : ""}
                <span class="po-sg-cost">Vốn ${fmtMoney(p.cost_price)}đ</span>
              </div>
            </div>
            <span class="po-sg-stock ${Number(p.stock) > 0 ? "" : "is-zero"}">Tồn ${escapeHtml(p.stock)}</span>
          </li>`,
        )
        .join("");
    }
    list.style.display = "block";
  };

  const search = debounce(async () => {
    const q = normalize(input.value.trim());
    if (!q) return close();
    const words = q.split(/\s+/);
    const products = await getProducts();
    matches = products
      .filter((p) => {
        if (exclude?.(p)) return false;
        const hay = normalize(`${p.name} ${p.sku} ${p.brand || ""} ${p.serial_numbers || ""}`);
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 12);
    active = autoSelect && matches.length ? 0 : -1;
    render();
  }, 150);

  input.addEventListener("input", search);
  input.addEventListener("focus", () => input.value.trim() && search());
  input.addEventListener("keydown", (e) => {
    if (list.style.display === "none") return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!matches.length) return;
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
      render();
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault();
      onPick(matches[active]);
      close();
    } else if (e.key === "Escape") {
      close();
    }
  });
  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-i]");
    if (!li) return;
    e.preventDefault();
    onPick(matches[Number(li.dataset.i)]);
    close();
  });
  input.addEventListener("blur", () => setTimeout(close, 150));
}

// Số tiền bằng chữ (in phiếu thu mua)
