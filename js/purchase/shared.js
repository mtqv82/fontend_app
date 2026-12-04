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
  SALE: "Bán hàng",
  RETURN: "Khách trả hàng",
  INVOICE_EDIT: "Sửa hóa đơn",
  ADJUST: "Điều chỉnh tay",
  IMPORT: "Nhập Excel",
};

export const money = (n) => `${fmtMoney(n)} đ`;
export const parseMoney = (v) => Number(String(v ?? "").replace(/[^0-9]/g, "")) || 0;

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
 */
export function attachProductSuggest(input, list, onPick) {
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
          (p, i) => `<li data-i="${i}" style="${i === active ? "background:#eef2ff" : ""}">
            <span class="po-sg-stock">Tồn ${escapeHtml(p.stock)}</span>
            ${escapeHtml(p.name)}<small>${escapeHtml(p.sku)} · ${escapeHtml(p.item_condition || "")} · vốn ${fmtMoney(p.cost_price)}</small>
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
        const hay = normalize(`${p.name} ${p.sku} ${p.brand || ""} ${p.serial_numbers || ""}`);
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 12);
    active = matches.length ? 0 : -1;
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
export function moneyToWords(n) {
  n = Math.round(Number(n) || 0);
  if (n === 0) return "Không đồng";
  const digits = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
  const read3 = (num, full) => {
    const h = Math.floor(num / 100), t = Math.floor((num % 100) / 10), u = num % 10;
    const out = [];
    if (full || h > 0) out.push(digits[h], "trăm");
    if (t > 1) {
      out.push(digits[t], "mươi");
      if (u === 1) out.push("mốt");
      else if (u === 5) out.push("lăm");
      else if (u > 0) out.push(digits[u]);
    } else if (t === 1) {
      out.push("mười");
      if (u === 5) out.push("lăm");
      else if (u > 0) out.push(digits[u]);
    } else if (u > 0) {
      if (full || h > 0) out.push("lẻ");
      out.push(digits[u]);
    }
    return out.join(" ");
  };
  const units = ["", "nghìn", "triệu", "tỷ"];
  const groups = [];
  while (n > 0) {
    groups.push(n % 1000);
    n = Math.floor(n / 1000);
  }
  const parts = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    if (groups[i] === 0) continue;
    // nhóm 1 tỷ trở lên lặp lại đơn vị "tỷ"
    const unit = i >= 3 ? units[(i % 3) || 3] + (i > 3 ? " tỷ" : "") : units[i];
    parts.push(read3(groups[i], i < groups.length - 1) + (unit ? " " + unit : ""));
  }
  const s = parts.join(" ").replace(/\s+/g, " ").trim() + " đồng";
  return s.charAt(0).toUpperCase() + s.slice(1);
}
