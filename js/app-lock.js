// MẬT KHẨU VÀO APP: màn hình khóa phủ toàn bộ app (có sẵn trong index.html nên không lộ giá khi đang tải).
// - Lần đầu: đặt mật khẩu. Sau đó: nhập mật khẩu mới vào được.
// - Đã mở khóa thì giữ đến khi tắt app (sessionStorage). Bấm nút ổ khóa / Ctrl+L để khóa ngay.
// - Tự khóa khi không dùng N phút (chỉnh trong Cài đặt).
import { API_URL, IS_SERVED_BY_BACKEND, getSavedServerUrl, saveServerUrl, saveAuthCredential, getAuthCredential, getDevice, isDeviceToken } from "./api/config.js";
import { ensureDevice } from "./api/device.js";

const SESSION_KEY = "qv_unlocked";
const $ = (id) => document.getElementById(id);

let mode = "loading"; // loading | setup | unlock | conn | open
let idleMinutes = 10;
let waitTimer = null; // máy đang chờ duyệt / bị chặn: hỏi lại máy chủ định kỳ
let reRegistered = false;
let needReload = false; // vừa đổi sang mã riêng / vừa được duyệt: các trang đã tải lúc chưa có quyền -> tải lại 1 lần
let lastActive = Date.now();

const isLocked = () => mode !== "open";

async function api(path, body) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(`${API_URL}/app-lock${path}`, {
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

function setApp(locked) {
  const app = document.querySelector(".app-container");
  if (app) app.inert = locked;
  $("app-lock")?.classList.toggle("al-hidden", !locked);
}

function show(next, { sub, error = "" } = {}) {
  mode = next;
  setApp(next !== "open");
  if (next === "open") return;
  const form = $("al-form");
  const conn = $("al-conn");
  form.hidden = !(next === "setup" || next === "unlock");
  conn.hidden = next !== "conn";
  $("al-pass2-row").hidden = next !== "setup";
  $("al-err").textContent = error;
  $("al-title").textContent = next === "setup" ? "Đặt mật khẩu vào app" : "Máy tính Quốc Vượng";
  $("al-submit").textContent = next === "setup" ? "Đặt mật khẩu & vào app" : "Mở khóa";
  $("al-sub").textContent =
    sub ??
    (next === "setup"
      ? "Lần đầu sử dụng: đặt mật khẩu (ít nhất 4 ký tự) để khách không tự mở app xem giá."
      : next === "unlock"
        ? "Nhập mật khẩu để vào phần mềm quản lý."
        : "Đang kết nối máy chủ...");
  $("al-foot").textContent =
    next === "unlock"
      ? "Quên mật khẩu: trên máy chủ, xóa mục \"app_lock\" trong file lan-config.json rồi khởi động lại server."
      : "";
  $("al-pass").value = "";
  $("al-pass2").value = "";
  if (next === "conn") {
    $("al-server").value = getSavedServerUrl() || "";
    const cred = getAuthCredential();
    $("al-key").value = isDeviceToken(cred) ? "" : cred; // mã riêng của máy: không hiện ra
    $("al-server").hidden = IS_SERVED_BY_BACKEND;
    const lbl = document.querySelector('label[for="al-server"]');
    if (lbl) lbl.hidden = IS_SERVED_BY_BACKEND;
  }
  setTimeout(() => (next === "conn" ? (IS_SERVED_BY_BACKEND ? $("al-key") : $("al-server")) : $("al-pass"))?.focus(), 50);
}

// ---- Trang trí màn khóa: đồng hồ, lời chào, trạng thái kết nối, Caps Lock ----
const DAYS = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
function tickClock() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  if ($("al-hm")) $("al-hm").textContent = `${p(d.getHours())}:${p(d.getMinutes())}`;
  if ($("al-sec")) $("al-sec").textContent = p(d.getSeconds());
  if ($("al-date")) $("al-date").textContent = `${DAYS[d.getDay()]}, ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
  const h = d.getHours();
  if ($("al-hello"))
    $("al-hello").textContent = h < 11 ? "Chào buổi sáng" : h < 14 ? "Chào buổi trưa" : h < 18 ? "Chào buổi chiều" : "Chào buổi tối";
}

// kind: ok | wait | bad
function setStatus(kind, text) {
  const el = $("al-status");
  if (!el) return;
  el.className = `al-status ${kind}`;
  el.querySelector("span").textContent = text;
}

// Hình nền màn khóa: bấm nút góc dưới để đổi, máy nhớ lựa chọn
const BGS = [
  ["neon", "Neon"],
  ["aurora", "Cực quang"],
  ["sunrise", "Bình minh"],
  ["tech", "Công nghệ"],
];
const BG_KEY = "qv_lock_bg";
function applyBg(i) {
  const [id, name] = BGS[(i + BGS.length) % BGS.length];
  $("app-lock").dataset.bg = id;
  if ($("al-bg-name")) $("al-bg-name").textContent = name;
  try {
    localStorage.setItem(BG_KEY, id);
  } catch {}
}
function initBg() {
  let saved = "neon";
  try {
    saved = localStorage.getItem(BG_KEY) || "neon";
  } catch {}
  applyBg(Math.max(0, BGS.findIndex(([id]) => id === saved)));
  $("al-bg-btn")?.addEventListener("click", () => {
    applyBg(BGS.findIndex(([id]) => id === $("app-lock").dataset.bg) + 1);
  });
}

function checkCaps(e) {
  if (!e.getModifierState || !$("al-caps")) return;
  const on = e.getModifierState("CapsLock");
  if (/^al-pass2?$/.test(e.target?.id || "")) $("al-caps").hidden = !on;
}

function shake(msg) {
  $("al-err").textContent = msg;
  const box = document.querySelector(".al-box");
  box.classList.remove("al-shake");
  void box.offsetWidth;
  box.classList.add("al-shake");
}

function waitAgain(ms) {
  clearTimeout(waitTimer);
  waitTimer = setTimeout(loadStatus, ms);
}

async function loadStatus() {
  clearTimeout(waitTimer);
  try {
    const before = getAuthCredential();
    await ensureDevice(); // lần đầu / vừa nhập mã chung: tạo mã riêng + xin kết nối
    if (getAuthCredential() !== before) needReload = true;
    const r = await api("/status");
    if (r.status === 401) {
      // Máy chủ đã xóa máy này (hoặc lâu không dùng): xin kết nối lại bằng mã đang có, 1 lần
      if (r.data.code === "UNKNOWN" && getDevice() && !reRegistered) {
        reRegistered = true;
        await ensureDevice({ force: true });
        return loadStatus();
      }
      setStatus("wait", "Chưa có mã kết nối");
      return show("conn", { sub: "Máy này chưa có mã kết nối tới máy chủ. Nhập mã kết nối chung (xem trong Cài đặt trên máy chủ)." });
    }
    if (r.status === 403 && r.data.code === "DEVICE_PENDING") {
      needReload = true;
      waitAgain(5000);
      setStatus("wait", "Đang chờ máy chủ duyệt");
      return show("conn", {
        sub: "Máy này đang chờ duyệt. Nhờ người dùng máy đã kết nối vào Cài đặt → Thiết bị bấm Duyệt (tự vào app khi được duyệt), hoặc nhập mã kết nối chung bên dưới để vào ngay.",
      });
    }
    if (r.status === 403 && r.data.code === "DEVICE_BLOCKED") {
      needReload = true;
      waitAgain(60000);
      setStatus("bad", "Máy này đã bị chặn");
      return show("conn", { sub: "Máy này đã bị chặn, không dùng được phần mềm. Liên hệ chủ cửa hàng." });
    }
    if (!r.ok) throw new Error(r.data.error || "Lỗi máy chủ");
    if (needReload) return location.reload();
    setStatus("ok", "Đã kết nối máy chủ");
    idleMinutes = Number(r.data.idle_minutes) || 0;
    fillSettings();
    if (!r.data.has_password) {
      sessionStorage.removeItem(SESSION_KEY);
      return show("setup");
    }
    if (sessionStorage.getItem(SESSION_KEY) === "1") return show("open");
    show("unlock");
  } catch {
    setStatus("bad", "Mất kết nối máy chủ");
    show("conn", {
      sub: IS_SERVED_BY_BACKEND
        ? "Không kết nối được máy chủ. Kiểm tra server đã bật chưa rồi bấm thử lại."
        : "Không kết nối được máy chủ. Kiểm tra server đã bật chưa, hoặc sửa địa chỉ máy chủ bên dưới.",
    });
  }
}

export function lockApp() {
  window.dispatchEvent(new Event("qv-app-locked")); // giá vốn đang hiện -> mờ lại
  if (mode === "open") {
    sessionStorage.removeItem(SESSION_KEY);
    show("unlock");
  }
}

async function submit() {
  const pass = $("al-pass").value;
  const btn = $("al-submit");
  if (mode === "setup") {
    if (pass.length < 4) return shake("Mật khẩu cần ít nhất 4 ký tự.");
    if (pass !== $("al-pass2").value) return shake("Hai lần nhập mật khẩu không giống nhau.");
  } else if (!pass) return shake("Nhập mật khẩu.");

  btn.disabled = true;
  try {
    if (mode === "setup") {
      const r = await api("/setup", { password: pass });
      if (!r.ok) return shake(r.data.error || "Không đặt được mật khẩu.");
    } else {
      const r = await api("/unlock", { password: pass });
      if (!r.ok) {
        $("al-pass").value = "";
        return shake(r.data.error || "Sai mật khẩu.");
      }
    }
    sessionStorage.setItem(SESSION_KEY, "1");
    lastActive = Date.now();
    show("open");
  } catch {
    shake("Không kết nối được máy chủ.");
  } finally {
    btn.disabled = false;
  }
}

// ---------------- Cài đặt: đổi mật khẩu / thời gian tự khóa ----------------
function fillSettings() {
  const sel = $("set-lock-idle");
  if (sel) sel.value = String(idleMinutes);
}

async function saveSettings() {
  const msg = $("st-lock-msg");
  const say = (t, ok) => {
    msg.textContent = t;
    msg.className = `st-lock-msg ${ok ? "ok" : "err"}`;
  };
  const cur = $("set-lock-current").value;
  const next = $("set-lock-new").value;
  const next2 = $("set-lock-new2").value;
  const idle = Number($("set-lock-idle").value);
  if (!cur) return say("Nhập mật khẩu hiện tại để lưu.", false);
  if (next || next2) {
    if (next.length < 4) return say("Mật khẩu mới cần ít nhất 4 ký tự.", false);
    if (next !== next2) return say("Hai lần nhập mật khẩu mới không giống nhau.", false);
  }
  try {
    const r = await api("/change", { password: cur, new_password: next || undefined, idle_minutes: idle });
    if (!r.ok) return say(r.data.error || "Không lưu được.", false);
    idleMinutes = Number(r.data.idle_minutes) || 0;
    ["set-lock-current", "set-lock-new", "set-lock-new2"].forEach((id) => ($(id).value = ""));
    say(next ? "Đã đổi mật khẩu." : "Đã lưu thời gian tự khóa.", true);
  } catch {
    say("Không kết nối được máy chủ.", false);
  }
}

// ---------------- Khởi động ----------------
export function initAppLock() {
  if (!$("app-lock")) return;
  setApp(true);
  tickClock();
  initBg();
  setInterval(() => !$("app-lock").classList.contains("al-hidden") && tickClock(), 1000);
  ["keydown", "keyup"].forEach((ev) => $("app-lock").addEventListener(ev, checkCaps));
  $("app-lock").addEventListener("focusout", () => $("al-caps") && ($("al-caps").hidden = true));

  // Đang khóa: chặn mọi phím tắt của app (F9 thanh toán, Ctrl+S...), chỉ cho gõ trong màn hình khóa
  window.addEventListener(
    "keydown",
    (e) => {
      if (!isLocked()) {
        if (e.key === "Enter" && /^set-lock-/.test(e.target.id || "")) {
          e.preventDefault();
          e.stopImmediatePropagation();
          saveSettings();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
          e.preventDefault();
          lockApp();
        }
        return;
      }
      e.stopImmediatePropagation();
      if (!$("app-lock").contains(e.target)) e.preventDefault();
    },
    true,
  );

  $("al-form").addEventListener("submit", (e) => {
    e.preventDefault();
    submit();
  });
  document.addEventListener("click", (e) => {
    const eye = e.target.closest("[data-al-eye]");
    if (eye) {
      const inp = $(eye.dataset.alEye);
      inp.type = inp.type === "password" ? "text" : "password";
      ["al-pass", "al-pass2"].forEach((id) => ($(id).type = inp.type));
      return;
    }
    if (e.target.closest("#btn-app-lock")) return lockApp();
    if (e.target.closest("#st-lock-save")) return saveSettings();
    if (e.target.closest('.menu-item[data-target="page-settings"]')) setTimeout(fillSettings, 50);
  });
  $("al-conn-save").addEventListener("click", async () => {
    if (!IS_SERVED_BY_BACKEND) {
      const raw = $("al-server").value.trim();
      if (raw && !saveServerUrl(raw)) return ($("al-conn-err").textContent = "Địa chỉ máy chủ không hợp lệ.");
    }
    const key = $("al-key").value.trim();
    // Để trống mà máy đã có mã riêng: giữ mã riêng (không xóa)
    if (key || !getDevice()) saveAuthCredential(key);
    location.reload();
  });

  // Tự khóa khi không dùng
  ["mousemove", "mousedown", "keydown", "wheel", "touchstart"].forEach((ev) =>
    window.addEventListener(ev, () => (lastActive = Date.now()), { passive: true, capture: true }),
  );
  setInterval(() => {
    if (mode === "open" && idleMinutes > 0 && Date.now() - lastActive > idleMinutes * 60000) lockApp();
  }, 15000);

  loadStatus();
}
