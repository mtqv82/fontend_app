// Màn hình nhập PIN cho điện thoại. Hiện ra khi máy chủ trả 401.
import { API_URL, saveAuthCredential } from "../api/config.js";

let shown = false;

export function initMobileAuth() {
  window.addEventListener("qv-auth-required", showPinLogin);
}

function showPinLogin() {
  if (shown) return;
  shown = true;

  const overlay = document.createElement("div");
  overlay.style.cssText =
    "position:fixed;inset:0;z-index:99999;background:#0f172a;display:flex;align-items:center;justify-content:center;padding:24px;";
  overlay.innerHTML = `
    <form style="background:#fff;border-radius:16px;padding:28px 22px;width:100%;max-width:340px;text-align:center;font-family:sans-serif;">
      <i class="fa-solid fa-lock" style="font-size:36px;color:#2563eb;"></i>
      <h2 style="margin:12px 0 4px;font-size:20px;color:#0f172a;">Nhập mã PIN</h2>
      <p style="margin:0 0 16px;color:#64748b;font-size:14px;">Xem PIN trong Cài đặt trên máy chủ</p>
      <input type="password" inputmode="numeric" autocomplete="one-time-code" required
        style="width:100%;box-sizing:border-box;font-size:24px;letter-spacing:8px;text-align:center;padding:12px;border:1px solid #cbd5e1;border-radius:10px;" />
      <p class="pin-err" style="color:#ef4444;font-size:14px;min-height:20px;margin:10px 0;"></p>
      <button type="submit" style="width:100%;padding:13px;font-size:16px;font-weight:bold;border:none;border-radius:10px;background:#2563eb;color:#fff;">Đăng nhập</button>
    </form>`;
  document.body.appendChild(overlay);

  const form = overlay.querySelector("form");
  const input = overlay.querySelector("input");
  const err = overlay.querySelector(".pin-err");
  input.focus();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    try {
      const res = await fetch(`${API_URL}/auth/mobile-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: input.value.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        err.textContent = data.error || "Đăng nhập thất bại";
        input.select();
        return;
      }
      saveAuthCredential(data.token);
      window.location.reload(); // tải lại để socket kết nối bằng token mới
    } catch {
      err.textContent = "Mất kết nối tới máy chủ";
    }
  });
}
