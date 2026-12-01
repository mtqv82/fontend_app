// const host = window.location.hostname;

// // 1. Xuất ra biến BASE_URL để lấy link gốc gọi ảnh & socket
// export const BASE_URL =
//   host === "localhost" || host === "127.0.0.1"
//     ? "http://localhost:3456"
//     : "http://SERVER-QUOCVUONG:3456";

// // 2. Xuất ra biến API_URL để gọi dữ liệu (nối thêm /api)
// // export const API_URL = `${BASE_URL}/api`;
// export const API_URL = `192.168.1.207:3456/api`;
// 1. Gắn cứng URL gốc để gọi ảnh và socket (vì IP đã cố định)
export const BASE_URL = "http://192.168.1.207:3456";

// 2. Xuất ra biến API_URL để gọi dữ liệu (nối thêm /api)
export const API_URL = `${BASE_URL}/api`;
