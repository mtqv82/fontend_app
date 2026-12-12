// Cài đặt → Thiết bị: các máy tính / điện thoại kết nối máy chủ (backend/services/devices.js, /api/devices)
// - Duyệt máy mới, chặn / bỏ chặn, đổi tên, xóa. Không tự chặn / xóa máy đang dùng.
// - Cột phiên bản: máy nào chưa cập nhật phần mềm.
// - Trên máy chủ: mã kết nối chung, PIN điện thoại (đổi được), cho / không cho máy cũ dùng mã chung.
// - Có máy mới xin kết nối: báo ngay trên mọi máy đang mở app.
import { API_URL, BASE_URL } from "./api/config.js";
import { onSocketEvents } from "./api/socket.js";
import { showConfirm } from "./alert.js";
import { escapeHtml } from "./utils/utils.js";

const $ = (id) => document.getElementById(id);
const e = escapeHtml;
let state = null;
let renaming = null; // id đang sửa tên

async function api(path = "", { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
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
  const el = $("dv-msg");
  if (!el) return;
  el.textContent = text;
  el.className = `st-lock-msg ${kind}`;
}

const p2 = (n) => String(n).padStart(2, "0");
function ago(iso) {
  if (!iso) return "chưa dùng";
  const d = new Date(iso);
  const s = (Date.now() - d) / 1000;
  if (s < 90) return "vừa xong";
  if (s < 3600) return `${Math.round(s / 60)} phút trước`;
  if (s < 86400) return `${Math.round(s / 3600)} giờ trước`;
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function versionTag(d) {
  if (d.kind === "mobile") return ""; // điện thoại mở trang từ máy chủ: luôn là bản mới nhất
  if (!d.app_version) return `<span class="dv-tag" title="Máy chưa gửi phiên bản (phần mềm cũ hoặc chưa mở lại app)">Phiên bản ?</span>`;
  if (state.latest_version && d.app_version === state.latest_version) return `<span class="dv-tag ok">Bản mới nhất</span>`;
  return `<span class="dv-tag warn" title="Máy chủ: ${e(state.latest_version || "?")} · Máy này: ${e(d.app_version)}">Bản cũ – cần cập nhật</span>`;
}

/** 🔒 / http của từng máy (lần gọi gần nhất từ lúc máy chủ chạy) */
function secureTag(x) {
  if (!state.https?.enabled || x.secure === null || x.secure === undefined) return "";
  return x.secure
    ? `<span class="dv-tag ok" title="Máy này đang kết nối có mã hóa">🔒 Mã hóa</span>`
    : `<span class="dv-tag warn" title="Máy này còn kết nối http (chưa mã hóa)">http</span>`;
}

function renderHttps() {
  const h = state.https || {};
  const box = $("dv-https");
  box.hidden = !h.enabled && !h.error;
  const tag = $("dv-https-state");
  if (!h.enabled) {
    tag.className = "dv-tag bad";
    tag.textContent = "Không bật được";
    $("dv-https-info").textContent = h.error ? `Lỗi tạo chứng chỉ: ${h.error}` : "";
  } else {
    const plain = state.devices.filter((d) => d.status === "approved" && d.secure === false).length +
      (state.legacy || []).filter((x) => x.secure === false).length;
    tag.className = `dv-tag ${state.https_only ? "ok" : plain ? "warn" : "ok"}`;
    tag.textContent = state.https_only ? "Chỉ HTTPS" : plain ? `${plain} máy còn http` : "Đang bật";
    const exp = h.not_after ? new Date(h.not_after) : null;
    $("dv-https-info").innerHTML =
      `Máy này: <b>${state.secure_now ? "🔒 đang mã hóa" : "http (chưa mã hóa)"}</b>` +
      `<br>Dấu vân tay chứng chỉ gốc: <code>${e(h.fingerprint || "—")}</code>` +
      (h.ips?.length ? `<br>Địa chỉ trong chứng chỉ: ${e(h.ips.join(", "))}` : "") +
      (exp ? ` · hạn tới ${p2(exp.getDate())}/${p2(exp.getMonth() + 1)}/${exp.getFullYear()} (tự gia hạn)` : "");
    const host = new URL(BASE_URL).host;
    $("dv-ca-url").textContent = `http://${host}/ca.crt`;
    $("dv-https-url").textContent = `https://${host}/mobile.html`;
    $("dv-fp-short").textContent = (h.fingerprint || "—").slice(0, 11);
  }
  const f = $("dv-https-only-field");
  f.hidden = !state.on_server || !h.enabled;
  if (!f.hidden) $("dv-https-only").value = state.https_only ? "1" : "0";
}

function rowHtml(d) {
  const me = d.id === state.me;
  const status =
    d.status === "pending"
      ? `<span class="dv-tag warn">Chờ duyệt</span>`
      : d.status === "blocked"
        ? `<span class="dv-tag bad">Đã chặn</span>`
        : d.expires_in_days !== null && d.expires_in_days <= 7
          ? `<span class="dv-tag warn" title="Không dùng thì hết hạn">Còn ${d.expires_in_days} ngày</span>`
          : "";
  const btn = (act, label, cls = "qp-btn-ghost") => `<button type="button" class="qp-btn ${cls}" data-act="${act}" data-id="${d.id}">${label}</button>`;
  const acts = [];
  if (d.status === "pending") acts.push(btn("approve", '<i class="fa-solid fa-check"></i> Duyệt', "qp-btn-soft"), btn("block", "Chặn"));
  else if (d.status === "blocked") acts.push(btn("approve", "Bỏ chặn"), btn("remove", '<i class="fa-regular fa-trash-can"></i>'));
  else {
    acts.push(btn("rename", '<i class="fa-solid fa-pen"></i>'));
    if (!me) acts.push(btn("block", "Chặn"), btn("remove", '<i class="fa-regular fa-trash-can"></i>'));
  }
  const name =
    renaming === d.id
      ? `<input class="dv-rename" id="dv-rename-input" data-id="${d.id}" value="${e(d.name)}" maxlength="60" />`
      : `<div class="dv-name">${e(d.name)}${me ? "<small>(máy này)</small>" : ""}</div>`;
  return `<div class="dv-row ${d.status}">
    <span class="dv-ico" title="${d.online ? "Đang mở app" : "Không mở app"}"><i class="fa-solid ${d.kind === "mobile" ? "fa-mobile-screen" : "fa-desktop"}"></i><i class="dv-dot ${d.online ? "on" : ""}"></i></span>
    <div>${name}<div class="dv-sub">${e(d.last_ip || "—")} · ${d.online ? "đang mở app" : ago(d.last_seen_at)}</div></div>
    <div class="dv-tags">${status}${secureTag(d)}${versionTag(d)}</div>
    <div class="dv-acts">${acts.join("")}</div>
  </div>`;
}

function render() {
  if (!state) return;
  const list = $("dv-list");
  const pending = state.devices.filter((d) => d.status === "pending").length;
  list.innerHTML = state.devices.length
    ? state.devices.map(rowHtml).join("")
    : `<div class="dv-empty">Chưa có máy nào (máy mở phần mềm bản mới sẽ tự hiện ở đây).</div>`;
  const total = state.devices.filter((d) => d.status === "approved").length;
  $("dv-state").textContent = pending ? `${pending} chờ duyệt` : `${total} máy`;
  const nav = $("dv-nav-count");
  if (nav) {
    nav.hidden = !pending;
    nav.textContent = pending;
  }
  // Máy còn dùng mã chung
  const lg = state.legacy || [];
  $("dv-legacy").hidden = !lg.length;
  $("dv-legacy-count").textContent = lg.length ? `(${lg.length})` : "";
  $("dv-legacy-list").innerHTML = lg
    .map((x) => `<div><i class="fa-solid fa-desktop"></i> ${e(x.ip)} · ${ago(x.last_seen)} · cần cập nhật phần mềm để có mã riêng ${secureTag(x)}</div>`)
    .join("");
  // Trên máy chủ
  $("dv-server").hidden = !state.on_server;
  if (state.on_server) $("dv-allow-shared").value = state.allow_shared_key ? "1" : "0";
  renderHttps();
  if (renaming) setTimeout(() => $("dv-rename-input")?.focus(), 0);
}

async function refresh() {
  try {
    state = await api("/devices");
    render();
    if (state.on_server) loadKeys();
  } catch (err) {
    $("dv-list").innerHTML = `<div class="dv-empty">${e(err.message)}</div>`;
  }
}

async function loadKeys() {
  try {
    const info = await api("/auth/info");
    $("dv-pc-key").textContent = info.pc_key || "—";
    $("dv-pin").textContent = info.mobile_pin || "—";
  } catch {
    /* không phải máy chủ */
  }
}

async function act(action, id) {
  const d = state?.devices.find((x) => x.id === id);
  if (!d) return;
  try {
    if (action === "approve") {
      await api(`/devices/${id}`, { method: "PUT", body: { status: "approved" } });
      msg(`Đã duyệt "${d.name}".`, "ok");
    } else if (action === "block") {
      const ok = await showConfirm({
        title: "Chặn máy này?",
        message: `"${d.name}" (${d.last_ip || "?"}) sẽ bị ngắt và không dùng được phần mềm cho tới khi bỏ chặn.`,
        confirmText: "Chặn",
        type: "danger",
      });
      if (!ok) return;
      await api(`/devices/${id}`, { method: "PUT", body: { status: "blocked" } });
      msg(`Đã chặn "${d.name}".`, "ok");
    } else if (action === "remove") {
      const ok = await showConfirm({
        title: "Xóa máy khỏi danh sách?",
        message: `Mã của "${d.name}" hết hiệu lực. Máy đó mở lại phần mềm sẽ phải xin duyệt lại (máy đã chặn thì nên giữ chặn thay vì xóa).`,
        confirmText: "Xóa",
        type: "danger",
      });
      if (!ok) return;
      await api(`/devices/${id}`, { method: "DELETE" });
      msg(`Đã xóa "${d.name}".`, "ok");
    } else if (action === "rename") {
      renaming = id;
      return render();
    }
    await refresh();
  } catch (err) {
    msg(err.message, "err");
  }
}

async function saveRename(input) {
  const id = Number(input.dataset.id);
  const name = input.value.trim();
  renaming = null;
  const d = state?.devices.find((x) => x.id === id);
  if (!d || !name || name === d.name) return render();
  try {
    await api(`/devices/${id}`, { method: "PUT", body: { name } });
    msg("Đã đổi tên.", "ok");
  } catch (err) {
    msg(err.message, "err");
  }
  refresh();
}

async function rotate(what) {
  const ok = await showConfirm({
    title: what === "pin" ? "Đổi PIN điện thoại?" : "Đổi mã kết nối chung?",
    message:
      what === "pin"
        ? "Điện thoại đã đăng nhập vẫn dùng được. Điện thoại mới phải dùng PIN mới."
        : "Các máy đã duyệt vẫn dùng bình thường. Máy còn dùng mã cũ (chưa cập nhật) và người biết mã cũ sẽ không vào được.",
    confirmText: "Đổi",
  });
  if (!ok) return;
  try {
    await api("/devices/rotate", { method: "POST", body: { what } });
    msg(what === "pin" ? "Đã đổi PIN." : "Đã đổi mã kết nối chung.", "ok");
    loadKeys();
    refresh();
  } catch (err) {
    msg(err.message, "err");
  }
}

async function setShared(on) {
  try {
    await api("/devices/settings", { method: "PUT", body: { allow_shared_key: on } });
    msg(on ? "Máy chưa cập nhật vẫn dùng được mã chung." : "Đã tắt: máy phải có mã riêng mới dùng được.", "ok");
  } catch (err) {
    msg(err.message, "err");
    refresh();
  }
}

async function setHttpsOnly(on) {
  if (on) {
    const plain = state.devices.filter((d) => d.status === "approved" && d.secure === false);
    const ok = await showConfirm({
      title: "Chỉ cho kết nối mã hóa?",
      message: (plain.length
        ? `Còn ${plain.length} máy đang dùng http: ${plain.map((d) => d.name).slice(0, 5).join(", ")}. Các máy này sẽ không dùng được cho tới khi cài bản mới / cài chứng chỉ.\n\n`
        : "") + "Máy chưa thấy kết nối từ lúc máy chủ khởi động cũng có thể còn http. Bật?",
      confirmText: "Bật",
      type: plain.length ? "danger" : undefined,
    });
    if (!ok) return render();
  }
  try {
    await api("/devices/settings", { method: "PUT", body: { https_only: on } });
    msg(on ? "Đã bật: chỉ nhận kết nối HTTPS." : "Đã tắt: nhận cả http và https.", "ok");
  } catch (err) {
    msg(err.message, "err");
  }
  refresh();
}

export function initDevicesSettings() {
  const card = $("st-sec-devices");
  if (!card || card.dataset.bound) return;
  card.dataset.bound = "1";
  card.addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (!b || b.disabled) return;
    if (b.dataset.act) act(b.dataset.act, Number(b.dataset.id));
    else if (b.id === "dv-rotate-key") rotate("key");
    else if (b.id === "dv-rotate-pin") rotate("pin");
  });
  card.addEventListener("keydown", (ev) => {
    if (ev.target.id !== "dv-rename-input") return;
    if (ev.key === "Enter") {
      ev.preventDefault(); // không gửi form "Lưu cấu hình" của trang
      saveRename(ev.target);
    } else if (ev.key === "Escape") {
      renaming = null;
      render();
    }
  });
  card.addEventListener("focusout", (ev) => {
    if (ev.target.id === "dv-rename-input" && renaming !== null) saveRename(ev.target);
  });
  card.addEventListener("change", (ev) => {
    if (ev.target.id === "dv-allow-shared") setShared(ev.target.value === "1");
    if (ev.target.id === "dv-https-only") setHttpsOnly(ev.target.value === "1");
  });
  document.addEventListener("click", (ev) => {
    if (ev.target.closest('.menu-item[data-target="page-settings"]')) setTimeout(refresh, 50);
  });

  // Máy mới xin kết nối: báo ngay trên mọi máy đang mở app; danh sách đổi (online / duyệt / chặn): tải lại
  let timer = null;
  onSocketEvents({
    // Máy mới xin kết nối: chuông thông báo (notifications.js) đã báo, ở đây chỉ tải lại danh sách
    "devices:pending": () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 400);
    },
    "devices:changed": () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 400);
    },
  });
  refresh();
}
