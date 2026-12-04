import { API_URL } from "./config.js";

// Công nợ khách hàng
async function request(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Mất kết nối tới máy chủ");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Lỗi máy chủ (${res.status})`);
  return data;
}

const qs = (params) => {
  const p = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return p.length ? "?" + new URLSearchParams(p).toString() : "";
};

/** Danh sách khách đang nợ (tổng nợ, số HĐ, ngày nợ cũ nhất) */
export const fetchDebtors = () => request("/debts");
/** Chi tiết nợ 1 khách: hóa đơn còn nợ + lịch sử phiếu thu */
export const fetchCustomerDebt = (customerId) => request(`/debts/customer/${customerId}`);
/** Thu nợ: { customer_id, amount, payment_method, note, invoice_id? } -> { receipt } */
export const payDebtApi = (data) => request("/debts/pay", { method: "POST", body: data });
/** Lấy lại phiếu thu để in lại */
export const fetchReceipt = (code) => request(`/debts/receipt/${encodeURIComponent(code)}`);
/** Sổ thu nợ theo ngày */
export const fetchDebtPayments = (filters = {}) => request(`/debts/payments${qs(filters)}`);
