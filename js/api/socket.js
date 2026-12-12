// Một kết nối Socket.IO dùng chung cho cả trang.
// Thư viện client được tải từ chính backend (/socket.io/socket.io.min.js)
// nên luôn khớp phiên bản server và không cần Internet.
import { BASE_URL, getAuthCredential, APP_VERSION, tryUpgradeHttps } from "./config.js";

let socketPromise = null;

function loadSocketIoClient() {
  if (typeof window.io === "function") return Promise.resolve(window.io);

  return new Promise((resolve, reject) => {
    // Electron bật nodeIntegration: bản UMD sẽ gán vào module.exports thay vì window.io.
    // Tạm ẩn module/exports trong lúc tải để thư viện gắn vào window.
    const savedModule = window.module;
    const savedExports = window.exports;
    window.module = undefined;
    window.exports = undefined;
    const restore = () => {
      window.module = savedModule;
      window.exports = savedExports;
    };

    const script = document.createElement("script");
    script.src = `${BASE_URL}/socket.io/socket.io.min.js`;
    script.onload = () => {
      restore();
      if (typeof window.io === "function") resolve(window.io);
      else reject(new Error("Không khởi tạo được Socket.IO client"));
    };
    script.onerror = () => {
      restore();
      reject(new Error(`Không tải được Socket.IO từ ${BASE_URL}`));
    };
    document.head.appendChild(script);
  });
}

/** Trả về Promise<Socket> — luôn là cùng một kết nối. */
export function getSocket() {
  if (!socketPromise) {
    socketPromise = loadSocketIoClient()
      .then((io) => {
        const socket = io(BASE_URL, { auth: (cb) => cb({ key: getAuthCredential(), v: APP_VERSION }) });
        // Máy chủ bật "chỉ HTTPS" mà máy này còn http -> chuyển sang https
        socket.on("connect_error", (err) => {
          if (err?.message === "https_required") tryUpgradeHttps({ force: true });
        });
        return socket;
      })
      .catch((err) => {
        console.error("[Socket]", err.message);
        socketPromise = null; // cho phép thử lại lần sau
        throw err;
      });
  }
  return socketPromise;
}

/**
 * Đăng ký nhiều sự kiện socket. Trả về hàm hủy đăng ký (gọi được cả khi socket chưa kết nối xong).
 * @param {Record<string, Function>} handlers
 */
export function onSocketEvents(handlers) {
  let cancelled = false;
  let socketRef = null;

  getSocket()
    .then((socket) => {
      if (cancelled) return;
      socketRef = socket;
      for (const [event, fn] of Object.entries(handlers)) socket.on(event, fn);
    })
    .catch(() => {});

  return () => {
    cancelled = true;
    if (socketRef) {
      for (const [event, fn] of Object.entries(handlers)) socketRef.off(event, fn);
    }
  };
}
