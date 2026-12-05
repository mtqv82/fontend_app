// GIÁ VỐN: mặc định làm mờ để khách đứng cạnh không đọc được.
// - Bấm vào số mờ (hoặc con mắt ở tiêu đề cột Giá vốn) -> hỏi MẬT KHẨU XEM GIÁ VỐN -> hiện mọi giá vốn trong N phút rồi tự mờ lại.
// - Khóa app (Ctrl+L / nút ổ khóa / tự khóa) thì mờ lại ngay. Muốn mờ lại trước hạn: bấm con mắt ở tiêu đề cột Giá vốn.
// - Hiện chỉ làm mờ ở trang Kho (bảng sản phẩm + dòng "vốn tồn"). Chỗ nào cần mờ thêm: class "qv-cost" (chữ/số hoặc ô nhập);
//   nút bật/tắt: thuộc tính data-cost-toggle.
// - Mật khẩu riêng (khác mật khẩu vào app), đổi trong Cài đặt -> Mật khẩu. Thẻ <body> có sẵn class "cost-hidden" nên không lộ lúc đang tải.
import { API_URL } from "./api/config.js";

const $ = (id) => document.getElementById(id);
const HIDDEN = "cost-hidden";

let revealMinutes = 2;
let hasPassword = null; // null: chưa hỏi máy chủ
let hideTimer = null;
let pending = null; // hộp hỏi mật khẩu đang mở
let resolveDialog = null;
let setupMode = false;

async function api(path, body) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(`${API_URL}/cost-lock${path}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, data };
  } finally {
    clearTimeout(t);
  }
}

async function loadStatus() {
  const r = await api("/status");
  if (!r.ok) throw new Error(r.data.error || "Lỗi máy chủ");
  hasPassword = !!r.data.has_password;
  revealMinutes = Number(r.data.reveal_minutes) || 2;
}

// ================== Hiện / ẩn ==================
export const costVisible = () => !document.body.classList.contains(HIDDEN);

function setVisible(on) {
  document.body.classList.toggle(HIDDEN, !on);
  clearTimeout(hideTimer);
  if (on) hideTimer = setTimeout(() => setVisible(false), revealMinutes * 60000);
}
export const hideCost = () => setVisible(false);

// ================== Hộp hỏi mật khẩu ==================
function buildUi() {
  document.body.insertAdjacentHTML(
    "beforeend",
    `<div class="cg-overlay" id="cg-dialog" hidden>
      <form class="cg-box" id="cg-form" role="dialog" aria-modal="true" aria-labelledby="cg-title" autocomplete="off">
        <span class="cg-ico"><i class="fa-solid fa-eye-low-vision"></i></span>
        <h3 id="cg-title">Xem giá vốn</h3>
        <p id="cg-sub"></p>
        <input type="password" id="cg-pass" class="cg-input" placeholder="Mật khẩu xem giá vốn" autocomplete="off" />
        <input type="password" id="cg-pass2" class="cg-input" placeholder="Nhập lại mật khẩu" autocomplete="off" hidden />
        <div class="cg-err" id="cg-err" role="alert"></div>
        <div class="cg-btns">
          <button type="button" class="qp-btn qp-btn-soft" id="cg-cancel">Hủy</button>
          <button type="submit" class="qp-btn qp-btn-primary" id="cg-ok">Xem giá vốn</button>
        </div>
        <small class="cg-foot" id="cg-foot"></small>
      </form>
    </div>`,
  );
}

function setDialogMode(setup, error = "") {
  setupMode = setup;
  $("cg-title").textContent = setup ? "Đặt mật khẩu xem giá vốn" : "Xem giá vốn";
  $("cg-sub").textContent = setup
    ? "Chưa có mật khẩu xem giá vốn. Đặt mật khẩu (ít nhất 4 ký tự). Mật khẩu này riêng, khác mật khẩu vào app."
    : `Nhập mật khẩu xem giá vốn. Giá vốn sẽ hiện ${revealMinutes} phút rồi tự ẩn.`;
  $("cg-pass2").hidden = !setup;
  $("cg-ok").textContent = setup ? "Đặt mật khẩu & xem" : "Xem giá vốn";
  $("cg-foot").textContent = setup ? "" : 'Quên mật khẩu: trên máy chủ xóa mục "cost_lock" trong lan-config.json rồi khởi động lại server.';
  $("cg-err").textContent = error;
  $("cg-pass").value = "";
  $("cg-pass2").value = "";
  setTimeout(() => $("cg-pass").focus(), 30);
}

function shake(msg) {
  $("cg-err").textContent = msg;
  const box = $("cg-form");
  box.classList.remove("cg-shake");
  void box.offsetWidth;
  box.classList.add("cg-shake");
}

function closeDialog(result) {
  $("cg-dialog").hidden = true;
  const r = resolveDialog;
  resolveDialog = null;
  r?.(result);
}

async function runDialog() {
  let error = "";
  try {
    await loadStatus();
  } catch {
    error = "Không kết nối được máy chủ.";
  }
  $("cg-dialog").hidden = false;
  setDialogMode(hasPassword === false, error);
  return new Promise((resolve) => (resolveDialog = resolve));
}

/** Hỏi mật khẩu (nếu đang ẩn). Trả về true khi giá vốn đang hiện. */
export function askReveal() {
  if (costVisible()) return Promise.resolve(true);
  if (!pending) pending = runDialog().finally(() => (pending = null));
  return pending;
}

async function submitDialog() {
  const pass = $("cg-pass").value;
  if (setupMode) {
    if (pass.length < 4) return shake("Mật khẩu cần ít nhất 4 ký tự.");
    if (pass !== $("cg-pass2").value) return shake("Hai lần nhập mật khẩu không giống nhau.");
  } else if (!pass) return shake("Nhập mật khẩu.");

  const ok = $("cg-ok");
  ok.disabled = true;
  try {
    const r = await api(setupMode ? "/setup" : "/unlock", { password: pass });
    if (!r.ok) {
      if (r.data.need_setup) {
        hasPassword = false;
        return setDialogMode(true, "Chưa có mật khẩu, hãy đặt mật khẩu mới.");
      }
      if (r.status === 409 && setupMode) {
        hasPassword = true;
        return setDialogMode(false, r.data.error);
      }
      $("cg-pass").value = "";
      return shake(r.data.error || "Sai mật khẩu.");
    }
    hasPassword = true;
    revealMinutes = Number(r.data.reveal_minutes) || revealMinutes;
    closeDialog(true);
    setVisible(true);
  } catch {
    shake("Không kết nối được máy chủ.");
  } finally {
    ok.disabled = false;
  }
}

// ================== Cài đặt: đặt / đổi mật khẩu, thời gian hiện ==================
async function fillSettings() {
  if (!$("st-sec-cost")) return;
  try {
    await loadStatus();
  } catch {
    return;
  }
  $("set-cost-current-row").hidden = !hasPassword;
  $("set-cost-new-label").textContent = hasPassword ? "Mật khẩu mới" : "Mật khẩu xem giá vốn *";
  $("set-cost-new").placeholder = hasPassword ? "Để trống nếu không đổi" : "Ít nhất 4 ký tự";
  $("set-cost-reveal").value = String(revealMinutes);
  $("st-cost-save").innerHTML = `<i class="fa-solid fa-key"></i> ${hasPassword ? "Lưu" : "Đặt mật khẩu"}`;
  $("st-cost-state").textContent = hasPassword ? "Đã đặt" : "Chưa đặt";
  $("st-cost-state").className = `st-cost-state ${hasPassword ? "on" : "off"}`;
}

async function saveSettings() {
  const msg = $("st-cost-msg");
  const say = (t, ok) => {
    msg.textContent = t;
    msg.className = `st-lock-msg ${ok ? "ok" : "err"}`;
  };
  const cur = $("set-cost-current").value;
  const next = $("set-cost-new").value;
  const next2 = $("set-cost-new2").value;
  const reveal = Number($("set-cost-reveal").value);
  if (hasPassword && !cur) return say("Nhập mật khẩu xem giá vốn hiện tại để lưu.", false);
  if (!hasPassword && !next) return say("Nhập mật khẩu xem giá vốn muốn đặt.", false);
  if (next || next2) {
    if (next.length < 4) return say("Mật khẩu mới cần ít nhất 4 ký tự.", false);
    if (next !== next2) return say("Hai lần nhập mật khẩu mới không giống nhau.", false);
  }
  try {
    const r = hasPassword
      ? await api("/change", { password: cur, new_password: next || undefined, reveal_minutes: reveal })
      : await api("/setup", { password: next, reveal_minutes: reveal });
    if (!r.ok) return say(r.data.error || "Không lưu được.", false);
    const wasSet = hasPassword;
    revealMinutes = Number(r.data.reveal_minutes) || revealMinutes;
    ["set-cost-current", "set-cost-new", "set-cost-new2"].forEach((id) => ($(id).value = ""));
    await fillSettings();
    say(!wasSet ? "Đã đặt mật khẩu xem giá vốn." : next ? "Đã đổi mật khẩu xem giá vốn." : "Đã lưu thời gian hiện giá vốn.", true);
  } catch {
    say("Không kết nối được máy chủ.", false);
  }
}

// ================== Khởi động ==================
export function initCostGuard() {
  document.body.classList.add(HIDDEN);
  buildUi();

  $("cg-form").addEventListener("submit", (e) => {
    e.preventDefault();
    submitDialog();
  });
  $("cg-cancel").addEventListener("click", () => closeDialog(false));
  $("cg-dialog").addEventListener("mousedown", (e) => e.target.id === "cg-dialog" && closeDialog(false));
  // Phím trong hộp không lọt ra ngoài (vd. đang mở hóa đơn: Enter = lưu/in, Escape = đóng hóa đơn)
  $("cg-dialog").addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      closeDialog(false);
    }
  });

  // Bấm vào giá vốn đang mờ -> hỏi mật khẩu; chặn luôn nhấp đúp (sửa ô) khi chưa mở
  const guarded = (e) => (costVisible() ? null : e.target.closest?.(".qv-cost, [data-cost]"));
  for (const type of ["mousedown", "dblclick", "click"]) {
    document.addEventListener(
      type,
      (e) => {
        const toggle = type === "click" && e.target.closest?.("[data-cost-toggle]");
        if (toggle) {
          e.preventDefault();
          return costVisible() ? hideCost() : askReveal();
        }
        const el = guarded(e);
        if (!el) return;
        e.preventDefault();
        e.stopPropagation();
        if (type === "click") askReveal().then((ok) => ok && el.matches("input, textarea") && el.focus());
      },
      true,
    );
  }
  // Tab vào ô nhập giá vốn khi đang ẩn -> đẩy ra, hỏi mật khẩu.
  // Thêm chặn gõ phím: phòng trường hợp không có focusin (cửa sổ chưa được chọn) mà con trỏ vẫn nằm trong ô.
  const costInput = (el) => !costVisible() && el?.matches?.("input.qv-cost, textarea.qv-cost");
  const pushOut = (el) => {
    el.blur();
    askReveal().then((ok) => ok && el.focus());
  };
  document.addEventListener("focusin", (e) => costInput(e.target) && pushOut(e.target), true);
  document.addEventListener(
    "keydown",
    (e) => {
      if (!costInput(e.target) || ["Tab", "Shift", "Escape"].includes(e.key)) return;
      e.preventDefault();
      pushOut(e.target);
    },
    true,
  );

  // Khóa app: mờ lại ngay, đóng luôn hộp hỏi mật khẩu nếu đang mở
  window.addEventListener("qv-app-locked", () => {
    if (!$("cg-dialog").hidden) closeDialog(false);
    hideCost();
  });

  // Cài đặt
  document.addEventListener("click", (e) => {
    if (e.target.closest("#st-cost-save")) return saveSettings();
    if (e.target.closest('.menu-item[data-target="page-settings"]')) setTimeout(fillSettings, 50);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && /^set-cost-/.test(e.target.id || "")) {
      e.preventDefault();
      saveSettings();
    }
  });
}
