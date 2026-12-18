// File: src/js/video-subs.js
// Thẻ "Phụ đề": video nói trước máy -> tự cắt khoảng lặng + tự gõ phụ đề (Whisper) -> sửa chữ / chọn font -> xuất MP4.
// Backend: backend/services/video-subs.js (đoạn giữ lại + giờ phụ đề do máy chủ tính, giao diện chỉ hiển thị và gửi chỉnh sửa).
import { escapeHtml as esc } from "./utils/utils.js";
import { showCustomAlert } from "./alert.js";
import { listVideos, uploadVideoFiles, videoUrl, getVideoJob } from "./api/video.js";
import * as api from "./api/video-auto.js";

const $ = (id) => document.getElementById(id);
const VIDEO_EXT = /\.(mp4|mov|m4v|mkv|webm|avi|3gp|mts|m2ts|ts|wmv|flv)$/i;
const pretty = (n) => String(n || "").replace(/^\d{8}-\d{6}_/, "").replace(/\.[^.]+$/, "");
const toast = (msg, type = "warning") => showCustomAlert(msg, type, type === "error" ? "Lỗi" : type === "success" ? "Xong" : "Thông báo");
const fmtT = (t) => {
  t = Math.max(0, Number(t) || 0);
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, "0")}`;
};
const ASPECT = { "9:16": [9, 16], "16:9": [16, 9], "1:1": [1, 1], "4:5": [4, 5] };

let ready = false;
let P = null; // dự án đang sửa
let keep = []; // đoạn giữ lại (do máy chủ tính)
let fonts = [];
let sentTimer = null;
let saveTimer = null;
let pending = {}; // phần chưa lưu: { sentences, style, view, settings, name }
let jobTimer = null;
let expTimer = null;
let raf = 0;
let fontsLoaded = false;
let fontStyleEl = null;

const shown = () => $("vsb-pane") && !$("vsb-pane").hidden;
export function pauseVideoSubs() {
  $("vsb-video")?.pause();
  $("vsb-prev")?.pause();
}

// ---------------- Màn bắt đầu ----------------
let vids = []; // video gốc trong thư viện
let projByFile = new Map(); // tên video -> dự án phụ đề mới nhất
const checked = new Set();
let cur = null; // video đang xem trước
const vstate = new Map(); // tên video -> { k: "run" | "err", text }
let batch = false;
let stopBatch = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(msg) {
  const box = $("vsb-log");
  const d = new Date();
  const hh = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
  box.insertAdjacentHTML("beforeend", `<div>${hh} ${esc(msg)}</div>`);
  box.scrollTop = box.scrollHeight;
}

async function loadStart() {
  try {
    const st = await api.getSubsStatus();
    $("vsb-warn").hidden = !!st.whisper;
    if (st.job?.state === "running" && !batch) {
      log(`Máy chủ đang phân tích "${pretty(st.job.file)}" (${st.job.percent}%).`);
      resume(st.job.file);
    }
  } catch (e) {
    return toast(e.message, "error");
  }
  try {
    vids = ((await listVideos()).goc || []).filter((f) => !f.error);
  } catch {}
  await loadProjects();
}

async function loadProjects() {
  try {
    const r = await api.listSubs();
    projByFile = new Map();
    for (const p of r.projects) if (!projByFile.has(p.file)) projByFile.set(p.file, p); // đã sắp mới nhất trước
  } catch {}
  if (cur && !vids.some((f) => f.name === cur)) cur = null;
  renderVList();
}

const chipOf = (f) => {
  const s = vstate.get(f.name);
  if (s?.k === "run") return `<span class="vsb-chip run">${esc(s.text)}</span>`;
  if (s?.k === "err") return `<span class="vsb-chip err" title="${esc(s.text)}">Lỗi</span>`;
  if (projByFile.has(f.name)) return `<span class="vsb-chip review">Chờ xem lại chữ</span>`;
  return `<span class="vsb-chip wait">Chờ</span>`;
};

function renderVList() {
  $("vsb-vlist").innerHTML = vids.length
    ? vids
        .map((f) => {
          const p = projByFile.get(f.name);
          return `<div class="vsb-vrow${cur === f.name ? " cur" : ""}" data-file="${esc(f.name)}">
        <input type="checkbox" data-a="chk" ${checked.has(f.name) ? "checked" : ""} />
        <span class="nm"><b title="${esc(f.name)}">${esc(pretty(f.name))}</b><small>${f.duration ? fmtT(f.duration) : "?"} · ${f.width || "?"}×${f.height || "?"}${p ? ` · ${p.sentences} câu phụ đề` : ""}</small></span>
        ${chipOf(f)}
        ${p ? `<button type="button" class="del" data-a="del" title="Xóa dự án phụ đề (video gốc vẫn còn)"><i class="fa-solid fa-trash"></i></button>` : ""}</div>`;
        })
        .join("")
    : `<div class="vd-hint" style="padding:14px">Chưa có video nào. Bấm "+ Thêm video" để tải lên.</div>`;
  syncCount();
}

function syncCount() {
  const n = vids.filter((f) => checked.has(f.name)).length;
  $("vsb-count").textContent = `${n}/${vids.length} video được chọn`;
  $("vsb-all").checked = !!vids.length && n === vids.length;
  $("vsb-go").disabled = batch || !n;
  $("vsb-open").disabled = !(cur && projByFile.has(cur));
}

function selectVideo(name) {
  cur = name;
  const v = $("vsb-prev");
  v.src = videoUrl("file", "goc", name);
  document.querySelectorAll(".vsb-vrow").forEach((r) => r.classList.toggle("cur", r.dataset.file === name));
  syncCount();
}

function setupFromUi() {
  const n = (id, d) => (Number.isFinite(Number($(id).value)) && $(id).value !== "" ? Number($(id).value) : d);
  return {
    settings: { silence: { on: $("vsb-s-on").checked, min: n("vsb-s-min", 0.4), before: n("vsb-s-before", 0.08), after: n("vsb-s-after", 0.15), noise: n("vsb-s-noise", -32) }, cut_fillers: $("vsb-s-fill").checked, language: $("vsb-lang").value },
    view: { aspect: $("vsb-v-aspect").value, fit: $("vsb-v-fit").value, quality: Number($("vsb-v-quality").value) },
  };
}

/** Chờ việc phân tích hiện tại xong, cập nhật % trên dòng video */
async function waitJob(file) {
  for (;;) {
    await sleep(1000);
    let j;
    try {
      j = (await api.getSubsStatus()).job;
    } catch {
      continue;
    }
    if (!j || j.state !== "running") return j;
    vstate.set(file, { k: "run", text: `${j.text || "Đang xử lý"} ${j.percent || 0}%` });
    renderVList();
  }
}

async function resume(file) {
  if (batch) return;
  batch = true;
  $("vsb-go").hidden = true;
  $("vsb-stop").hidden = false;
  vstate.set(file, { k: "run", text: "Đang xử lý" });
  const j = await waitJob(file);
  vstate.delete(file);
  batch = false;
  $("vsb-go").hidden = false;
  $("vsb-stop").hidden = true;
  if (j?.state === "done") log(`${pretty(file)}: phụ đề đã sẵn sàng để xem lại (${j.sentences} câu).`);
  else if (j?.state === "error") log(`${pretty(file)}: lỗi - ${j.error}`);
  await loadProjects();
}

async function startBatch() {
  const list = vids.filter((f) => checked.has(f.name));
  if (!list.length) return toast("Chọn ít nhất 1 video trong danh sách.");
  batch = true;
  stopBatch = false;
  $("vsb-go").hidden = true;
  $("vsb-stop").hidden = false;
  const cfg = setupFromUi();
  let done = 0;
  let lastId = null;
  for (const f of list) {
    if (stopBatch) break;
    log(`Bắt đầu: ${pretty(f.name)}`);
    vstate.set(f.name, { k: "run", text: "Đang xử lý 0%" });
    renderVList();
    try {
      await api.startSubs({ file: f.name, ...cfg });
      const j = await waitJob(f.name);
      if (j?.state === "done") {
        vstate.delete(f.name);
        done++;
        lastId = j.project_id;
        log(`${pretty(f.name)}: phụ đề đã sẵn sàng để xem lại (${j.sentences} câu, ~$${j.cost}).`);
      } else {
        vstate.set(f.name, { k: "err", text: j?.error || "Lỗi" });
        log(`${pretty(f.name)}: ${j?.state === "cancelled" ? "đã hủy" : `lỗi - ${j?.error || "không rõ"}`}`);
      }
    } catch (e) {
      vstate.set(f.name, { k: "err", text: e.message });
      log(`${pretty(f.name)}: lỗi - ${e.message}`);
    }
    await loadProjects();
  }
  batch = false;
  $("vsb-go").hidden = false;
  $("vsb-stop").hidden = true;
  log(`Kết thúc: ${done}/${list.length} video xong, ${done} chờ xem lại chữ.`);
  syncCount();
  if (list.length === 1 && lastId) openProject(lastId);
}

async function upload(list) {
  const picked = [...list].filter((f) => VIDEO_EXT.test(f.name));
  if (!picked.length) return toast("Chỉ nhận file video (MP4, MOV, MKV…).");
  const btn = $("vsb-upload");
  btn.disabled = true;
  try {
    const r = await uploadVideoFiles("goc", picked, (f) => (btn.textContent = `${Math.round(f * 100)}%`));
    for (const f of r.files || []) {
      if (f.ok) {
        checked.add(f.name);
        log(`Đã tải lên: ${pretty(f.name)}`);
      } else toast(`${f.name}: ${f.error}`, "error");
    }
    await loadStart();
  } catch (e) {
    toast(e.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "+ Thêm video";
  }
}

// ---------------- Mở dự án ----------------
async function ensureFonts() {
  if (fontsLoaded) return;
  try {
    fonts = (await api.getSubsFonts()).fonts;
    fontsLoaded = true;
  } catch {
    fonts = [{ name: "Arial", custom: false, files: [] }];
  }
  if (!fontStyleEl) {
    fontStyleEl = document.createElement("style");
    document.head.appendChild(fontStyleEl);
  }
  // font người dùng bỏ trong thư mục fonts của video: nạp để xem trước đúng
  fontStyleEl.textContent = fonts
    .filter((f) => f.custom && f.files[0])
    .map((f) => `@font-face{font-family:"${f.name.replace(/"/g, "")}";src:url("${api.subsFontUrl(f.files[0])}");}`)
    .join("\n");
}

async function openProject(id) {
  try {
    await ensureFonts();
    const r = await api.getSubs(id);
    P = r.project;
    keep = r.keep;
  } catch (e) {
    return toast(e.message, "error");
  }
  pending = {};
  $("vsb-prev").pause();
  clearTimeout(expTimer);
  $("vsb-export").disabled = false;
  $("vsb-xprog").hidden = true;
  undoS = [];
  redoS = [];
  sel = new Set();
  lastPick = null;
  $("vsb-start").hidden = true;
  $("vsb-edit").hidden = false;
  $("vsb-name").value = P.name;
  const v = $("vsb-video");
  v.src = videoUrl("file", "goc", P.file);
  buildStyleUi();
  syncSettingsUi();
  syncUndo();
  renderList();
  fitFrame();
  renderAll();
  setSaved("");
}

function closeProject() {
  flushSave();
  $("vsb-video").pause();
  $("vsb-video").removeAttribute("src");
  cancelAnimationFrame(raf);
  P = null;
  $("vsb-edit").hidden = true;
  $("vsb-start").hidden = false;
  loadStart();
}

// ---------------- Lưu ----------------
const setSaved = (t) => ($("vsb-saved").textContent = t);
function queueSave(part) {
  Object.assign(pending, part);
  setSaved("Đang lưu…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 500);
}
let saving = Promise.resolve();
/** Lưu phần đang chờ. Các lần lưu nối đuôi nhau; chờ hàm này xong là mọi thay đổi trước đó đã lên máy chủ (xuất / AI sửa cần vậy) */
function flushSave() {
  clearTimeout(saveTimer);
  const proj = P;
  if (!proj || !Object.keys(pending).length) return saving;
  const body = pending;
  pending = {};
  saving = saving.then(async () => {
    try {
      const r = await api.updateSubs(proj.id, body);
      if (P?.id !== proj.id) return; // đã đóng / mở dự án khác trong lúc lưu
      keep = r.keep;
      // máy chủ có thể đã kẹp lại giá trị: chỉ lấy cài đặt, không đè chữ đang gõ
      P.settings = r.project.settings;
      setSaved("Đã lưu");
      renderAll();
    } catch (e) {
      if (P?.id === proj.id) {
        pending = { ...body, ...pending }; // giữ lại để lần sau lưu tiếp
        setSaved("Lưu lỗi");
      }
      toast(e.message, "error");
    }
  });
  return saving;
}

// ---------------- Hoàn tác / Làm lại ----------------
let undoS = [];
let redoS = [];
let lastSnapAt = 0;
let sel = new Set(); // id các câu đang chọn
let lastPick = null;
const snapNow = () => JSON.stringify({ sentences: P.sentences, style: P.style, view: P.view, settings: P.settings });
/** Gọi TRƯỚC khi sửa. Các lần sửa liên tiếp (gõ chữ, kéo thanh) trong 1,5 giây gộp thành 1 bước. */
function snap(force) {
  const now = Date.now();
  const group = !force && now - lastSnapAt < 1500;
  lastSnapAt = now;
  if (group) return;
  undoS.push(snapNow());
  if (undoS.length > 80) undoS.shift();
  redoS = [];
  syncUndo();
}
function syncUndo() {
  $("vsb-undo").disabled = !undoS.length;
  $("vsb-redo").disabled = !redoS.length;
}
function restore(str) {
  const o = JSON.parse(str);
  Object.assign(P, o);
  sel = new Set([...sel].filter((id) => P.sentences.some((s) => s.id === id)));
  queueSave({ sentences: P.sentences, style: P.style, view: P.view, settings: P.settings });
  renderList();
  buildStyleUi();
  syncSettingsUi();
  fitFrame();
  renderAll();
  syncUndo();
}
function undo() {
  if (!undoS.length) return;
  redoS.push(snapNow());
  restore(undoS.pop());
}
function redo() {
  if (!redoS.length) return;
  undoS.push(snapNow());
  restore(redoS.pop());
}

// ---------------- Danh sách câu ----------------
const sentIdx = (id) => P.sentences.findIndex((s) => s.id === id);
const fmtS = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
function autosize(t) {
  t.style.height = "auto";
  t.style.height = `${t.scrollHeight}px`;
}

function renderList() {
  const box = $("vsb-list");
  box.innerHTML = P.sentences
    .map(
      (s) => `<div class="vsb-row" data-id="${s.id}">
      <input type="checkbox" data-a="pick" title="Chọn câu (giữ Shift để chọn liền một dải)" />
      <button type="button" class="pl" data-a="seek" title="Phát từ đây"><i class="fa-solid fa-play"></i></button>
      <span class="tm">${fmtS(s.start)}</span>
      <textarea rows="1" data-a="text" spellcheck="false">${esc(s.text)}</textarea>
      <button type="button" class="st" data-a="star" title="Nhấn từ: bôi đen chữ rồi bấm (đổi sang Font 2)"><i class="fa-solid fa-star"></i></button></div>`,
    )
    .join("");
  box.querySelectorAll("textarea").forEach(autosize);
  syncRows();
}

/** Cập nhật dấu chọn / cắt / ẩn trên các dòng + hộp "Đã chọn" */
function syncRows() {
  document.querySelectorAll("#vsb-list .vsb-row").forEach((r) => {
    const id = Number(r.dataset.id);
    const s = P.sentences[sentIdx(id)];
    if (!s) return;
    r.classList.toggle("sel", sel.has(id));
    r.classList.toggle("cut", s.cut);
    r.classList.toggle("hid", s.hidden);
    r.querySelector("[data-a=pick]").checked = sel.has(id);
  });
  const chosen = P.sentences.filter((s) => sel.has(s.id));
  const secs = chosen.reduce((t, s) => t + s.end - s.start, 0);
  const off = chosen.length ? "" : "disabled";
  document.querySelectorAll("[data-selbox]").forEach((b) => {
    b.innerHTML = `<span>Đã chọn <b>${chosen.length}</b> câu</span><span>${secs.toFixed(1)} giây</span><span class="grow"></span>
      <button type="button" class="vsb-pill" data-b="hide" ${off} title="Bỏ chữ phụ đề, giữ nguyên video">Xoá chữ</button>
      <button type="button" class="vsb-pill solid" data-b="cut" ${off} title="Cắt luôn đoạn video của các câu đã chọn">✂ Cắt bỏ đoạn nói</button>
      <button type="button" class="xbtn" data-b="clear" title="Bỏ chọn">✕</button>`;
  });
  document.querySelectorAll("#vsb-tl-subs i").forEach((i) => i.classList.toggle("sel", sel.has(Number(i.dataset.id))));
}

function sentChanged() {
  queueSave({ sentences: P.sentences });
}

function onSelAction(e) {
  const b = e.target.closest("[data-b]");
  if (!b || b.disabled || !P) return;
  const chosen = P.sentences.filter((s) => sel.has(s.id));
  if (b.dataset.b === "clear") {
    sel.clear();
    return syncRows();
  }
  if (!chosen.length) return;
  snap(true);
  const key = b.dataset.b === "cut" ? "cut" : "hidden";
  const to = !chosen.every((s) => s[key]); // tất cả đã bật rồi thì bấm lần nữa là bỏ
  for (const s of chosen) s[key] = to;
  sentChanged();
  syncRows();
  renderAll();
}

function onListClick(e) {
  const row = e.target.closest(".vsb-row");
  const btn = e.target.closest("[data-a]");
  if (!row || !btn) return;
  const s = P.sentences[sentIdx(Number(row.dataset.id))];
  if (!s) return;
  const a = btn.dataset.a;
  if (a === "seek") {
    $("vsb-video").currentTime = s.start;
    $("vsb-video").play().catch(() => {});
  } else if (a === "pick") {
    if (e.shiftKey && lastPick !== null && sentIdx(lastPick) >= 0) {
      const [x, y] = [sentIdx(lastPick), sentIdx(s.id)].sort((p, q) => p - q);
      for (let i = x; i <= y; i++) sel.add(P.sentences[i].id);
    } else if (btn.checked) sel.add(s.id);
    else sel.delete(s.id);
    lastPick = s.id;
    syncRows();
  } else if (a === "star") {
    const t = row.querySelector("textarea");
    const [a0, b0] = [t.selectionStart, t.selectionEnd];
    if (a0 === b0) return toast("Bôi đen từ cần nhấn trong ô chữ rồi bấm ngôi sao.");
    snap(true);
    const picked = t.value.slice(a0, b0);
    const next = /^\*[^*]+\*$/.test(picked) ? picked.slice(1, -1) : picked.includes("*") ? picked.replace(/\*/g, "") : `*${picked.trim()}*${/\s$/.test(picked) ? " " : ""}`;
    t.value = t.value.slice(0, a0) + next + t.value.slice(b0);
    s.text = t.value;
    autosize(t);
    sentChanged();
    updateCaption();
  }
}

function onListInput(e) {
  const t = e.target.closest("textarea[data-a=text]");
  if (!t) return;
  const s = P.sentences[sentIdx(Number(t.closest(".vsb-row").dataset.id))];
  if (!s) return;
  snap();
  s.text = t.value;
  autosize(t);
  sentChanged();
  updateCaption();
}

function insertSentence(start) {
  snap(true);
  const t = Math.max(0, Math.min(P.duration - 0.3, start));
  const id = 1 + Math.max(0, ...P.sentences.map((s) => s.id));
  P.sentences.push({ id, start: t, end: Math.min(P.duration, t + 2), text: "Chữ mới", cut: false, hidden: false });
  P.sentences.sort((x, y) => x.start - y.start);
  renderList();
  sentChanged();
  renderAll();
  const ta = $("vsb-list").querySelector(`[data-id="${id}"] textarea`);
  ta?.scrollIntoView({ block: "nearest" });
  ta?.focus();
  ta?.select();
}
const addSentence = () => insertSentence($("vsb-video").currentTime || 0);
function addAfterSelected() {
  const chosen = P.sentences.filter((s) => sel.has(s.id));
  if (!chosen.length) return addSentence();
  insertSentence(Math.max(...chosen.map((s) => s.end)));
}


// ---------------- Xem trước ----------------
function fitFrame() {
  if (!P) return;
  const st = document.querySelector(".vsb-stage");
  const [aw, ah] = ASPECT[P.view.aspect] || [9, 16];
  const W = Math.max(100, st.clientWidth - 16);
  const H = Math.max(100, st.clientHeight - 16);
  let w = W;
  let h = (w * ah) / aw;
  if (h > H) {
    h = H;
    w = (h * aw) / ah;
  }
  const f = $("vsb-frame");
  f.style.width = `${Math.floor(w)}px`;
  f.style.height = `${Math.floor(h)}px`;
  f.classList.toggle("fit-crop", P.view.fit === "crop");
  const src = $("vsb-video");
  src.style.filter = "";
}

const FONT_FALLBACK = "sans-serif";
function capStyle(f, size) {
  const px = (v) => `${(v / 10.8).toFixed(3)}cqmin`;
  return `font-family:"${f.font}",${FONT_FALLBACK};font-size:${px(size)};color:${f.color};font-weight:${f.bold ? 700 : 400};font-style:${f.italic ? "italic" : "normal"};${f.upper ? "text-transform:uppercase;" : ""}-webkit-text-stroke:${px(f.outline * 2)} ${f.outlineColor};paint-order:stroke fill;`;
}

function currentSentence(t) {
  return P.sentences.find((s) => !s.hidden && !s.cut && s.text.trim() && t >= s.start && t < s.end);
}

function updateCaption() {
  if (!P) return;
  const cap = $("vsb-cap");
  const on = P.view.subs_on;
  const s = on ? currentSentence($("vsb-video").currentTime) : null;
  const st = P.style;
  cap.style.cssText = `top:auto;bottom:auto;transform:none;`;
  if (st.pos === "top") cap.style.top = `${st.margin}%`;
  else if (st.pos === "bottom") cap.style.bottom = `${st.margin}%`;
  else {
    cap.style.top = "50%";
    cap.style.transform = "translateY(-50%)";
  }
  if (!s) {
    cap.innerHTML = "";
    return;
  }
  const parts = [];
  s.text.split("*").forEach((seg, i) => seg && parts.push({ t: seg, f2: i % 2 === 1 }));
  cap.innerHTML = parts.map((p) => `<span style="${capStyle(p.f2 ? st.f2 : st.f1, p.f2 ? st.f2.size : st.f1.size)}">${esc(p.t)}</span>`).join("");
  document.querySelectorAll("#vsb-list .vsb-row").forEach((r) => r.classList.toggle("on", Number(r.dataset.id) === s.id));
}

/** Đang ở chỗ bị cắt thì nhảy tới đoạn giữ lại kế tiếp */
function skipCut() {
  const v = $("vsb-video");
  const t = v.currentTime;
  if (!keep.length || keep.some((k) => t >= k.start - 0.02 && t < k.end)) return;
  const next = keep.find((k) => k.start > t);
  if (next) v.currentTime = next.start;
  else {
    v.pause();
    v.currentTime = keep[keep.length - 1].end - 0.05;
  }
}

function tick() {
  if (!P) return;
  const v = $("vsb-video");
  if (!v.paused) skipCut();
  $("vsb-time").textContent = `${fmtT(v.currentTime)} / ${fmtT(P.duration)}`;
  const hx = v.currentTime * pps();
  $("vsb-tl-head").style.left = `${hx}px`;
  const sc = $("vsb-tl-scroll");
  if (!v.paused && (hx < sc.scrollLeft || hx > sc.scrollLeft + sc.clientWidth - 40)) sc.scrollLeft = Math.max(0, hx - 80);
  updateCaption();
  raf = v.paused ? 0 : requestAnimationFrame(tick);
}

const pps = () => Number($("vsb-zoom").value) || 60;
function renderTimeline() {
  const D = P.duration || 1;
  const k = pps();
  $("vsb-tl").style.width = `${Math.ceil(D * k) + 20}px`;
  const step = [1, 2, 5, 10, 15, 30, 60, 120].find((s) => s * k >= 56) || 120;
  let ticks = "";
  for (let t = 0; t <= D; t += step) ticks += `<span style="left:${t * k}px">${fmtS(t)}</span>`;
  $("vsb-tl-ruler").innerHTML = ticks;
  $("vsb-tl-keep").innerHTML = keep.map((r) => `<i style="left:${r.start * k}px;width:${Math.max(2, (r.end - r.start) * k)}px"></i>`).join("");
  $("vsb-tl-subs").innerHTML = P.sentences
    .map((s) => `<i data-id="${s.id}" class="${s.cut ? "cut" : ""}${sel.has(s.id) ? " sel" : ""}" title="${esc(s.text)}" style="left:${s.start * k}px;width:${Math.max(4, (s.end - s.start) * k)}px">${esc(s.text.replace(/\*/g, ""))}</i>`)
    .join("");
}

function renderAll() {
  if (!P) return;
  renderTimeline();
  const kept = keep.reduce((t, k) => t + k.end - k.start, 0);
  $("vsb-summary").textContent = `${fmtT(P.duration)} → ${fmtT(kept)} (cắt ${fmtT(P.duration - kept)})`;
  $("vsb-cutinfo").innerHTML = `Video gốc <b>${fmtT(P.duration)}</b>, sau khi cắt còn <b>${fmtT(kept)}</b> (${keep.length} đoạn).<br>Tìm thấy ${P.silences.length} chỗ im lặng, ${P.fillers.length} tiếng "ừm, ờ".`;
  tick();
}

// ---------------- Cài đặt cắt + khung + kiểu chữ ----------------
function syncSettingsUi() {
  const s = P.settings;
  $("vsb-c-on").checked = s.silence.on;
  $("vsb-c-min").value = s.silence.min;
  $("vsb-c-before").value = s.silence.before;
  $("vsb-c-after").value = s.silence.after;
  $("vsb-c-noise").value = s.silence.noise;
  $("vsb-c-fill").checked = s.cut_fillers;
  $("vsb-aspect").value = P.view.aspect;
  $("vsb-fit").value = P.view.fit;
  $("vsb-quality").value = String(P.view.quality);
  $("vsb-subson").checked = P.view.subs_on;
  $("vsb-pos").value = P.style.pos;
  $("vsb-margin").value = P.style.margin;
}

function readSettings() {
  snap(true);
  const n = (id, d) => (Number.isFinite(Number($(id).value)) && $(id).value !== "" ? Number($(id).value) : d);
  P.settings = {
    ...P.settings,
    silence: { on: $("vsb-c-on").checked, min: n("vsb-c-min", 0.4), before: n("vsb-c-before", 0.08), after: n("vsb-c-after", 0.15), noise: n("vsb-c-noise", -32) },
    cut_fillers: $("vsb-c-fill").checked,
  };
  queueSave({ settings: P.settings });
}

function readView() {
  snap(true);
  P.view = { aspect: $("vsb-aspect").value, fit: $("vsb-fit").value, quality: Number($("vsb-quality").value), subs_on: $("vsb-subson").checked };
  queueSave({ view: P.view });
  fitFrame();
  updateCaption();
}

const PRESETS = {
  tiktok: { pos: "bottom", margin: 14, f1: { font: "Arial", size: 46, color: "#ffffff", bold: true, upper: false, italic: false, outline: 4, outlineColor: "#000000" }, f2: { font: "Arial", size: 54, color: "#ffd400", bold: true, upper: false, italic: false, outline: 4, outlineColor: "#000000" } },
  clean: { pos: "bottom", margin: 10, f1: { font: "Arial", size: 38, color: "#ffffff", bold: false, upper: false, italic: false, outline: 2, outlineColor: "#000000" }, f2: { font: "Arial", size: 38, color: "#7dd3fc", bold: true, upper: false, italic: false, outline: 2, outlineColor: "#000000" } },
  bold: { pos: "center", margin: 12, f1: { font: "Arial", size: 62, color: "#ffffff", bold: true, upper: true, italic: false, outline: 8, outlineColor: "#000000" }, f2: { font: "Arial", size: 72, color: "#f43f5e", bold: true, upper: true, italic: false, outline: 8, outlineColor: "#ffffff" } },
  soft: { pos: "bottom", margin: 16, f1: { font: "Tahoma", size: 40, color: "#ffffff", bold: true, upper: false, italic: false, outline: 3, outlineColor: "#a3154f" }, f2: { font: "Tahoma", size: 46, color: "#fbcfe8", bold: true, upper: false, italic: true, outline: 3, outlineColor: "#a3154f" } },
};

function buildStyleUi() {
  const opts = (cur) => {
    const names = fonts.map((f) => f.name);
    if (!names.includes(cur)) names.unshift(cur);
    return names.map((n) => `<option value="${esc(n)}" ${n === cur ? "selected" : ""}>${esc(n)}</option>`).join("");
  };
  document.querySelectorAll(".vsb-font").forEach((box) => {
    const f = P.style[box.dataset.f];
    [...box.children].forEach((c) => !c.classList.contains("vsb-ft") && c.remove());
    box.insertAdjacentHTML(
      "beforeend",
      `<select class="fontsel" data-k="font" style="font-family:'${esc(f.font)}'">${opts(f.font)}</select>
       <div class="r"><span>Cỡ chữ</span><input type="range" data-k="size" min="12" max="140" value="${f.size}" /><b data-v="size">${Math.round(f.size)}</b></div>
       <div class="r"><span>Màu chữ</span><input type="color" data-k="color" value="${f.color}" /></div>
       <div class="r"><span>Nét</span><div class="vsb-seg"><button type="button" data-t="0" class="${f.bold ? "" : "on"}">Thường</button><button type="button" data-t="1" class="${f.bold ? "on" : ""}">Đậm</button></div></div>
       <div class="r"><span>Nghiêng</span><input type="checkbox" class="vsb-sw" data-k="italic" ${f.italic ? "checked" : ""} /></div>
       <div class="r"><span>Viết hoa</span><input type="checkbox" class="vsb-sw" data-k="upper" ${f.upper ? "checked" : ""} /></div>
       <div class="r"><span>Viền</span><input type="range" data-k="outline" min="0" max="12" step="0.5" value="${f.outline}" /><input type="color" data-k="outlineColor" value="${f.outlineColor}" /></div>`,
    );
  });
}

function onStyleInput(e) {
  const box = e.target.closest(".vsb-font");
  if (!box || !P) return;
  const f = P.style[box.dataset.f];
  const k = e.target.dataset.k;
  if (!k) return;
  snap();
  f[k] = e.target.type === "checkbox" ? e.target.checked : ["size", "outline"].includes(k) ? Number(e.target.value) : e.target.value;
  if (k === "size") box.querySelector('[data-v="size"]').textContent = Math.round(f.size);
  if (k === "font") e.target.style.fontFamily = `'${f.font}'`;
  queueSave({ style: P.style });
  updateCaption();
}

function onStyleClick(e) {
  const b = e.target.closest(".vsb-seg button");
  const box = e.target.closest(".vsb-font");
  if (!b || !box) return;
  snap(true);
  const f = P.style[box.dataset.f];
  f.bold = b.dataset.t === "1";
  b.parentElement.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  queueSave({ style: P.style });
  updateCaption();
}

function applyPreset(name) {
  if (!PRESETS[name]) return;
  snap(true);
  P.style = JSON.parse(JSON.stringify(PRESETS[name]));
  queueSave({ style: P.style });
  buildStyleUi();
  syncSettingsUi();
  updateCaption();
}

/** Kéo phụ đề lên / xuống trên khung xem trước để đổi vị trí */
function startDrag(e) {
  if (!P) return;
  e.preventDefault();
  snap(true);
  const fr = $("vsb-frame").getBoundingClientRect();
  const move = (ev) => {
    const y = Math.min(100, Math.max(0, ((ev.clientY - fr.top) / fr.height) * 100));
    if (y < 38) Object.assign(P.style, { pos: "top", margin: Math.max(0, Math.min(40, Math.round(y - 4))) });
    else if (y > 62) Object.assign(P.style, { pos: "bottom", margin: Math.max(0, Math.min(40, Math.round(100 - y - 4))) });
    else P.style.pos = "center";
    $("vsb-pos").value = P.style.pos;
    $("vsb-margin").value = P.style.margin;
    updateCaption();
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    queueSave({ style: P.style });
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

// ---------------- AI sửa + xuất ----------------
async function polish() {
  const btn = $("vsb-polish");
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> AI đang sửa…`;
  try {
    await flushSave();
    const r = await api.polishSubs(P.id, true);
    P.sentences = r.project.sentences;
    keep = r.keep;
    renderList();
    renderAll();
    toast(r.changed ? `AI đã sửa ${r.changed} câu (chi phí ~$${r.cost}). Có thể sửa lại tay.` : "AI thấy phụ đề đã ổn.", "success");
  } catch (e) {
    toast(e.message, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
}

async function redetect() {
  const b = $("vsb-c-redo");
  b.disabled = true;
  try {
    readSettings();
    await flushSave();
    const r = await api.subsSilence(P.id, P.settings.silence.noise);
    P = { ...P, silences: r.project.silences, settings: r.project.settings };
    keep = r.keep;
    renderAll();
  } catch (e) {
    toast(e.message, "error");
  } finally {
    b.disabled = false;
  }
}

async function exportNow() {
  const b = $("vsb-export");
  b.disabled = true;
  try {
    await flushSave();
    const r = await api.exportSubs(P.id);
    pollExport(r.job.id);
  } catch (e) {
    toast(e.message, "error");
    b.disabled = false;
  }
}

async function pollExport(id) {
  clearTimeout(expTimer);
  let j;
  try {
    j = (await getVideoJob(id)).job;
  } catch {
    expTimer = setTimeout(() => pollExport(id), 3000);
    return;
  }
  const box = $("vsb-xprog");
  const run = j.state === "running" || j.state === "queued";
  box.hidden = !run;
  if (run) {
    $("vsb-xtext").textContent = j.state === "queued" ? `Đang chờ xuất (còn ${j.ahead || 0} video trước)` : "Đang xuất video có phụ đề";
    $("vsb-xpct").textContent = `${j.percent || 0}%`;
    $("vsb-xbar").style.width = `${j.percent || 0}%`;
    expTimer = setTimeout(() => pollExport(id), 1000);
    return;
  }
  $("vsb-export").disabled = false;
  if (j.state === "done") toast("Đã xuất xong. Xem ở Dựng tay → thư viện Đã xuất.", "success");
  else if (j.state === "error") toast(j.error || "Xuất lỗi", "error");
}

// ---------------- Khởi tạo ----------------
export function initVideoSubs() {
  if (ready || !$("vsb-pane")) return;
  ready = true;
  $("vsb-go").onclick = startBatch;
  $("vsb-stop").onclick = async () => {
    stopBatch = true;
    try {
      await api.cancelSubs();
    } catch {}
  };
  $("vsb-reload").onclick = loadStart;
  $("vsb-upload").onclick = () => $("vsb-file").click();
  $("vsb-file").onchange = (e) => {
    upload(e.target.files);
    e.target.value = "";
  };
  $("vsb-all").onchange = (e) => {
    vids.forEach((f) => (e.target.checked ? checked.add(f.name) : checked.delete(f.name)));
    renderVList();
  };
  $("vsb-open").onclick = () => projByFile.get(cur) && openProject(projByFile.get(cur).id);
  $("vsb-vlist").addEventListener("click", async (e) => {
    const row = e.target.closest(".vsb-vrow");
    if (!row) return;
    const name = row.dataset.file;
    if (e.target.closest("[data-a=del]")) {
      const p = projByFile.get(name);
      if (!p || !confirm("Xóa dự án phụ đề này? (video gốc vẫn còn)")) return;
      try {
        await api.deleteSubs(p.id);
      } catch (er) {
        toast(er.message, "error");
      }
      return loadProjects();
    }
    if (e.target.closest("[data-a=chk]")) {
      e.target.checked ? checked.add(name) : checked.delete(name);
      return syncCount();
    }
    selectVideo(name);
  });
  $("vsb-vlist").addEventListener("dblclick", (e) => {
    const row = e.target.closest(".vsb-vrow");
    if (row && projByFile.has(row.dataset.file)) openProject(projByFile.get(row.dataset.file).id);
  });
  $("vsb-back").onclick = closeProject;
  $("vsb-name").addEventListener("input", () => {
    P.name = $("vsb-name").value;
    queueSave({ name: P.name });
  });
  $("vsb-rail").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-p]");
    if (!b) return;
    $("vsb-rail").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll("[data-sp]").forEach((d) => (d.hidden = d.dataset.sp !== b.dataset.p));
  });
  const list = $("vsb-list");
  list.addEventListener("click", onListClick);
  list.addEventListener("input", onListInput);
  $("vsb-edit").addEventListener("click", onSelAction);
  $("vsb-add-after").onclick = addAfterSelected;
  $("vsb-undo").onclick = undo;
  $("vsb-redo").onclick = redo;
  $("vsb-zoom").addEventListener("input", () => P && (renderTimeline(), tick()));
  $("vsb-preset").addEventListener("change", (e) => {
    applyPreset(e.target.value);
    e.target.value = "";
  });
  $("vsb-cap").addEventListener("pointerdown", startDrag);
  document.addEventListener("keydown", (e) => {
    if (!P || $("vsb-edit").hidden || !(e.ctrlKey || e.metaKey) || e.target.closest("textarea,input")) return;
    if (e.key === "z" || e.key === "Z") (e.shiftKey ? redo : undo)(), e.preventDefault();
    if (e.key === "y" || e.key === "Y") redo(), e.preventDefault();
  });
  $("vsb-add").onclick = addSentence;
  $("vsb-polish").onclick = polish;
  $("vsb-export").onclick = exportNow;
  ["vsb-c-on", "vsb-c-min", "vsb-c-before", "vsb-c-after", "vsb-c-noise", "vsb-c-fill"].forEach((id) => $(id).addEventListener("change", readSettings));
  $("vsb-c-redo").onclick = redetect;
  ["vsb-aspect", "vsb-fit", "vsb-quality", "vsb-subson"].forEach((id) => $(id).addEventListener("change", readView));
  $("vsb-pos").addEventListener("change", () => {
    snap(true);
    P.style.pos = $("vsb-pos").value;
    queueSave({ style: P.style });
    updateCaption();
  });
  $("vsb-margin").addEventListener("input", () => {
    snap();
    P.style.margin = Number($("vsb-margin").value);
    queueSave({ style: P.style });
    updateCaption();
  });
  const right = document.querySelector(".vsb-right");
  right.addEventListener("input", onStyleInput);
  right.addEventListener("change", onStyleInput);
  right.addEventListener("click", onStyleClick);
  const v = $("vsb-video");
  v.addEventListener("play", () => {
    $("vsb-play").innerHTML = `<i class="fa-solid fa-pause"></i>`;
    skipCut();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
  });
  v.addEventListener("pause", () => ($("vsb-play").innerHTML = `<i class="fa-solid fa-play"></i>`));
  ["seeked", "timeupdate", "loadedmetadata"].forEach((ev) => v.addEventListener(ev, () => v.paused && tick()));
  $("vsb-play").onclick = () => (v.paused ? v.play().catch(() => {}) : v.pause());
  $("vsb-tl").addEventListener("click", (e) => {
    const r = $("vsb-tl").getBoundingClientRect();
    v.currentTime = Math.min(P.duration, Math.max(0, ((e.clientX - r.left) / r.width) * P.duration));
  });
  window.addEventListener("resize", fitFrame);
}

/** Mở thẻ */
export async function refreshVideoSubs() {
  if (!ready) return;
  if (P) return fitFrame();
  await loadStart();
}
