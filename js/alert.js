import { escapeHtml } from "./utils/utils.js";
import { takeServerError } from "./api/config.js";

export function showCustomAlert(
  message,
  type = "warning",
  title = "Thông báo",
) {
  const container = document.getElementById("custom-alert-container");

  // Báo lỗi chung chung ("Có lỗi xảy ra…") ngay sau khi máy chủ trả lỗi -> ghép câu lỗi thật của máy chủ vào
  if (type === "error") {
    const srv = takeServerError();
    message = String(message ?? "");
    if (srv && !message.includes(srv)) message = `${message.replace(/[\s!.:]+$/, "")}: ${srv}`;
  }

  let iconClass = "fa-circle-exclamation warning";
  if (type === "success") iconClass = "fa-circle-check success";
  if (type === "error") iconClass = "fa-circle-xmark error";

  container.innerHTML = `
        <div class="custom-alert-overlay" id="custom-alert-overlay">
            <div class="custom-alert-box">
                <div class="alert-icon ${type}"><i class="fa-solid ${iconClass}"></i></div>
                <h3 class="alert-title">${escapeHtml(title)}</h3>
                <p class="alert-message">${escapeHtml(message)}</p>
            </div>
        </div>
    `;

  setTimeout(() => {
    const overlay = document.getElementById("custom-alert-overlay");
    if (overlay) overlay.classList.add("show");
  }, 10);

  setTimeout(() => {
    const overlay = document.getElementById("custom-alert-overlay");
    if (overlay) {
      overlay.classList.remove("show");

      setTimeout(() => {
        container.innerHTML = "";
      }, 400);
    }
  }, type === "error" ? 5000 : 3000);
}

/**
 * Hộp xác nhận cùng kiểu với thông báo (thay cho window.confirm).
 * @returns {Promise<boolean>} true nếu bấm nút đồng ý
 */
export function showConfirm({
  title = "Xác nhận",
  message = "",
  confirmText = "Đồng ý",
  cancelText = "Hủy",
  type = "warning", // warning | danger | info
} = {}) {
  return new Promise((resolve) => {
    const icons = {
      warning: "fa-circle-question",
      danger: "fa-triangle-exclamation",
      info: "fa-circle-info",
    };
    const wrap = document.createElement("div");
    wrap.className = "qv-confirm-overlay";
    wrap.innerHTML = `
      <div class="qv-confirm-box qv-confirm-${type}" role="dialog" aria-modal="true">
        <div class="qv-confirm-icon"><i class="fa-solid ${icons[type] || icons.warning}"></i></div>
        <h3 class="qv-confirm-title">${escapeHtml(title)}</h3>
        <div class="qv-confirm-message">${escapeHtml(message)}</div>
        <div class="qv-confirm-actions">
          <button type="button" class="qv-confirm-cancel">${escapeHtml(cancelText)}</button>
          <button type="button" class="qv-confirm-ok">${escapeHtml(confirmText)}</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add("show"));

    const ok = wrap.querySelector(".qv-confirm-ok");
    const close = (result) => {
      document.removeEventListener("keydown", onKey, true);
      wrap.classList.remove("show");
      setTimeout(() => wrap.remove(), 200);
      resolve(result);
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(false); }
      if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); close(true); }
    };
    document.addEventListener("keydown", onKey, true);
    ok.addEventListener("click", () => close(true));
    wrap.querySelector(".qv-confirm-cancel").addEventListener("click", () => close(false));
    wrap.addEventListener("mousedown", (e) => e.target === wrap && close(false));
    ok.focus();
  });
}
