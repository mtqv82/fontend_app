// SAO LƯU DỮ LIỆU: thẻ "Sao lưu" trong Cài đặt (máy chủ: backend/services/backup.js, /api/backup)
// - Xem tình trạng, Sao lưu ngay, đổi thư mục lưu (vd ổ HDD mới lắp), bật / tắt + giờ tự sao lưu.
// - Khôi phục: chỉ làm trên máy chủ. Các máy khác hiện màn chờ rồi tự tải lại khi xong.
// - Mở phần mềm mà sao lưu có lỗi (ổ hỏng / chưa cắm, lâu chưa sao lưu, ổ sắp đầy...) thì báo ngay.
import { openPathNative } from "./utils/native.js";
import { API_URL } from "./api/config.js";
import { onSocketEvents } from "./api/socket.js";
import { showConfirm, showCustomAlert } from "./alert.js";
import { escapeHtml } from "./utils/utils.js";

const $ = (id) => document.getElementById(id);
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const bk = { status: null, dirty: false, polling: false, restoringHere: false, remoteWait: null, drivesAt: 0, drives: [] };

async function api(path = "", { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}/backup${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Không kết nối được máy chủ.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw Object.assign(new Error(data.error || `Máy chủ báo lỗi ${res.status}.`), { status: res.status });
  return data;
}

// ---------- Định dạng ----------
const p2 = (n) => String(n).padStart(2, "0");
const dec = (n) => n.toFixed(1).replace(".", ",");
export function fmtSize(b) {
  b = Number(b) || 0;
  if (b >= 1024 ** 3) return `${dec(b / 1024 ** 3)} GB`;
  if (b >= 1024 ** 2) return `${dec(b / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(b / 1024))} KB`;
}
export function fmtTime(iso) {
  const d = new Date(iso);
  return `${p2(d.getHours())}:${p2(d.getMinutes())} ${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`;
}
export function fmtAgo(iso, now = new Date()) {
  const d = new Date(iso);
  const day0 = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day0(now) - day0(d)) / 86400000);
  const hm = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  if (days <= 0) return `Hôm nay ${hm}`;
  if (days === 1) return `Hôm qua ${hm}`;
  return `${days} ngày trước`;
}
const normDir = (d) => String(d || "").trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();

// ---------- Hiển thị ----------
function setMsg(html, cls = "") {
  const el = $("bk-msg");
  if (!el) return;
  el.className = `st-lock-msg bk-msg ${cls}`;
  el.innerHTML = html;
}
const setText = (id, t) => {
  const el = $(id);
  if (el) el.textContent = el.title = t; // chữ dài bị cắt (...) -> rê chuột xem đủ
};

/** Giờ tự sao lưu: 00:00 → 23:30 (mỗi 30 phút, kiểu 24 giờ); giờ lẻ đã lưu (vd 21:45) thì thêm vào danh sách */
function fillTimes(cur) {
  const sel = $("set-backup-time");
  if (!sel) return;
  const times = new Set();
  for (let h = 0; h < 24; h++) for (const m of ["00", "30"]) times.add(`${p2(h)}:${m}`);
  if (TIME_RE.test(cur)) times.add(cur);
  const list = [...times].sort();
  if ([...sel.options].map((o) => o.value).join() === list.join()) return;
  sel.innerHTML = list.map((t) => `<option value="${t}">${t}</option>`).join("");
}
const savedInputs = (s) => ({ dir: s.is_default ? "" : s.dir, enabled: s.enabled, time: s.time });
const readInputs = () => ({ dir: $("set-backup-dir").value.trim(), enabled: $("set-backup-enabled").value === "1", time: $("set-backup-time").value });

function isDirty() {
  const s = bk.status;
  if (!s) return false;
  const a = readInputs();
  const b = savedInputs(s);
  return normDir(a.dir) !== normDir(b.dir) || a.enabled !== b.enabled || a.time !== b.time;
}

function refreshButtons() {
  const s = bk.status;
  const busy = !!s?.running;
  $("bk-run").disabled = busy || !s;
  $("bk-save").disabled = busy || !bk.dirty;
  $("bk-save").classList.toggle("dirty", bk.dirty);
  document.querySelectorAll("#bk-list .bk-restore").forEach((b) => (b.disabled = busy));
}

function render(s) {
  if (!$("st-sec-backup")) return;
  bk.status = s;
  // Trạng thái
  const st = $("bk-state");
  const [cls, text] = s.running
    ? ["run", s.running === "khoi-phuc" ? "Đang khôi phục" : "Đang sao lưu"]
    : s.alerts.length
      ? ["bad", "Có lỗi"]
      : !s.enabled
        ? ["off", "Tự sao lưu đang tắt"]
        : ["ok", `Tự sao lưu lúc ${s.time}`];
  st.className = `bk-state ${cls}`;
  st.textContent = text;

  // Lỗi (đỏ) + ghi chú
  const alerts = new Set(s.alerts);
  $("bk-notes").innerHTML = s.warnings
    .map((w) => {
      const bad = alerts.has(w);
      return `<div class="bk-note ${bad ? "alert" : "info"}"><i class="fa-solid ${bad ? "fa-triangle-exclamation" : "fa-circle-info"}"></i><span>${escapeHtml(w)}</span></div>`;
    })
    .join("");
  $("bk-notes").hidden = !s.warnings.length;

  // 3 ô số liệu
  const n = s.newest;
  const staleH = n ? (Date.now() - new Date(n.at)) / 3600000 : Infinity;
  setText("bk-newest", n ? fmtAgo(n.at) : "Chưa có");
  setText("bk-newest-sub", n ? `${s.list.find((x) => x.file === n.file)?.type_name || ""} · ${fmtSize(n.size)}` : 'Bấm "Sao lưu ngay"');
  $("bk-newest").closest(".bk-tile").classList.toggle("bad", !s.running && staleH > 48);
  const img = s.images;
  setText("bk-images", img ? (img.count == null ? "File bị hỏng" : `${img.count.toLocaleString("vi-VN")} ảnh`) : "Chưa có");
  setText("bk-images-sub", img ? `${fmtSize(img.size)} · ${img.file}` : "Có sau lần sao lưu đầu");
  $("bk-images").closest(".bk-tile").classList.toggle("bad", !!img && img.count == null);
  const dk = s.disk;
  setText("bk-disk", dk ? `${dk.drive} còn trống ${fmtSize(dk.free)}` : "Không đọc được");
  setText("bk-disk-sub", dk ? `trên ${fmtSize(dk.total)} · đã sao lưu ${fmtSize(s.total_size + (img?.size || 0))}` : s.dir);
  $("bk-disk").closest(".bk-tile").classList.toggle("bad", !dk || dk.free < 2 * 1024 ** 3);

  // Ô nhập: đang sửa dở thì giữ nguyên
  if (!bk.dirty) {
    const v = savedInputs(s);
    fillTimes(v.time);
    $("set-backup-dir").value = v.dir;
    $("set-backup-enabled").value = v.enabled ? "1" : "0";
    $("set-backup-time").value = v.time;
  }
  $("set-backup-dir").placeholder = `Để trống = mặc định (${s.default_dir})`;
  $("bk-open").hidden = !s.local;

  // Danh sách
  setText("bk-count", s.list.length ? `(${s.list.length} bản · ${fmtSize(s.total_size)})` : "(chưa có)");
  $("bk-list").innerHTML = s.list.length
    ? `<table class="bk-table"><thead><tr><th>Thời gian</th><th>Loại</th><th class="r">Dung lượng</th>${s.local ? "<th></th>" : ""}</tr></thead><tbody>${s.list
        .map(
          (x) =>
            `<tr><td>${fmtTime(x.at)}</td><td><span class="bk-type ${escapeHtml(x.type)}">${escapeHtml(x.type_name)}</span></td><td class="r">${fmtSize(x.size)}</td>${
              s.local
                ? `<td class="r"><button type="button" class="bk-restore" data-file="${escapeHtml(x.file)}" title="${escapeHtml(x.file)}"><i class="fa-solid fa-clock-rotate-left"></i> Khôi phục</button></td>`
                : ""
            }</tr>`,
        )
        .join("")}</tbody></table>`
    : `<div class="bk-empty">Chưa có bản sao lưu nào trong ${escapeHtml(s.dir)}</div>`;
  setText(
    "bk-restore-help",
    s.local
      ? `Thư mục: ${s.dir}. Khôi phục = đưa dữ liệu về lúc sao lưu; phần mềm tự sao lưu dữ liệu hiện tại trước để quay lại được.`
      : `Thư mục: ${s.dir} (trên máy chủ). Khôi phục chỉ làm được trên máy chủ.`,
  );

  if (s.running) setMsg(`<i class="fa-solid fa-spinner fa-spin"></i> ${escapeHtml(s.step || "Đang chạy...")}`, "run");
  renderDrives();
  refreshButtons();
}

function renderDrives() {
  const box = $("bk-drives");
  if (!box) return;
  if (!bk.drives.length) {
    box.hidden = true;
    return;
  }
  const cur = (normDir($("set-backup-dir").value) || normDir(bk.status?.dir)).slice(0, 2).toUpperCase();
  box.innerHTML =
    `<span class="bk-drives-label">Ổ trên máy chủ:</span>` +
    bk.drives
      .map(
        (d) =>
          `<button type="button" class="bk-drive${d.system ? " sys" : ""}${d.name === cur ? " current" : ""}" data-drive="${escapeHtml(d.name)}" title="Lưu vào ${escapeHtml(d.name)}\\SaoLuu_QuocVuong"><i class="fa-solid fa-hard-drive"></i><b>${escapeHtml(d.name)}</b>${
            d.label ? ` ${escapeHtml(d.label)}` : ""
          } · trống ${fmtSize(d.free)}${d.system ? " · ổ Windows" : ""}</button>`,
      )
      .join("");
  box.hidden = false;
}

async function loadDrives() {
  if (Date.now() - bk.drivesAt < 30000) return;
  bk.drivesAt = Date.now();
  try {
    bk.drives = (await api("/drives")).drives || [];
  } catch {
    bk.drives = [];
  }
  renderDrives();
}

/** Lấy lại tình trạng (mở trang Cài đặt, xong việc...) */
export async function refreshBackup() {
  if (!$("st-sec-backup")) return null;
  try {
    const s = await api("");
    render(s);
    if (s.running) poll(s.last?.at);
    return s;
  } catch (e) {
    setMsg(escapeHtml(e.message), "err");
    return null;
  }
}

// ---------- Sao lưu ngay / chờ xong ----------
async function poll(prevLastAt) {
  if (bk.polling) return;
  bk.polling = true;
  let fails = 0;
  try {
    while (fails < 10) {
      await new Promise((r) => setTimeout(r, 1200));
      let s;
      try {
        s = await api("");
        fails = 0;
      } catch {
        fails++;
        continue;
      }
      render(s);
      if (!s.running) {
        report(s.last, prevLastAt);
        break;
      }
    }
  } finally {
    bk.polling = false;
  }
}

function report(last, prevAt) {
  if (!last || last.at === prevAt) return setMsg("");
  if (!last.ok) return setMsg(`<i class="fa-solid fa-circle-xmark"></i> ${escapeHtml(last.error)}`, "err");
  const parts = [`Đã sao lưu xong lúc ${fmtTime(last.at).slice(0, 5)}: database ${fmtSize(last.size)}`];
  if (last.images) parts.push(last.images.added ? `thêm ${last.images.added} ảnh mới` : "không có ảnh mới");
  if (last.copied) parts.push(`đã chép ${last.copied} file cũ sang thư mục mới`);
  if (last.fallback) parts.push(`lưu tạm vào ${last.dir} vì thư mục đã chọn không dùng được`);
  setMsg(`<i class="fa-solid ${last.fallback ? "fa-triangle-exclamation" : "fa-circle-check"}"></i> ${escapeHtml(parts.join(", "))}.`, last.fallback ? "err" : "ok");
}

async function runNow() {
  const prev = bk.status?.last?.at;
  $("bk-run").disabled = true;
  try {
    await api("/run", { method: "POST" });
  } catch (e) {
    refreshButtons();
    return setMsg(escapeHtml(e.message), "err");
  }
  setMsg('<i class="fa-solid fa-spinner fa-spin"></i> Đang sao lưu...', "run");
  poll(prev);
}

// ---------- Lưu thư mục / giờ ----------
async function save() {
  const s = bk.status;
  if (!s || s.running || !bk.dirty) return;
  const v = readInputs();
  if (!TIME_RE.test(v.time)) return setMsg("Giờ sao lưu không hợp lệ.", "err");
  const body = { enabled: v.enabled, time: v.time };
  if (normDir(v.dir) !== normDir(savedInputs(s).dir)) {
    const ok = await showConfirm({
      title: "Đổi thư mục sao lưu?",
      message:
        `Từ: ${s.dir}\nSang: ${v.dir || s.default_dir}\n\n` +
        `Các bản sao lưu cũ (${s.list.length} file${s.images ? " + file ảnh" : ""}) sẽ được chép sang thư mục mới (bản ở thư mục cũ vẫn giữ), ` +
        "rồi sao lưu ngay 1 bản vào thư mục mới.",
      confirmText: "Đổi thư mục",
      cancelText: "Thôi",
      type: "warning",
    });
    if (!ok) return;
    body.dir = v.dir;
  }
  const prev = s.last?.at;
  $("bk-save").disabled = true;
  setMsg('<i class="fa-solid fa-spinner fa-spin"></i> Đang lưu...', "run");
  try {
    const r = await api("/settings", { method: "PUT", body });
    bk.dirty = false;
    render(r);
    if (r.moved) {
      setMsg('<i class="fa-solid fa-spinner fa-spin"></i> Đã đổi thư mục, đang chép bản cũ sang và sao lưu...', "run");
      poll(prev);
    } else setMsg('<i class="fa-solid fa-circle-check"></i> Đã lưu.', "ok");
  } catch (e) {
    setMsg(escapeHtml(e.message), "err");
    refreshButtons();
  }
}

function onInput() {
  bk.dirty = isDirty();
  refreshButtons();
  renderDrives();
}

function pickDrive(name) {
  $("set-backup-dir").value = `${name}\\SaoLuu_QuocVuong`;
  onInput();
  const d = bk.drives.find((x) => x.name === name);
  if (d?.system) setMsg(`Ổ ${name} là ổ cài Windows: hỏng ổ này là mất luôn bản sao lưu, nên chọn ổ khác.`, "err");
  else setMsg('Bấm "Lưu" để đổi sang thư mục này.');
  $("set-backup-dir").focus();
}

async function openFolder() {
  const dir = bk.status?.dir;
  if (!dir) return;
  try {
    const err = await openPathNative(dir);
    if (err) setMsg(escapeHtml(`Không mở được thư mục: ${err}`), "err");
  } catch (e) {
    setMsg(escapeHtml(`Không mở được thư mục: ${e.message}`), "err");
  }
}

// ---------- Khôi phục ----------
/** Hộp xác nhận: phải tích "Tôi hiểu" mới bấm được Khôi phục (Enter không tự đồng ý) */
function confirmRestore(item) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "qv-confirm-overlay bk-restore-dialog";
    wrap.innerHTML = `
      <div class="qv-confirm-box qv-confirm-danger" role="dialog" aria-modal="true">
        <div class="qv-confirm-icon"><i class="fa-solid fa-triangle-exclamation"></i></div>
        <h3 class="qv-confirm-title">Khôi phục dữ liệu về lúc ${fmtTime(item.at)}?</h3>
        <div class="qv-confirm-message">Dữ liệu của mọi máy (hàng hóa, hóa đơn, bảo hành, khách hàng, công nợ...) quay về lúc đó: những gì nhập sau thời điểm này sẽ không còn trong phần mềm.
Trước khi khôi phục, phần mềm tự sao lưu dữ liệu hiện tại (loại "Trước khi khôi phục") để quay lại được. Các máy khác tự tải lại khi xong.</div>
        <label class="bk-check"><input type="checkbox" class="bk-restore-ok" /> Tôi hiểu, dữ liệu hiện tại sẽ được thay bằng bản sao lưu này.</label>
        <div class="qv-confirm-actions">
          <button type="button" class="qv-confirm-cancel">Thôi</button>
          <button type="button" class="qv-confirm-ok" disabled>Khôi phục</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add("show"));
    const ok = wrap.querySelector(".qv-confirm-ok");
    const chk = wrap.querySelector(".bk-restore-ok");
    const close = (v) => {
      document.removeEventListener("keydown", onKey, true);
      wrap.classList.remove("show");
      setTimeout(() => wrap.remove(), 200);
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close(false);
      }
    };
    document.addEventListener("keydown", onKey, true);
    chk.addEventListener("change", () => (ok.disabled = !chk.checked));
    ok.addEventListener("click", () => !ok.disabled && close(true));
    wrap.querySelector(".qv-confirm-cancel").addEventListener("click", () => close(false));
    wrap.addEventListener("mousedown", (e) => e.target === wrap && close(false));
    wrap.querySelector(".qv-confirm-cancel").focus();
  });
}

/** Màn chờ che cả phần mềm */
function showWait(title, text) {
  const el = document.createElement("div");
  el.className = "bk-wait";
  el.innerHTML = '<div class="bk-wait-box" role="alertdialog" aria-modal="true"><i class="fa-solid fa-spinner fa-spin"></i><h3></h3><p></p></div>';
  const box = el.firstElementChild;
  const set = (t, p) => {
    box.querySelector("h3").textContent = t;
    box.querySelector("p").textContent = p;
  };
  set(title, text);
  document.body.appendChild(el);
  return {
    el,
    text: (p) => (box.querySelector("p").textContent = p),
    done(kind, t, p, btnText, onClick) {
      box.className = `bk-wait-box ${kind}`;
      box.querySelector("i").className = `fa-solid ${kind === "ok" ? "fa-circle-check" : "fa-circle-xmark"}`;
      set(t, p);
      box.querySelector("button")?.remove();
      if (btnText) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "qp-btn qp-btn-soft";
        b.textContent = btnText;
        b.addEventListener("click", onClick);
        box.appendChild(b);
        b.focus();
      }
    },
    close: () => el.remove(),
  };
}

async function restore(file) {
  const s = bk.status;
  const item = s?.list.find((x) => x.file === file);
  if (!item || s.running || !s.local) return;
  if (!(await confirmRestore(item))) return;
  bk.restoringHere = true;
  const wait = showWait("Đang khôi phục dữ liệu...", "Đang sao lưu dữ liệu hiện tại trước khi khôi phục...");
  const timer = setInterval(async () => {
    const st = await api("").catch(() => null);
    if (st?.step) wait.text(st.step);
  }, 1000);
  try {
    const r = await api("/restore", { method: "POST", body: { file, confirm: true } });
    clearInterval(timer);
    const lines = [`Dữ liệu đã về lúc ${fmtTime(r.at)}.`, `Dữ liệu trước khi khôi phục được lưu ở file ${r.before}.`];
    if (r.images?.restored) lines.push(`Đã chép lại ${r.images.restored} ảnh còn thiếu.`);
    if (r.warn) lines.push("", `Lưu ý: ${r.warn}`);
    lines.push("", "Phần mềm sẽ tự tải lại.");
    wait.done("ok", "Đã khôi phục xong", lines.join("\n"), "Tải lại ngay", () => location.reload());
    setTimeout(() => location.reload(), r.warn ? 20000 : 5000);
  } catch (e) {
    clearInterval(timer);
    bk.restoringHere = false;
    wait.done("err", "Khôi phục không thành công", e.message, "Đóng", () => wait.close());
    refreshBackup();
  }
}

// ---------- Báo lỗi lúc mở phần mềm ----------
function whenUnlocked() {
  return new Promise((ok) => {
    const check = () => {
      const l = $("app-lock");
      if (!l || l.classList.contains("al-hidden")) return ok();
      setTimeout(check, 800);
    };
    check();
  });
}

function openBackupCard() {
  document.querySelector('.menu-item[data-target="page-settings"]')?.click();
  setTimeout(() => $("st-sec-backup")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
}

async function startupCheck() {
  const s = await refreshBackup();
  if (!s?.alerts?.length) return;
  await whenUnlocked();
  const go = await showConfirm({
    title: "Sao lưu dữ liệu có vấn đề",
    message: s.alerts.map((a) => `• ${a}`).join("\n"),
    confirmText: "Xem sao lưu",
    cancelText: "Để sau",
    type: "danger",
  });
  if (go) openBackupCard();
}

export function initBackup() {
  const card = $("st-sec-backup");
  if (!card || card.dataset.bound) return;
  card.dataset.bound = "1";
  fillTimes("22:00");

  const isOwn = (t) => /^set-backup-/.test(t?.id || "");
  card.addEventListener("input", (e) => isOwn(e.target) && onInput());
  card.addEventListener("change", (e) => isOwn(e.target) && onInput());
  // Enter trong ô của thẻ này: không gửi form "Lưu cấu hình" của trang
  card.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !isOwn(e.target)) return;
    e.preventDefault();
    save();
  });
  card.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    if (b.id === "bk-save") save();
    else if (b.id === "bk-run") runNow();
    else if (b.id === "bk-open") openFolder();
    else if (b.dataset.drive) pickDrive(b.dataset.drive);
    else if (b.dataset.file) restore(b.dataset.file);
  });

  // Mở trang Cài đặt -> lấy lại tình trạng; thẻ hiện ra -> đọc danh sách ổ (chạy PowerShell trên máy chủ, chỉ khi cần)
  document.addEventListener("click", (e) => {
    if (e.target.closest('.menu-item[data-target="page-settings"]')) setTimeout(refreshBackup, 50);
  });
  new IntersectionObserver((es) => es.some((x) => x.isIntersecting) && loadDrives()).observe(card);

  onSocketEvents({
    "backup:restoring": () => {
      if (bk.restoringHere || bk.remoteWait) return;
      bk.remoteWait = showWait(
        "Máy chủ đang khôi phục dữ liệu",
        "Dữ liệu đang được đưa về một bản sao lưu cũ. Đừng nhập liệu lúc này, phần mềm sẽ tự tải lại khi xong.",
      );
    },
    "backup:restored": () => {
      if (bk.restoringHere) return;
      (bk.remoteWait || (bk.remoteWait = showWait("", ""))).done("ok", "Đã khôi phục dữ liệu", "Phần mềm đang tải lại...");
      setTimeout(() => location.reload(), 1500);
    },
    "backup:restore-failed": () => {
      if (bk.restoringHere) return;
      bk.remoteWait?.close();
      bk.remoteWait = null;
      showCustomAlert("Khôi phục dữ liệu trên máy chủ không thành công, dữ liệu vẫn như cũ.", "error", "Khôi phục lỗi");
    },
  });

  startupCheck();
}
