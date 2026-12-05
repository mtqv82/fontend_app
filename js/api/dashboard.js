import { API_URL } from "./config.js";

/**
 * Số liệu trang Tổng quan. Ngày dạng "YYYY-MM-DD", tính cả 2 đầu.
 * prevFrom/prevTo: kỳ để so sánh (không bắt buộc).
 */
export async function fetchDashboard({ from, to, prevFrom, prevTo }, { signal } = {}) {
  const qs = new URLSearchParams({ from, to });
  if (prevFrom && prevTo) {
    qs.set("prev_from", prevFrom);
    qs.set("prev_to", prevTo);
  }
  const res = await fetch(`${API_URL}/dashboard?${qs}`, { signal });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 404) throw new Error("Máy chủ chưa có chức năng Tổng quan — hãy cập nhật & khởi động lại máy chủ");
    throw new Error(data.error || `Lỗi máy chủ (${res.status})`);
  }
  return data;
}
