import { BASE_URL, withAuth } from "../api/config.js";

export let allWarranties = [];

export function setWarranties(data) {
  allWarranties = data || [];
}

export function parseImageList(imageUrls) {
  if (!imageUrls) return [];
  if (Array.isArray(imageUrls)) return imageUrls;
  try {
    const parsed = JSON.parse(imageUrls);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

export const imageSrc = (img) =>
  withAuth(String(img).startsWith("http") ? img : `${BASE_URL}/uploads/warranties/${img}`);

export const STATUSES = [
  "Mới tiếp nhận",
  "Đang xử lý",
  "Đang gửi hãng",
  "Đang sửa chữa",
  "Đã xong",
  "Đã trả khách",
];
export const STATUS_LABEL = { "Đã xong": "Xong – chờ trả" };

export function statusClass(s) {
  if (s === "Đang xử lý" || s === "Đang sửa chữa") return "wv-st-proc";
  if (s === "Đang gửi hãng") return "wv-st-vendor";
  if (s === "Đã xong") return "wv-st-ready";
  if (s === "Đã trả khách") return "wv-st-done";
  return "wv-st-new";
}

/** Phiếu còn đang giữ máy của khách */
export const isOpen = (w) => w.status !== "Đã trả khách";
/** Chưa xong mà đã qua ngày hẹn trả */
export function isOverdue(w) {
  if (!w.return_date || w.status === "Đã xong" || w.status === "Đã trả khách") return false;
  const d = new Date(w.return_date);
  d.setHours(23, 59, 59, 0);
  return d.getTime() < Date.now();
}

/** yyyy-mm-dd theo giờ máy (không lệch múi giờ như toISOString) */
export function toDateInput(d) {
  if (!d) return "";
  const x = new Date(d);
  if (isNaN(x)) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
}

export const fmtDay = (d) => (d ? new Date(d).toLocaleDateString("vi-VN") : "");
