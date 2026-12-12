// Cài đặt → Telegram (báo lỗi máy chủ về nhóm Telegram). Máy chủ: backend/services/telegram.js, /api/telegram
// Token không bao giờ hiện lại nguyên vẹn: ô token để trống khi lưu = giữ token cũ.
import { API_URL } from "./api/config.js";
import { escapeHtml } from "./utils/utils.js";

const $ = (id) => document.getElementById(id);

async function api(path = "", { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}/telegram${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Không kết nối được máy chủ.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `Máy chủ báo lỗi ${res.status}.`);
  return data;
}

function msg(text, kind = "") {
  const el = $("tg-msg");
  if (!el) return;
  el.textContent = text;
  el.className = `st-lock-msg ${kind}`;
}

function busy(on) {
  for (const id of ["tg-save", "tg-test", "tg-detect"]) if ($(id)) $(id).disabled = on;
}

function render(s) {
  $("tg-token-now").textContent = s.has_token ? `đang dùng ${s.token}` : "chưa có";
  $("set-tg-chat").value = s.chat_id || "";
  $("set-tg-enabled").value = s.enabled ? "1" : "0";
  $("set-tg-4xx").value = s.send_4xx ? "1" : "0";
  $("set-tg-cmd").value = s.commands ? "1" : "0";
  $("set-tg-owners").value = (s.owners || []).join(", ");
  // Bật lệnh / ID chủ: chỉ đổi được trên máy chủ (máy khác chỉ xem)
  $("set-tg-cmd").disabled = !s.on_server;
  $("set-tg-owners").disabled = !s.on_server;
  $("tg-cmd-lock").textContent = s.on_server ? "" : "(Hai ô này chỉ đổi được trên máy chủ.)";
  $("tg-bot-state").textContent = s.commands ? (s.bot?.polling ? "đang nhận lệnh" : s.bot?.last_error ? `lỗi: ${s.bot.last_error}` : "đang khởi động") : "";
  const on = s.enabled && s.has_token && s.chat_id;
  $("tg-state").textContent = on ? "Đang bật" : s.has_token ? "Chưa xong" : "Chưa cài";
  if (s.last_error) msg(`Lần gửi gần nhất bị lỗi: ${s.last_error}${s.queued ? ` (${s.queued} tin chờ gửi lại)` : ""}`, "err");
}

async function refresh() {
  try {
    render(await api());
  } catch (e) {
    msg(e.message, "err");
  }
}

async function save() {
  busy(true);
  msg("Đang lưu...");
  try {
    const s = await api("", {
      method: "PUT",
      body: {
        token: $("set-tg-token").value.trim(),
        chat_id: $("set-tg-chat").value.trim(),
        enabled: $("set-tg-enabled").value === "1",
        send_4xx: $("set-tg-4xx").value === "1",
        ...(!$("set-tg-cmd").disabled
          ? { commands: $("set-tg-cmd").value === "1", owners: $("set-tg-owners").value.trim() }
          : {}),
      },
    });
    $("set-tg-token").value = "";
    render(s);
    msg("Đã lưu.", "ok");
  } catch (e) {
    msg(e.message, "err");
  } finally {
    busy(false);
  }
}

async function test() {
  busy(true);
  msg("Đang gửi thử...");
  try {
    await api("/test", { method: "POST", body: {} });
    msg("Đã gửi, mở Telegram xem tin thử.", "ok");
  } catch (e) {
    msg(e.message, "err");
  } finally {
    busy(false);
  }
}

async function detect() {
  busy(true);
  msg("Đang tìm...");
  const box = $("tg-chats");
  try {
    const { chats } = await api("/detect", { method: "POST", body: { token: $("set-tg-token").value.trim() } });
    if (!chats.length) {
      box.hidden = true;
      msg("Chưa thấy ai nhắn cho bot. Thêm bot vào nhóm, nhắn 1 tin trong nhóm rồi bấm Tìm lại.", "err");
      return;
    }
    box.innerHTML =
      `<span class="bk-drives-label">Chọn:</span>` +
      chats
        .map((c) => `<button type="button" class="bk-drive" data-chat="${escapeHtml(c.id)}">${escapeHtml(c.name)} <small>(${c.type === "private" ? "cá nhân" : "nhóm"})</small></button>`)
        .join("");
    box.hidden = false;
    msg("");
  } catch (e) {
    msg(e.message, "err");
  } finally {
    busy(false);
  }
}

export function initTelegramSettings() {
  const card = $("st-sec-telegram");
  if (!card || card.dataset.bound) return;
  card.dataset.bound = "1";
  card.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    if (b.id === "tg-save") save();
    else if (b.id === "tg-test") test();
    else if (b.id === "tg-detect") detect();
    else if (b.dataset.chat) {
      $("set-tg-chat").value = b.dataset.chat;
      msg("Đã chọn, bấm Lưu.", "ok");
    }
  });
  // Enter trong ô của thẻ này: không gửi form "Lưu cấu hình" của trang
  card.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !/^set-tg-/.test(e.target.id || "")) return;
    e.preventDefault();
    save();
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest('.menu-item[data-target="page-settings"]')) setTimeout(refresh, 50);
  });
  refresh();
}
