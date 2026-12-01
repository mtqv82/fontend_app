import { API_URL } from "./config.js";

export async function fetchServerInfo() {
  try {
    const res = await fetch(`${API_URL}/system/info`);
    if (!res.ok) throw new Error("Lỗi fetch thông tin server");
    return await res.json();
  } catch (error) {
    console.error("Lỗi lấy thông tin server:", error);
    return null;
  }
}
