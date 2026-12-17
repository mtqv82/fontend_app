// File: src/js/video.js
// Trang VIDEO: đưa video thô lên máy chủ -> cắt / tách / ghép nhiều đoạn, thêm chữ, logo, nhạc nền, đổi khung hình
// -> máy chủ dựng thành MP4 bằng FFmpeg. Xem trước ngay trên trang (chữ + logo vẽ đè gần giống bản xuất).
// Dự án (các đoạn + cài đặt) lưu trong máy (localStorage), tải lại trang vẫn còn.
import { escapeHtml } from "./utils/utils.js";
import { showCustomAlert, showConfirm } from "./alert.js";
import {
  getVideoStatus,
  saveVideoConfig,
  listVideos,
  deleteVideoFile,
  renderVideo,
  getVideoJob,
  cancelVideoJob,
  uploadVideoFiles,
  videoUrl,
} from "./api/video.js";
import { initVideoAuto, refreshVideoAuto, showEditorTab } from "./video-auto.js";

const $ = (id) => document.getElementById(id);
const LS_KEY = "qv_video_project";
const ASPECT = { "16:9": 16 / 9, "9:16": 9 / 16, "1:1": 1, "4:5": 4 / 5 };
const TEXT_SIZE = { s: 0.05, m: 0.065, l: 0.085, xl: 0.11 }; // theo cạnh ngắn, giống máy chủ
const TEXT_BG = { none: "transparent", dark: "rgba(0,0,0,.55)", brand: "rgba(30,58,138,.85)", light: "rgba(255,255,255,.85)" };
const COLORS = ["#ffffff", "#ffd400", "#111827", "#ef4444", "#22c55e", "#38bdf8"];
const MIN_CLIP = 0.2;

let project = defaultProject();
let lib = { goc: [], nhac: [], xuat: [] };
let libKind = "goc";
let sel = 0; // đoạn đang chọn
let loadedSrc = "";
let playing = false; // đang phát nối các đoạn
let switching = false; // đang chuyển sang đoạn sau khi phát (bỏ qua sự kiện pause lúc đổi file)
let jobTimer = null;
let myJobId = null; // việc xuất của máy này (máy chủ xuất lần lượt, việc sau xếp hàng chờ)
let libTimer = null;
let saveTimer = null;
let ready = false;
let musicAudio = null;

function defaultProject() {
  return {
    clips: [],
    texts: [{ id: uid(), text: "", pos: "top", size: "m", color: "#ffffff", bg: "brand", from: 0, to: 4 }],
    aspect: "9:16",
    trans: { type: "none", dur: 0.4 }, // chuyển cảnh (AI làm video đặt; chưa có nút chỉnh ở màn này)
    fit: "blur",
    logo: { on: true, corner: "tr", size: 12 },
    audio: { keep: true, orig_vol: 100, music: "", music_vol: 35 },
    speed: 1,
    quality: 1080,
    fade: true,
    name: "",
  };
}
function uid() {
  return Math.random().toString(36).slice(2, 9);
}

// ---------- tiện ích ----------
const pretty = (name) => String(name || "").replace(/^\d{8}-\d{6}_/, "").replace(/\.[^.]+$/, "");
function fmt(t, dec = false) {
  t = Math.max(0, Number(t) || 0);
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return dec ? `${m}:${s.toFixed(1).padStart(4, "0")}` : `${m}:${String(Math.floor(s)).padStart(2, "0")}`;
}
/** "1:23.5" | "83.5" | "83,5" -> giây */
function parseTime(v) {
  const s = String(v || "").trim().replace(",", ".");
  if (!s) return NaN;
  const parts = s.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return NaN;
  return parts.reduce((t, n) => t * 60 + n, 0);
}
const fmtSize = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1024 ** 2))} MB`);
const clipLen = (c) => Math.max(0, c.end - c.start);
const rawTotal = () => project.clips.reduce((t, c) => t + clipLen(c), 0);
const total = () => rawTotal() / project.speed;
const offsetOf = (i) => project.clips.slice(0, i).reduce((t, c) => t + clipLen(c), 0);
const libItem = (name) => lib.goc.find((x) => x.name === name);

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(project));
    } catch {}
  }, 250);
}
function loadProject() {
  try {
    const p = JSON.parse(localStorage.getItem(LS_KEY) || "null");
    if (p && Array.isArray(p.clips)) {
      const d = defaultProject();
      project = { ...d, ...p, logo: { ...d.logo, ...p.logo }, audio: { ...d.audio, ...p.audio }, texts: Array.isArray(p.texts) ? p.texts : d.texts };
    }
  } catch {}
}

// ================== THƯ VIỆN ==================
async function loadLib({ quiet = false } = {}) {
  try {
    const r = await listVideos();
    lib = { goc: r.goc || [], nhac: r.nhac || [], xuat: r.xuat || [] };
  } catch (e) {
    if (!quiet) showCustomAlert(e.message, "error", "Không tải được danh sách video");
    return;
  }
  // Bỏ các đoạn mà video gốc đã bị xóa
  const before = project.clips.length;
  project.clips = project.clips.filter((c) => libItem(c.file));
  if (project.clips.length !== before) {
    sel = Math.min(sel, Math.max(0, project.clips.length - 1));
    save();
  }
  if (project.audio.music && !lib.nhac.some((m) => m.name === project.audio.music)) project.audio.music = "";
  renderLib();
  renderMusicSelect();
  renderSeq();
  // Video đang làm bản xem trước (HEVC...) -> hỏi lại sau ít giây
  clearTimeout(libTimer);
  if (lib.goc.some((v) => v.preview === "preparing")) libTimer = setTimeout(() => loadLib({ quiet: true }).then(loadPlayer), 3000);
}

function renderLib() {
  document.querySelectorAll("#vd-lib-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.kind === libKind));
  $("vd-drop").hidden = libKind === "xuat";
  $("vd-drop-text").textContent = libKind === "nhac" ? "Chọn hoặc kéo thả file nhạc vào đây" : "Chọn hoặc kéo thả video vào đây";
  $("vd-drop-hint").textContent = libKind === "nhac" ? "MP3, M4A, WAV…" : "MP4, MOV (iPhone), MKV… nhiều file 1 lúc";
  $("vd-file").accept = libKind === "nhac" ? "audio/*,.mp3,.m4a,.wav,.ogg,.flac,.aac" : "video/*,.mov,.mkv,.mts,.m2ts,.avi,.3gp";
  const items = lib[libKind] || [];
  const box = $("vd-lib-list");
  if (!items.length) {
    const msg = { goc: "Chưa có video nào. Tải video quay từ điện thoại / máy ảnh lên để bắt đầu.", nhac: "Chưa có nhạc nền.", xuat: "Chưa xuất video nào." }[libKind];
    box.innerHTML = `<div class="vd-lib-empty">${msg}</div>`;
    return;
  }
  box.innerHTML = items
    .map((it) => {
      const n = escapeHtml(it.name);
      const title = escapeHtml(pretty(it.name));
      if (it.error) return `<div class="vd-item err"><div class="vd-item-body"><b>${title}</b><small>${escapeHtml(it.error)}</small></div><button type="button" class="vd-ib danger" data-del="${n}" title="Xóa"><i class="fa-regular fa-trash-can"></i></button></div>`;
      const meta = [fmt(it.duration), it.width ? `${it.width}×${it.height}` : "", fmtSize(it.size)].filter(Boolean).join(" · ");
      const thumb =
        libKind === "nhac"
          ? `<div class="vd-thumb music"><i class="fa-solid fa-music"></i></div>`
          : `<div class="vd-thumb">${it.thumb ? `<img src="${videoUrl("thumb", libKind, it.name, `v=${Math.round(it.mtime)}`)}" alt="" loading="lazy" />` : `<i class="fa-solid fa-film"></i>`}<span>${fmt(it.duration)}</span></div>`;
      const badge = it.preview === "preparing" ? `<em class="vd-badge"><i class="fa-solid fa-spinner fa-spin"></i> đang chuẩn bị xem trước</em>` : "";
      let actions = "";
      if (libKind === "goc") {
        const used = project.clips.filter((c) => c.file === it.name).length;
        actions = `<button type="button" class="vd-ib primary" data-add="${n}" title="Thêm vào dự án"><i class="fa-solid fa-plus"></i></button>`;
        return `<div class="vd-item ${used ? "used" : ""}" data-add="${n}">${thumb}<div class="vd-item-body"><b title="${title}">${title}</b><small>${meta}</small>${badge}${used ? `<em class="vd-badge ok">đang dùng ×${used}</em>` : ""}</div><div class="vd-item-act">${actions}<button type="button" class="vd-ib danger" data-del="${n}" title="Xóa video gốc"><i class="fa-regular fa-trash-can"></i></button></div></div>`;
      }
      if (libKind === "nhac") {
        const on = project.audio.music === it.name;
        return `<div class="vd-item ${on ? "used" : ""}">${thumb}<div class="vd-item-body"><b title="${title}">${title}</b><small>${meta}</small>${on ? `<em class="vd-badge ok">đang dùng làm nhạc nền</em>` : ""}</div><div class="vd-item-act">
          <button type="button" class="vd-ib" data-listen="${n}" title="Nghe thử"><i class="fa-solid fa-headphones"></i></button>
          <button type="button" class="vd-ib primary" data-use-music="${n}" title="${on ? "Bỏ nhạc nền" : "Dùng làm nhạc nền"}"><i class="fa-solid ${on ? "fa-xmark" : "fa-check"}"></i></button>
          <button type="button" class="vd-ib danger" data-del="${n}" title="Xóa"><i class="fa-regular fa-trash-can"></i></button></div></div>`;
      }
      return `<div class="vd-item" data-view="${n}">${thumb}<div class="vd-item-body"><b title="${title}">${title}</b><small>${meta}</small></div><div class="vd-item-act">
        <button type="button" class="vd-ib" data-view="${n}" title="Xem"><i class="fa-solid fa-play"></i></button>
        <a class="vd-ib primary" href="${videoUrl("file", "xuat", it.name, "download=1")}" download="${n}" title="Tải về máy"><i class="fa-solid fa-download"></i></a>
        <button type="button" class="vd-ib danger" data-del="${n}" title="Xóa"><i class="fa-regular fa-trash-can"></i></button></div></div>`;
    })
    .join("");
}

async function onLibClick(e) {
  const del = e.target.closest("[data-del]");
  if (del) {
    e.stopPropagation();
    const name = del.dataset.del;
    const used = libKind === "goc" && project.clips.some((c) => c.file === name);
    const ok = await showConfirm({
      title: "Xóa file?",
      message: `Xóa "${pretty(name)}" khỏi máy chủ?${used ? " Các đoạn dùng video này trong dự án cũng bị bỏ." : ""} Không lấy lại được.`,
      confirmText: "Xóa",
      type: "danger",
    });
    if (!ok) return;
    try {
      await deleteVideoFile(libKind, name);
      if (libKind === "nhac" && project.audio.music === name) project.audio.music = "";
      await loadLib();
      loadPlayer();
    } catch (err) {
      showCustomAlert(err.message, "error", "Không xóa được");
    }
    return;
  }
  const listen = e.target.closest("[data-listen]");
  if (listen) {
    const src = videoUrl("file", "nhac", listen.dataset.listen);
    if (musicAudio && musicAudio.dataset.src === src && !musicAudio.paused) return musicAudio.pause();
    musicAudio?.pause();
    musicAudio = new Audio(src);
    musicAudio.dataset.src = src;
    musicAudio.play().catch(() => {});
    return;
  }
  const use = e.target.closest("[data-use-music]");
  if (use) {
    project.audio.music = project.audio.music === use.dataset.useMusic ? "" : use.dataset.useMusic;
    save();
    renderLib();
    renderMusicSelect();
    return;
  }
  const view = e.target.closest("[data-view]");
  if (view) return openViewer(view.dataset.view);
  const add = e.target.closest("[data-add]");
  if (add) addClip(add.dataset.add);
}

function addClip(name, { select = true } = {}) {
  const it = libItem(name);
  if (!it || it.error) return;
  project.clips.push({ id: uid(), file: name, start: 0, end: it.duration });
  if (!project.name) project.name = pretty(name);
  save();
  if (select) selectClip(project.clips.length - 1);
  renderSeq();
  renderLib();
  renderSettings();
}

// ---------- tải lên ----------
async function upload(files) {
  const kind = libKind === "nhac" ? "nhac" : "goc";
  const list = [...files];
  if (!list.length) return;
  const box = $("vd-upload");
  box.hidden = false;
  const sizeAll = list.reduce((t, f) => t + f.size, 0);
  const setP = (p) => {
    $("vd-upload-bar").style.width = `${Math.round(p * 100)}%`;
    $("vd-upload-text").textContent = p < 1 ? `Đang tải lên ${list.length} file (${fmtSize(sizeAll)})… ${Math.round(p * 100)}%` : "Đang đọc video…";
  };
  setP(0);
  try {
    const r = await uploadVideoFiles(kind, list, setP);
    const bad = (r.files || []).filter((f) => !f.ok);
    const good = (r.files || []).filter((f) => f.ok);
    await loadLib();
    if (kind === "goc") good.forEach((f, i) => addClip(f.name, { select: i === good.length - 1 }));
    if (bad.length) showCustomAlert(bad.map((f) => `${f.name}: ${f.error}`).join("\n"), "error", `${bad.length} file không dùng được`);
    else showCustomAlert(kind === "goc" ? `Đã thêm ${good.length} video vào dự án.` : `Đã tải lên ${good.length} file nhạc.`, "success", "Tải lên xong");
  } catch (e) {
    showCustomAlert(e.message, "error", "Tải lên lỗi");
  } finally {
    box.hidden = true;
    $("vd-file").value = "";
  }
}

// ================== CÁC ĐOẠN ==================
function renderSeq() {
  const box = $("vd-seq");
  const n = project.clips.length;
  $("vd-seq-total").textContent = n ? `${n} đoạn · tổng ${fmt(total())}${project.speed !== 1 ? ` (tốc độ ${project.speed}x)` : ""}` : "";
  $("vd-empty").hidden = n > 0;
  $("vd-trim").hidden = n === 0;
  if (!n) {
    box.innerHTML = `<div class="vd-seq-empty">Chưa có đoạn nào — bấm <b>+</b> ở video bên trái.</div>`;
    return;
  }
  box.innerHTML = project.clips
    .map((c, i) => {
      const it = libItem(c.file);
      return `<div class="vd-clip ${i === sel ? "active" : ""}" data-i="${i}" title="${escapeHtml(pretty(c.file))}">
        <div class="vd-clip-thumb">${it?.thumb ? `<img src="${videoUrl("thumb", "goc", c.file, `v=${Math.round(it.mtime)}`)}" alt="" />` : ""}<span class="vd-clip-no">${i + 1}</span><span class="vd-clip-len">${fmt(clipLen(c), true)}</span></div>
        <div class="vd-clip-name">${escapeHtml(pretty(c.file))}</div>
        <div class="vd-clip-act">
          <button type="button" data-move="-1" title="Lên trước" ${i === 0 ? "disabled" : ""}><i class="fa-solid fa-chevron-left"></i></button>
          <button type="button" data-dup title="Nhân đôi đoạn"><i class="fa-regular fa-clone"></i></button>
          <button type="button" data-move="1" title="Ra sau" ${i === n - 1 ? "disabled" : ""}><i class="fa-solid fa-chevron-right"></i></button>
          <button type="button" data-remove class="danger" title="Bỏ đoạn này"><i class="fa-solid fa-xmark"></i></button>
        </div>
      </div>`;
    })
    .join("");
}

function onSeqClick(e) {
  const card = e.target.closest(".vd-clip");
  if (!card) return;
  const i = Number(card.dataset.i);
  const mv = e.target.closest("[data-move]");
  if (mv) {
    const j = i + Number(mv.dataset.move);
    if (j < 0 || j >= project.clips.length) return;
    [project.clips[i], project.clips[j]] = [project.clips[j], project.clips[i]];
    sel = j;
  } else if (e.target.closest("[data-dup]")) {
    project.clips.splice(i + 1, 0, { ...project.clips[i], id: uid() });
    sel = i + 1;
  } else if (e.target.closest("[data-remove]")) {
    project.clips.splice(i, 1);
    sel = Math.min(sel >= i ? Math.max(0, sel - 1) : sel, Math.max(0, project.clips.length - 1));
  } else {
    stopPlay();
    selectClip(i);
    return;
  }
  stopPlay();
  save();
  renderSeq();
  renderLib();
  loadPlayer();
}

function selectClip(i, { autoplay = false } = {}) {
  sel = Math.max(0, Math.min(i, project.clips.length - 1));
  renderSeq();
  loadPlayer({ autoplay });
}

// ================== XEM TRƯỚC ==================
const player = () => $("vd-player");

function loadPlayer({ autoplay = false } = {}) {
  const v = player();
  const c = project.clips[sel];
  renderFrame();
  if (!c) {
    v.removeAttribute("src");
    v.load();
    loadedSrc = "";
    $("vd-wait").hidden = true;
    renderTrim();
    return;
  }
  const it = libItem(c.file);
  const waiting = it && (it.preview === "preparing" || it.preview === "none");
  $("vd-wait").hidden = !waiting;
  if (waiting) {
    if (it.preview === "none") fetch(videoUrl("preview", "goc", c.file), { headers: { Range: "bytes=0-0" } }).then(() => loadLib({ quiet: true })).catch(() => {});
    v.removeAttribute("src");
    loadedSrc = "";
    renderTrim();
    return;
  }
  const src = videoUrl("preview", "goc", c.file, `v=${Math.round(it?.mtime || 0)}`);
  if (autoplay) switching = true;
  const go = () => {
    v.playbackRate = project.speed;
    if (v.currentTime < c.start || v.currentTime > c.end - 0.05) v.currentTime = c.start;
    renderTrim();
    renderOverlay();
    if (autoplay) v.play().catch(() => {}).finally(() => (switching = false));
  };
  if (loadedSrc !== src) {
    loadedSrc = src;
    v.src = src;
    v.addEventListener("loadedmetadata", () => ((v.currentTime = c.start), go()), { once: true });
  } else {
    v.currentTime = c.start;
    go();
  }
  $("vd-frame-bg").src = it?.thumb ? videoUrl("thumb", "goc", c.file, `v=${Math.round(it.mtime)}`) : "";
}

/** Khung xem trước đúng tỉ lệ khung hình đã chọn */
function renderFrame() {
  const frame = $("vd-frame");
  const stage = $("vd-stage");
  let ar = ASPECT[project.aspect];
  if (!ar) {
    const first = libItem(project.clips[0]?.file);
    ar = first?.width ? first.width / first.height : 16 / 9;
  }
  const sw = stage.clientWidth - 24;
  const sh = stage.clientHeight - 24;
  let w = sw;
  let h = w / ar;
  if (h > sh) {
    h = sh;
    w = h * ar;
  }
  frame.style.width = `${Math.max(80, Math.floor(w))}px`;
  frame.style.height = `${Math.max(80, Math.floor(h))}px`;
  frame.dataset.fit = project.fit;
  const logo = $("vd-logo");
  logo.hidden = !project.logo.on;
  logo.dataset.corner = project.logo.corner;
  frame.style.setProperty("--k", project.logo.size);
  frame.classList.toggle("logo-top", project.logo.on && project.logo.corner.startsWith("t"));
}

/** Thời điểm trên video thành phẩm (đã tính tốc độ) */
function outTime() {
  const c = project.clips[sel];
  if (!c) return 0;
  return (offsetOf(sel) + Math.max(0, Math.min(clipLen(c), player().currentTime - c.start))) / project.speed;
}

function renderOverlay() {
  const t = outTime();
  const box = $("vd-overlays");
  box.innerHTML = project.texts
    .filter((x) => x.text.trim() && t >= (Number(x.from) || 0) && (!Number(x.to) || t <= Number(x.to)))
    .map((x) => {
      const style = `--fs:${TEXT_SIZE[x.size] || TEXT_SIZE.m};color:${x.color};background:${TEXT_BG[x.bg] || TEXT_BG.dark}`;
      return `<div class="vd-ov ${x.pos} ${x.bg === "none" ? "outline" : ""}" style="${style}">${escapeHtml(x.text.trim()).replace(/\n/g, "<br>")}</div>`;
    })
    .join("");
  $("vd-time").textContent = `${fmt(t, true)} / ${fmt(total(), true)}`;
  $("vd-tl-note").textContent = project.clips.length > 1 ? `Đoạn ${sel + 1}/${project.clips.length}` : "";
  // vạch đang xem trên thanh cắt
  const c = project.clips[sel];
  const it = c && libItem(c.file);
  if (it?.duration) $("vd-range-head").style.left = `${(player().currentTime / it.duration) * 100}%`;
}

// Phát nối các đoạn: tới cuối đoạn -> sang đoạn sau (giống video thành phẩm)
function tick() {
  if (!playing) return;
  const v = player();
  const c = project.clips[sel];
  if (c && v.currentTime >= c.end - 0.02) {
    if (sel < project.clips.length - 1) {
      selectClip(sel + 1, { autoplay: true });
    } else {
      v.pause();
      v.currentTime = c.end;
      stopPlay();
    }
  }
  renderOverlay();
  requestAnimationFrame(tick);
}
function togglePlay() {
  const v = player();
  if (!project.clips.length || !v.src) return;
  if (playing) {
    v.pause();
    return stopPlay();
  }
  const c = project.clips[sel];
  if (v.currentTime >= c.end - 0.05) {
    // hết video -> phát lại từ đầu dự án; hết đoạn -> đoạn sau
    if (sel === project.clips.length - 1) return selectClip(0, { autoplay: true }), startPlay();
    return selectClip(sel + 1, { autoplay: true }), startPlay();
  }
  startPlay();
  v.play().catch(() => stopPlay()); // trình duyệt chặn / video lỗi -> trả nút về Phát
}
function startPlay() {
  playing = true;
  $("vd-play").innerHTML = `<i class="fa-solid fa-pause"></i>`;
  requestAnimationFrame(tick);
}
function stopPlay() {
  playing = false;
  $("vd-play").innerHTML = `<i class="fa-solid fa-play"></i>`;
}

// ================== CẮT ==================
function renderTrim() {
  const c = project.clips[sel];
  const it = c && libItem(c.file);
  if (!c || !it) return;
  const d = it.duration || 1;
  $("vd-trim-no").textContent = sel + 1;
  $("vd-trim-name").textContent = `${pretty(c.file)} · dài ${fmt(d, true)}`;
  $("vd-r-start").value = Math.round((c.start / d) * 1000);
  $("vd-r-end").value = Math.round((c.end / d) * 1000);
  $("vd-range-keep").style.left = `${(c.start / d) * 100}%`;
  $("vd-range-keep").style.width = `${((c.end - c.start) / d) * 100}%`;
  if (document.activeElement !== $("vd-t-start")) $("vd-t-start").value = fmt(c.start, true);
  if (document.activeElement !== $("vd-t-end")) $("vd-t-end").value = fmt(c.end, true);
  $("vd-trim-len").textContent = fmt(clipLen(c), true);
}

function setTrim(which, t, { seek = true } = {}) {
  const c = project.clips[sel];
  const it = c && libItem(c.file);
  if (!c || !it || !Number.isFinite(t)) return renderTrim();
  const d = it.duration;
  if (which === "start") c.start = Math.max(0, Math.min(t, c.end - MIN_CLIP));
  else c.end = Math.min(d, Math.max(t, c.start + MIN_CLIP));
  if (seek) player().currentTime = which === "start" ? c.start : Math.max(c.start, c.end - 0.05);
  save();
  renderTrim();
  renderSeq();
  renderOverlay();
}

function splitHere() {
  const c = project.clips[sel];
  if (!c) return;
  const t = player().currentTime;
  if (t <= c.start + MIN_CLIP || t >= c.end - MIN_CLIP) {
    return showCustomAlert("Tua tới chỗ muốn tách (cách đầu và cuối đoạn ít nhất 0,2 giây) rồi bấm lại.", "warning", "Chưa tách được");
  }
  stopPlay();
  player().pause();
  project.clips.splice(sel + 1, 0, { ...c, id: uid(), start: t });
  c.end = t;
  save();
  renderSeq();
  renderTrim();
  showCustomAlert("Đã tách làm 2 đoạn. Muốn bỏ khúc nào thì bấm ✕ ở đoạn đó, hoặc kéo lại điểm cắt.", "success", "Đã tách");
}

// ================== CÀI ĐẶT ==================
function renderSettings() {
  document.querySelectorAll("#vd-aspect button").forEach((b) => b.classList.toggle("active", b.dataset.v === project.aspect));
  $("vd-fit").value = project.fit;
  $("vd-logo-on").checked = project.logo.on;
  $("vd-logo-corner").value = project.logo.corner;
  $("vd-logo-size").value = String(project.logo.size);
  $("vd-logo-opts").classList.toggle("off", !project.logo.on);
  $("vd-keep").checked = project.audio.keep;
  $("vd-orig").value = project.audio.orig_vol;
  $("vd-orig-v").textContent = `${project.audio.orig_vol}%`;
  $("vd-orig-wrap").classList.toggle("off", !project.audio.keep);
  $("vd-mvol").value = project.audio.music_vol;
  $("vd-mvol-v").textContent = `${project.audio.music_vol}%`;
  $("vd-mvol-wrap").classList.toggle("off", !project.audio.music);
  $("vd-speed").value = String(project.speed);
  $("vd-quality").value = String(project.quality);
  $("vd-fade").checked = project.fade;
  if (document.activeElement !== $("vd-name")) $("vd-name").value = project.name;
  player().muted = $("vd-muted").checked;
  player().volume = Math.min(1, project.audio.keep ? project.audio.orig_vol / 100 : 0);
  renderTexts();
  renderFrame();
  renderOverlay();
}

function renderMusicSelect() {
  const s = $("vd-music");
  s.innerHTML =
    `<option value="">— Không có nhạc —</option>` +
    lib.nhac.filter((m) => !m.error).map((m) => `<option value="${escapeHtml(m.name)}">${escapeHtml(pretty(m.name))} (${fmt(m.duration)})</option>`).join("");
  s.value = project.audio.music || "";
  $("vd-mvol-wrap").classList.toggle("off", !project.audio.music);
}

function renderTexts() {
  const box = $("vd-texts");
  if (document.activeElement && box.contains(document.activeElement)) return; // đang gõ: không vẽ lại
  if (!project.texts.length) {
    box.innerHTML = `<div class="vd-hint">Chưa có chữ. Bấm <b>Thêm chữ</b> để thêm tiêu đề, giá bán, hotline…</div>`;
    return;
  }
  box.innerHTML = project.texts
    .map(
      (t, i) => `<div class="vd-text" data-id="${t.id}">
      <div class="vd-text-head"><b>Chữ ${i + 1}</b><span class="vd-spacer"></span>
        <button type="button" class="vd-ib danger" data-tdel title="Xóa chữ này"><i class="fa-regular fa-trash-can"></i></button></div>
      <textarea data-f="text" rows="2" maxlength="300" placeholder="${i === 0 ? "vd: PC Gaming i5 12400F – chỉ 9.755.000đ" : "vd: Hotline 0943.17.13.19"}">${escapeHtml(t.text)}</textarea>
      <div class="vd-row">
        <label class="vd-field">Vị trí<select data-f="pos">
          <option value="top" ${t.pos === "top" ? "selected" : ""}>Trên</option>
          <option value="center" ${t.pos === "center" ? "selected" : ""}>Giữa</option>
          <option value="bottom" ${t.pos === "bottom" ? "selected" : ""}>Dưới</option></select></label>
        <label class="vd-field">Cỡ chữ<select data-f="size">
          <option value="s" ${t.size === "s" ? "selected" : ""}>Nhỏ</option>
          <option value="m" ${t.size === "m" ? "selected" : ""}>Vừa</option>
          <option value="l" ${t.size === "l" ? "selected" : ""}>Lớn</option>
          <option value="xl" ${t.size === "xl" ? "selected" : ""}>Rất lớn</option></select></label>
        <label class="vd-field">Nền chữ<select data-f="bg">
          <option value="brand" ${t.bg === "brand" ? "selected" : ""}>Xanh đậm</option>
          <option value="dark" ${t.bg === "dark" ? "selected" : ""}>Đen mờ</option>
          <option value="light" ${t.bg === "light" ? "selected" : ""}>Trắng</option>
          <option value="none" ${t.bg === "none" ? "selected" : ""}>Không nền (viền chữ)</option></select></label>
      </div>
      <div class="vd-row vd-text-row2">
        <div class="vd-colors">${COLORS.map((c) => `<button type="button" data-color="${c}" class="${t.color === c ? "on" : ""}" style="background:${c}" title="${c}"></button>`).join("")}</div>
        <label class="vd-time-f">Hiện từ <input type="text" data-f="from" value="${fmt(t.from, true)}" /></label>
        <label class="vd-time-f">đến <input type="text" data-f="to" value="${Number(t.to) ? fmt(t.to, true) : ""}" placeholder="hết" /></label>
      </div>
    </div>`,
    )
    .join("");
}

function onTextInput(e) {
  const el = e.target.closest("[data-f]");
  const card = e.target.closest(".vd-text");
  if (!el || !card) return;
  const t = project.texts.find((x) => x.id === card.dataset.id);
  if (!t) return;
  const f = el.dataset.f;
  if (f === "from" || f === "to") {
    if (e.type !== "change") return;
    const v = parseTime(el.value);
    t[f] = f === "to" && !String(el.value).trim() ? 0 : Number.isFinite(v) ? Math.max(0, v) : t[f];
    el.value = f === "to" && !t.to ? "" : fmt(t[f], true);
  } else t[f] = el.value;
  save();
  renderOverlay();
}
function onTextClick(e) {
  const card = e.target.closest(".vd-text");
  if (!card) return;
  const idx = project.texts.findIndex((x) => x.id === card.dataset.id);
  if (e.target.closest("[data-tdel]")) {
    project.texts.splice(idx, 1);
    save();
    $("vd-texts").blur();
    document.activeElement?.blur();
    renderTexts();
    renderOverlay();
    return;
  }
  const col = e.target.closest("[data-color]");
  if (col) {
    project.texts[idx].color = col.dataset.color;
    card.querySelectorAll("[data-color]").forEach((b) => b.classList.toggle("on", b === col));
    save();
    renderOverlay();
  }
}
/** Bấm vào ô chữ -> tua tới lúc chữ đó hiện để xem ngay */
function seekToText(e) {
  const card = e.target.closest(".vd-text");
  if (!card || playing) return;
  const t = project.texts.find((x) => x.id === card.dataset.id);
  if (!t || !project.clips.length) return;
  const target = (Number(t.from) || 0) * project.speed + 0.05; // giây trên dòng thời gian gốc
  let acc = 0;
  for (let i = 0; i < project.clips.length; i++) {
    const len = clipLen(project.clips[i]);
    if (target <= acc + len || i === project.clips.length - 1) {
      const local = project.clips[i].start + Math.min(len, Math.max(0, target - acc));
      if (i !== sel) {
        sel = i;
        renderSeq();
        loadPlayer();
      }
      const v = player();
      const apply = () => ((v.currentTime = local), renderOverlay());
      v.readyState >= 1 ? apply() : v.addEventListener("loadedmetadata", () => setTimeout(apply, 0), { once: true });
      return;
    }
    acc += len;
  }
}

// ================== XUẤT ==================
function spec() {
  return {
    clips: project.clips.map((c) => ({ file: c.file, start: +c.start.toFixed(3), end: +c.end.toFixed(3), ...(c.motion ? { motion: c.motion } : {}) })),
    aspect: project.aspect,
    trans: project.trans,
    fit: project.fit,
    quality: project.quality,
    texts: project.texts.filter((t) => t.text.trim()).map(({ text, pos, size, color, bg, from, to }) => ({ text, pos, size, color, bg, from, to })),
    logo: project.logo,
    audio: project.audio,
    speed: project.speed,
    fade: project.fade,
    name: project.name,
  };
}

async function startRender() {
  if (!project.clips.length) return showCustomAlert("Thêm ít nhất 1 đoạn video trước.", "warning", "Chưa có video");
  stopPlay();
  player().pause();
  $("vd-render").disabled = true;
  try {
    const r = await renderVideo(spec());
    myJobId = r.job.id;
    showJob(r.job);
    pollJob();
  } catch (e) {
    $("vd-render").disabled = false;
    showCustomAlert(e.message, "error", "Không xuất được");
  }
}

function showJob(job) {
  const queued = job?.state === "queued";
  const running = job?.state === "running" || queued;
  $("vd-job").hidden = !running;
  $("vd-cancel").hidden = !running;
  $("vd-render").disabled = running;
  if (!running) return;
  if (queued) {
    $("vd-job-pct").textContent = "";
    $("vd-job-bar").style.width = "0%";
    $("vd-job-text").textContent = `Đang chờ tới lượt (còn ${job.ahead} video xuất trước)…`;
    return;
  }
  const pct = Math.floor(job.percent || 0);
  $("vd-job-pct").textContent = `${pct}%`;
  $("vd-job-bar").style.width = `${pct}%`;
  $("vd-job-text").textContent = job.eta != null ? `Đang xuất… còn khoảng ${fmt(job.eta)}` : "Đang xuất…";
}

async function pollJob() {
  clearTimeout(jobTimer);
  let job;
  try {
    job = (await getVideoJob(myJobId)).job;
  } catch {
    jobTimer = setTimeout(pollJob, 2000);
    return;
  }
  showJob(job);
  if (job.state === "running" || job.state === "queued") {
    jobTimer = setTimeout(pollJob, 700);
    return;
  }
  if (job.state === "done") {
    libKind = "xuat";
    await loadLib({ quiet: true });
    showCustomAlert(`Đã xuất xong "${pretty(job.name)}" (${fmt(job.elapsed)}). Bấm Tải về để lưu vào máy.`, "success", "Xuất video xong");
    openViewer(job.name);
  } else if (job.state === "error") showCustomAlert(job.error || "Lỗi không rõ", "error", "Xuất video lỗi");
  else if (job.state === "cancelled") showCustomAlert("Đã hủy xuất video.", "warning", "Đã hủy");
}

// ---------- xem video đã xuất ----------
function openViewer(name) {
  const m = $("vd-modal");
  $("vd-modal-title").textContent = pretty(name);
  $("vd-modal-dl").href = videoUrl("file", "xuat", name, "download=1");
  $("vd-modal-dl").setAttribute("download", name);
  $("vd-modal-video").src = videoUrl("file", "xuat", name);
  m.classList.add("show");
  m.setAttribute("aria-hidden", "false");
  $("vd-modal-video").play().catch(() => {});
}
function closeViewer() {
  const m = $("vd-modal");
  if (!m.classList.contains("show")) return;
  $("vd-modal-video").pause();
  $("vd-modal-video").removeAttribute("src");
  m.classList.remove("show");
  m.setAttribute("aria-hidden", "true");
}

// ---------- thư mục lưu ----------
async function changeDir() {
  const foot = document.querySelector(".vd-lib-foot");
  if (foot.querySelector("input")) return;
  const cur = (await getVideoStatus().catch(() => ({}))) || {};
  foot.innerHTML = `<input type="text" id="vd-dir-in" placeholder="vd: E:\\Video_QuocVuong (để trống = mặc định)" value="${escapeHtml(cur.custom_dir || "")}" />
    <button type="button" class="vd-link" id="vd-dir-save">Lưu</button><button type="button" class="vd-link" id="vd-dir-cancel">Hủy</button>`;
  const restore = () => {
    foot.innerHTML = `<span title="Thư mục lưu video trên máy chủ"><i class="fa-regular fa-folder-open"></i> <span id="vd-dir">…</span></span><button type="button" class="vd-link" id="vd-dir-btn">Đổi</button>`;
    $("vd-dir-btn").onclick = changeDir;
    refreshStatus();
  };
  $("vd-dir-in").focus();
  $("vd-dir-cancel").onclick = restore;
  $("vd-dir-save").onclick = async () => {
    try {
      await saveVideoConfig($("vd-dir-in").value);
      restore();
      await loadLib();
      loadPlayer();
      showCustomAlert("Đã đổi thư mục lưu video. Video cũ vẫn nằm ở thư mục trước (chép sang nếu cần).", "success", "Đã lưu");
    } catch (e) {
      showCustomAlert(e.message, "error", "Không đổi được thư mục");
    }
  };
}

async function refreshStatus() {
  try {
    const s = await getVideoStatus();
    $("vd-missing").hidden = s.ffmpeg;
    if ($("vd-dir")) $("vd-dir").textContent = s.dir;
    if (s.job?.state === "running") {
      myJobId = s.job.id;
      showJob(s.job);
      pollJob();
    }
    return true;
  } catch (e) {
    const box = $("vd-missing");
    box.hidden = false;
    box.querySelector("div").innerHTML =
      e.status === 404
        ? "<b>Máy chủ đang chạy bản cũ, chưa có chức năng Video.</b> Tắt cửa sổ server (cửa sổ đen) rồi mở lại, sau đó bấm Ctrl+Shift+R."
        : `<b>Không kết nối được máy chủ:</b> ${escapeHtml(e.message)}`;
    return false;
  }
}

// ================== KHỞI TẠO ==================
function bind() {
  $("vd-lib-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-kind]");
    if (!b) return;
    libKind = b.dataset.kind;
    renderLib();
  });
  $("vd-lib-list").addEventListener("click", onLibClick);
  $("vd-file").addEventListener("change", (e) => upload(e.target.files));
  const drop = $("vd-drop");
  ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => (e.preventDefault(), drop.classList.add("over"))));
  ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("over")));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    upload(e.dataTransfer.files);
  });
  $("vd-dir-btn").onclick = changeDir;

  $("vd-seq").addEventListener("click", onSeqClick);
  // Bản dựng của thẻ "AI làm video" -> nạp vào màn Dựng tay để xem lại / chỉnh / xuất
  window.addEventListener("qv-video-open-editor", (e) => openSpecInEditor(e.detail?.spec));
  $("vd-clear").addEventListener("click", async () => {
    if (project.clips.length && !(await showConfirm({ title: "Làm dự án mới?", message: "Bỏ các đoạn, chữ và cài đặt hiện tại (video gốc trên máy chủ vẫn giữ).", confirmText: "Làm mới" }))) return;
    stopPlay();
    project = defaultProject();
    sel = 0;
    save();
    renderSeq();
    renderLib();
    renderSettings();
    loadPlayer();
  });

  // xem trước
  const v = player();
  $("vd-play").addEventListener("click", togglePlay);
  v.addEventListener("click", togglePlay);
  v.addEventListener("pause", () => !switching && playing && v.currentTime < (project.clips[sel]?.end ?? 0) - 0.05 && stopPlay());
  v.addEventListener("timeupdate", () => !playing && renderOverlay());
  v.addEventListener("seeked", renderOverlay);
  v.addEventListener("error", () => {
    if (!v.getAttribute("src")) return;
    $("vd-wait").hidden = false;
    $("vd-wait").innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Trình duyệt không phát được video này (vẫn xuất được bình thường).`;
  });
  v.addEventListener("loadeddata", () => {
    $("vd-wait").innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Đang chuẩn bị bản xem trước…`;
  });
  $("vd-muted").addEventListener("change", () => (player().muted = $("vd-muted").checked));
  new ResizeObserver(() => renderFrame()).observe($("vd-stage"));

  // cắt
  const rs = $("vd-r-start");
  const re = $("vd-r-end");
  const dur = () => libItem(project.clips[sel]?.file)?.duration || 0;
  rs.addEventListener("input", () => setTrim("start", (rs.value / 1000) * dur()));
  re.addEventListener("input", () => setTrim("end", (re.value / 1000) * dur()));
  $("vd-range").addEventListener("pointerdown", (e) => {
    if (e.target.tagName === "INPUT") return;
    const r = $("vd-range").getBoundingClientRect();
    const t = ((e.clientX - r.left) / r.width) * dur();
    const c = project.clips[sel];
    if (c) player().currentTime = Math.min(c.end, Math.max(c.start, t));
  });
  $("vd-t-start").addEventListener("change", (e) => setTrim("start", parseTime(e.target.value)));
  $("vd-t-end").addEventListener("change", (e) => setTrim("end", parseTime(e.target.value)));
  $("vd-set-start").addEventListener("click", () => setTrim("start", player().currentTime, { seek: false }));
  $("vd-set-end").addEventListener("click", () => setTrim("end", player().currentTime, { seek: false }));
  $("vd-split").addEventListener("click", splitHere);

  // cài đặt
  $("vd-aspect").addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]");
    if (!b) return;
    project.aspect = b.dataset.v;
    save();
    renderSettings();
  });
  const bindVal = (id, fn, ev = "change") =>
    $(id).addEventListener(ev, (e) => {
      fn(e.target);
      save();
      renderSettings();
      renderSeq();
    });
  bindVal("vd-fit", (el) => (project.fit = el.value));
  bindVal("vd-logo-on", (el) => (project.logo.on = el.checked));
  bindVal("vd-logo-corner", (el) => (project.logo.corner = el.value));
  bindVal("vd-logo-size", (el) => (project.logo.size = Number(el.value)));
  bindVal("vd-keep", (el) => (project.audio.keep = el.checked));
  bindVal("vd-orig", (el) => (project.audio.orig_vol = Number(el.value)), "input");
  bindVal("vd-mvol", (el) => (project.audio.music_vol = Number(el.value)), "input");
  bindVal("vd-music", (el) => ((project.audio.music = el.value), renderLib()));
  bindVal("vd-speed", (el) => ((project.speed = Number(el.value)), (player().playbackRate = project.speed)));
  bindVal("vd-quality", (el) => (project.quality = Number(el.value)));
  bindVal("vd-fade", (el) => (project.fade = el.checked));
  $("vd-name").addEventListener("input", (e) => ((project.name = e.target.value), save()));

  $("vd-add-text").addEventListener("click", () => {
    const last = project.texts[project.texts.length - 1];
    project.texts.push({ id: uid(), text: "", pos: last?.pos === "bottom" ? "top" : "bottom", size: "s", color: "#ffd400", bg: "none", from: 0, to: 0 });
    save();
    renderTexts();
    $("vd-texts").lastElementChild?.querySelector("textarea")?.focus();
  });
  const texts = $("vd-texts");
  texts.addEventListener("input", onTextInput);
  texts.addEventListener("change", onTextInput);
  texts.addEventListener("click", onTextClick);
  texts.addEventListener("focusin", seekToText);

  $("vd-render").addEventListener("click", startRender);
  $("vd-cancel").addEventListener("click", async () => {
    try {
      await cancelVideoJob(myJobId);
    } catch {}
    pollJob();
  });
  $("vd-modal-close").addEventListener("click", closeViewer);
  $("vd-modal").addEventListener("click", (e) => e.target.id === "vd-modal" && closeViewer());

  document.addEventListener("keydown", (e) => {
    if (!$("page-video")?.classList.contains("active")) return;
    if (document.querySelector(".vd-page")?.hidden) return; // đang ở thẻ Mẫu / Làm theo mẫu
    if (e.key === "Escape") return closeViewer();
    if (e.target.closest("input, textarea, select, [contenteditable]") || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.code === "Space") {
      e.preventDefault();
      togglePlay();
    } else if (e.key === "[") setTrim("start", player().currentTime, { seek: false });
    else if (e.key === "]") setTrim("end", player().currentTime, { seek: false });
  });
}

/** Nạp bản dựng (cùng định dạng spec() / máy chủ) vào màn Dựng tay */
function openSpecInEditor(sp) {
  if (!sp || !Array.isArray(sp.clips) || !sp.clips.length) return;
  stopPlay();
  const d = defaultProject();
  project = {
    ...d,
    name: sp.name || "",
    aspect: sp.aspect || d.aspect,
    fit: sp.fit || d.fit,
    quality: sp.quality || d.quality,
    speed: sp.speed || 1,
    fade: sp.fade !== false,
    trans: sp.trans?.type ? { type: sp.trans.type, dur: sp.trans.dur || 0.4 } : d.trans,
    logo: { ...d.logo, ...sp.logo },
    audio: { ...d.audio, ...sp.audio },
    clips: sp.clips.map((c) => ({ id: uid(), file: c.file, start: Number(c.start) || 0, end: Number(c.end) || 0, ...(c.motion ? { motion: c.motion } : {}) })),
    texts: (sp.texts || []).length
      ? sp.texts.map((t) => ({ id: uid(), text: t.text, pos: t.pos || "bottom", size: t.size || "m", color: t.color || "#ffffff", bg: t.bg || "dark", from: Number(t.from) || 0, to: Number(t.to) || 0 }))
      : d.texts,
  };
  sel = 0;
  save();
  showEditorTab();
  renderSeq();
  renderLib();
  renderSettings();
  loadPlayer();
}

export async function loadVideoHTML() {
  const box = $("page-video");
  if (!box) return;
  try {
    box.innerHTML = await (await fetch("./components/video.html")).text();
  } catch (err) {
    console.error(err);
    return;
  }
  loadProject();
  bind();
  renderSettings();
  renderSeq();
  ready = true;
  initVideoAuto();
}

/** Mở trang: kiểm tra máy chủ + nạp lại thư viện (cả 2 thẻ Mẫu video / Làm theo mẫu) */
export async function refreshVideoPage() {
  if (!ready) return;
  refreshVideoAuto();
  if (!(await refreshStatus())) return;
  await loadLib();
  renderSettings();
  if (!loadedSrc) loadPlayer();
}
