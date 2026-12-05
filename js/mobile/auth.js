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
  overlay.className = "m-pin";
  overlay.innerHTML = `
    <form>
      <img src="./assets/logo.png" alt="" />
      <h2>Nhập mã PIN</h2>
      <p>Xem mã PIN trong Cài đặt trên máy tính chính</p>
      <input type="password" inputmode="numeric" autocomplete="one-time-code" aria-label="Mã PIN" required />
      <p class="pin-err" role="alert"></p>
      <button type="submit">Đăng nhập</button>
    </form>`;
  document.body.appendChild(overlay);

  const form = overlay.querySelector("form");
  const input = overlay.querySelector("input");
  const err = overlay.querySelector(".pin-err");
  const btn = overlay.querySelector("button");
  input.focus();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    btn.disabled = true;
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
    } finally {
      btn.disabled = false;
    }
  });
}
