// file: utils.js

export const fmtMoney = (n) => (Number(n) || 0).toLocaleString("vi-VN");

export const fmtDate = (d) => {
  if (!d) return "";
  const dt = new Date(d);
  if (isNaN(dt)) return d;
  const day = String(dt.getDate()).padStart(2, "0");
  const month = String(dt.getMonth() + 1).padStart(2, "0");
  const year = dt.getFullYear();
  return `${day}/${month}/${year}`;
};

export const stripHtml = (html) => String(html || "").replace(/<[^>]*>?/gm, "").trim();

export const escapeAttr = (str) => String(str || "").replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Escape chuỗi trước khi chèn vào HTML (nội dung thẻ hoặc giá trị thuộc tính). */
export const escapeHtml = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** "1.250.000 đ" -> 1250000 */
export const parseMoney = (v) => Number(String(v ?? "").replace(/[^0-9]/g, "")) || 0;

/** Mã hóa đơn in trên phiếu: tiền tố ở Cài đặt + số hóa đơn đủ 6 chữ số. VD: invoiceCode(128, "HD") = "HD-000128" */
export const invoiceCode = (id, prefix) => `${String(prefix || "").trim().toUpperCase() || "HD"}-${String(id).padStart(6, "0")}`;

/** Đọc số tiền thành chữ (in phiếu) */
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
