import { API_URL } from "./config.js";

export async function fetchCustomerHistory(customerId, phone) {
  try {
    const params = new URLSearchParams();
    if (customerId && customerId !== "null") params.append("customerId", customerId);
    if (phone && phone !== "null") params.append("phone", phone);

    const res = await fetch(`${API_URL}/invoices/history?${params.toString()}`);

    if (!res.ok) return [];
    return await res.json();
  } catch (error) {
    console.error("Lỗi lấy lịch sử KH:", error);
    return [];
  }
}

export async function fetchInvoiceDetail(id) {
  try {
    const res = await fetch(`${API_URL}/invoices/${id}`);
    if (!res.ok) return [];
    return await res.json();
  } catch (error) {
    console.error("Lỗi lấy chi tiết HĐ:", error);
    return [];
  }
}
export async function returnInvoiceItemsApi(invoiceId, itemsToReturn) {
  try {
    const res = await fetch(`${API_URL}/invoices/return`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ invoiceId, itemsToReturn }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Lỗi từ server");
    return data;
  } catch (error) {
    console.error("Lỗi khi trả hàng:", error);
    return { success: false, error: error.message };
  }
}

export async function updateInvoiceField(id, field, value, extra = {}) {
  try {
    const res = await fetch(`${API_URL}/invoices/${id}/field`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ field, value, ...extra }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Lỗi từ server");
    return data;
  } catch (error) {
    console.error(`Lỗi khi cập nhật trường ${field}:`, error);
    return { success: false, error: error.message };
  }
}