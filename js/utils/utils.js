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
