import { API_URL } from "./config.js";

export async function uploadWarrantyImage(file, ticketCode) {
  try {
    const formData = new FormData();

    formData.append("image", file);
    formData.append("ticket_code", ticketCode);

    const res = await fetch(`${API_URL}/warranties/upload-image`, {
      method: "POST",

      body: formData,
    });

    const data = await res.json();
    return data;
  } catch (error) {
    console.error("Lỗi khi tải ảnh:", error);
    return { success: false, error: error.message };
  }
}
