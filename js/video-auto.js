// File: src/js/video-auto.js
// Trang VIDEO, 2 thẻ (ngoài thẻ "Dựng tay" ở video.js):
//  - "Mẫu video": danh sách cảnh cần quay (nội dung, góc máy, độ dài, hướng dẫn quay, chữ có {ten_sp}, {gia}...)
//    + khung hình, logo, nhạc. Có "Kịch bản quay" để in ra mang theo khi quay.
//    "AI dựng mẫu từ video mẫu": chọn / tải video của đơn vị khác -> máy chủ tìm chỗ chuyển cảnh, lấy ảnh, AI chia cảnh
//    (backend/services/video-analyze.js, chạy nền) -> mẫu mới; mỗi cảnh có ảnh "cảnh mẫu" bấm xem đúng đoạn trong video mẫu.
//  - "Làm theo mẫu": dự án tạo từ mẫu -> đưa clip lên từng cảnh -> máy chủ dựng bản xem trước 480p RIÊNG từng cảnh
//    -> cảnh nào chưa ưng thì sửa riêng cảnh đó (hoàn tác được) -> xem nháp cả video (nối thẳng, vài giây) -> xuất bản cuối.
//    AI làm giúp (backend/services/video-assist.js): "Lấy chữ từ sản phẩm" (tên, giá, bảo hành + thông tin cửa hàng);
//    "AI xếp clip": chọn các clip đã quay -> AI chọn đoạn đẹp xếp vào từng cảnh (chạy nền); "AI chọn lại" ở từng cảnh.
// Dữ liệu lưu trên máy chủ (backend/services/video-template.js): máy nào trong LAN cũng mở tiếp được.
import { escapeHtml as esc } from "./utils/utils.js";
import { showCustomAlert, showConfirm } from "./alert.js";
import { onSocketEvents } from "./api/socket.js";
import { listVideos, uploadVideoFiles, videoUrl, getVideoStatus, cancelVideoJob } from "./api/video.js";
import * as api from "./api/video-auto.js";
import { initVideoReview, refreshVideoReview } from "./video-review.js";
import { initVideoStudio, refreshVideoStudio } from "./video-studio.js";
import { initVideoSubs, refreshVideoSubs, pauseVideoSubs } from "./video-subs.js";

const $ = (id) => document.getElementById(id);
const TAB_KEY = "qv_video_tab";
const ASPECT_RATIO = { "9:16": "9 / 16", "16:9": "16 / 9", "1:1": "1 / 1", "4:5": "4 / 5" };
const ASPECT_HINT = { "9:16": "TikTok / Reels", "16:9": "Facebook / YouTube", "1:1": "vuông", "4:5": "bài Facebook" };
const STATUS = { EMPTY: ["Chưa có clip", "empty"], READY: ["Chờ duyệt", "ready"], OK: ["Đã duyệt", "ok"], REDO: ["Cần sửa", "redo"] };
const POS = [["top", "Trên"], ["center", "Giữa"], ["bottom", "Dưới"]];
const SIZE = [["s", "Nhỏ"], ["m", "Vừa"], ["l", "Lớn"], ["xl", "Rất lớn"]];
const BG = [["brand", "Nền xanh"], ["dark", "Nền tối"], ["light", "Nền trắng"], ["none", "Viền đen"]];
// Hiệu ứng: chữ hiện, chuyển động chậm của cảnh, chuyển cảnh (máy chủ dựng bằng FFmpeg)
const ANIM = [["", "Hiện ngay"], ["fade", "Hiện dần"], ["up", "Trượt lên"]];
const MOTION = [["", "Đứng yên"], ["in", "Zoom vào chậm"], ["out", "Zoom ra chậm"], ["left", "Lia sang trái"], ["right", "Lia sang phải"]];
const TRANS = [["none", "Cắt thẳng"], ["fade", "Mờ chồng"], ["black", "Qua đen"], ["white", "Chớp trắng"], ["slide", "Lướt ngang"], ["up", "Lướt lên"], ["zoom", "Phóng to"], ["mix", "Nhiều kiểu"]];
const TRANS_DUR = [["0.25", "Nhanh"], ["0.4", "Vừa"], ["0.7", "Chậm"]];
const COLORS = ["#ffffff", "#ffd400", "#111827", "#ef4444", "#22c55e", "#38bdf8"];
const CORNERS = { tr: "phải trên", tl: "trái trên", br: "phải dưới", bl: "trái dưới" };
const MAX_SLOTS = 60;
const MAX_TEXTS = 6;
const VAR_RE = /\{([a-z0-9_]{1,30})\}/gi;
const VAR_LABELS = {
  ten_sp: "Tên sản phẩm",
  gia: "Giá",
  gia_cu: "Giá cũ",
  khuyen_mai: "Khuyến mãi",
  bao_hanh: "Bảo hành",
  cau_hinh: "Cấu hình",
  sdt: "Số điện thoại",
  dia_chi: "Địa chỉ",
  ten_shop: "Tên cửa hàng",
};
const DEFAULT_SETTINGS = {
  aspect: "9:16",
  fit: "blur",
  logo: { on: true, corner: "tr", size: 12 },
  audio: { keep: true, orig_vol: 100, music: "", music_vol: 35 },
  fade: true,
  quality: 1080,
  trans: { type: "none", dur: 0.4 },
  more_aspects: [],
};
const VIDEO_EXT = /\.(mp4|mov|m4v|mkv|webm|avi|3gp|mts|m2ts|ts|wmv|flv)$/i;

let ready = false;
let tab = "tay";
let lib = { goc: [], nhac: [], xuat: [] };
// Mẫu
let templates = [];
let tpl = null; // mẫu đang sửa { id | null, name, note, spec }
let tplDirty = false;
// Dự án
let projects = [];
let proj = null; // dự án đang mở (bản máy chủ trả về)
let pollTimer = null;
let wantDraft = false; // bấm "Xem nháp" -> làm xong thì tự mở
let watchJob = false; // đang xuất bản cuối của dự án này
let varsTimer = null;
let uploadFor = null; // tải clip cho: { sid } (thẻ cảnh) | { editor: true }
const uploading = new Map(); // sid -> % đang tải clip lên thẻ cảnh đó (thẻ vẽ lại giữa chừng vẫn hiện %)
const cardSig = new Map(); // sid -> chữ ký nội dung thẻ: chỉ vẽ lại thẻ thay đổi (video đang xem ở thẻ khác không bị tắt)
const listSum = new Map(); // pid -> tóm tắt (tên, số cảnh có clip / đã duyệt, ảnh bìa, đã xuất): đổi thì nạp lại danh sách bên trái
let listTimer = null;
// Hộp thoại
let modalClose = null;
let ed = null; // cảnh đang sửa trong hộp thoại
// AI phân tích video mẫu (chạy nền trên máy chủ, 1 việc 1 lúc)
const ana = { job: null, ai: null, max: 600, mine: false, timer: null, pick: "", uploading: null };
const ANA_STEPS = [
  ["canh", "Tìm chỗ chuyển cảnh"],
  ["anh", "Lấy ảnh từng cảnh"],
  ["ai", "AI xem ảnh, chia cảnh, đọc chữ"],
  ["luu", "Lưu thành mẫu"],
];
const PROVIDER_NAMES = { claude: "Claude", openai: "OpenAI", gemini: "Gemini" };
// AI xếp clip vào cảnh của dự án (chạy nền, 1 việc 1 lúc)
const asst = { job: null, ai: null, max: 30, mine: false, timer: null, sel: new Set(), uploading: false };
const ASST_STEPS = [
  ["canh", "Tìm chỗ chuyển cảnh trong từng clip"],
  ["anh", "Lấy ảnh từng đoạn"],
  ["ai", "AI xem ảnh, chọn đoạn đẹp cho từng cảnh"],
  ["luu", "Gắn clip vào cảnh, dựng xem trước"],
];
const vnd = (n) => `${Math.round(Number(n) || 0).toLocaleString("vi-VN")}đ`;

// ---------------- tiện ích ----------------
const num = (v) => {
  const n = Number(String(v ?? "").trim().replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};
const r1 = (v) => Math.round(Number(v || 0) * 10) / 10;
const fmtS = (s) => `${r1(s).toLocaleString("vi-VN")} giây`;
function fmtT(t) {
  t = Math.max(0, Number(t) || 0);
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, "0")}`;
}
/** "1:23.5" | "83.5" | "83,5" -> giây */
function parseTime(v) {
  const s = String(v || "").trim().replace(",", ".");
  if (!s) return NaN;
  const parts = s.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return NaN;
  return parts.reduce((t, n) => t * 60 + n, 0);
}
const pretty = (name) => String(name || "").replace(/^\d{8}-\d{6}_/, "").replace(/\.[^.]+$/, "");
const clone = (o) => JSON.parse(JSON.stringify(o));
const opts = (list, cur) => list.map(([v, t]) => `<option value="${v}"${v === cur ? " selected" : ""}>${t}</option>`).join("");
const toast = (msg, type = "warning") => showCustomAlert(msg, type, type === "error" ? "Lỗi" : type === "success" ? "Xong" : "Thông báo");
async function run(fn, okMsg) {
  try {
    const r = await fn();
    if (okMsg) toast(okMsg, "success");
    return r;
  } catch (e) {
    toast(e.message, "error");
    return null;
  }
}
const pageActive = () => $("page-video")?.classList.contains("active");
function varsOf(slots) {
  const keys = [];
  for (const s of slots || []) for (const t of s.texts || []) for (const m of String(t.text || "").matchAll(VAR_RE)) {
    const k = m[1].toLowerCase();
    if (!keys.includes(k)) keys.push(k);
  }
  return keys.map((key) => ({ key, label: VAR_LABELS[key] || key }));
}
/** Chọn giá trị cho <select>; giá trị không có trong danh sách (vd nhạc đã xóa) thì thêm 1 dòng */
function setSelect(sel, value) {
  const v = String(value ?? "");
  if (v && ![...sel.options].some((o) => o.value === v)) sel.insertAdjacentHTML("beforeend", `<option value="${esc(v)}">${esc(pretty(v))} (không còn trong thư viện)</option>`);
  sel.value = v;
}
const segSet = (id, v) => $(id).querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.v === v));
const newText = () => ({ text: "", pos: "bottom", size: "m", color: "#ffffff", bg: "dark", from: 0, to: 0 });

// ---------------- hộp thoại ----------------
function openModal({ title, html, foot = "", tools = "", wide = false, onClose = null }) {
  $("vda-modal-title").textContent = title;
  $("vda-modal-body").innerHTML = html;
  $("vda-modal-body").onclick = null;
  $("vda-modal-foot").innerHTML = foot;
  $("vda-modal-foot").hidden = !foot;
  $("vda-modal-tools").innerHTML = tools;
  $("vda-modal-box").classList.toggle("wide", wide);
  modalClose = onClose;
  $("vda-modal").classList.add("show");
  $("vda-modal").setAttribute("aria-hidden", "false");
}
function closeModal() {
  const m = $("vda-modal");
  if (!m.classList.contains("show")) return;
  m.querySelectorAll("video").forEach((v) => {
    v.pause();
    v.removeAttribute("src");
    v.load();
  });
  m.classList.remove("show");
  m.setAttribute("aria-hidden", "true");
  $("vda-modal-body").innerHTML = "";
  const f = modalClose;
  modalClose = null;
  ed = null;
  f?.();
}
const modalOpen = () => $("vda-modal").classList.contains("show");

// ---------------- chữ trên cảnh (dùng chung cho mẫu + sửa cảnh) ----------------
function textRows(texts) {
  if (!texts.length) return `<div class="vda-text-empty">Chưa có chữ trên cảnh này.</div>`;
  return texts
    .map(
      (t, j) => `
    <div class="vda-text" data-j="${j}">
      <input type="text" data-t="text" maxlength="300" value="${esc(t.text)}" placeholder="Chữ, vd: {ten_sp} – giá chỉ {gia}" />
      <div class="vda-text-row">
        <select data-t="pos" title="Vị trí">${opts(POS, t.pos)}</select>
        <select data-t="size" title="Cỡ chữ">${opts(SIZE, t.size)}</select>
        <select data-t="bg" title="Nền chữ">${opts(BG, t.bg)}</select>
        <select data-t="anim" title="Hiệu ứng khi chữ hiện">${opts(ANIM, t.anim || "")}</select>
        <span class="vd-colors">${COLORS.map((c) => `<button type="button" data-color="${c}" class="${t.color === c ? "on" : ""}" style="background:${c}" title="Màu chữ"></button>`).join("")}</span>
        <label class="vd-time-f" title="Hiện từ giây thứ … của cảnh">từ <input type="text" inputmode="decimal" data-t="from" value="${t.from || 0}" /></label>
        <label class="vd-time-f" title="Đến giây thứ … của cảnh (để trống = đến hết cảnh)">đến <input type="text" inputmode="decimal" data-t="to" value="${t.to || ""}" placeholder="hết" /></label>
        <button type="button" class="vd-ib danger" data-act="del-text" title="Xóa chữ"><i class="fa-solid fa-xmark"></i></button>
      </div>
    </div>`,
    )
    .join("");
}
/** Ghi giá trị ô vừa sửa vào đối tượng chữ */
function setTextField(t, el) {
  const k = el.dataset.t;
  if (k === "from" || k === "to") t[k] = Math.max(0, num(el.value) || 0);
  else if (k === "anim" && !el.value) delete t.anim; // "Hiện ngay": không ghi (giống chữ cũ)
  else t[k] = el.value;
}

/** Chuyển cảnh + xuất thêm khung (dùng chung cho mẫu + dự án): điền ô chọn theo cài đặt s */
function renderFxSettings(prefix, s) {
  const tr = s.trans || DEFAULT_SETTINGS.trans;
  const sel = $(`${prefix}-trans`);
  if (!sel.options.length) sel.innerHTML = opts(TRANS, "");
  sel.value = tr.type;
  const dur = $(`${prefix}-trans-dur`);
  if (!dur.options.length) dur.innerHTML = opts(TRANS_DUR, "");
  // Tốc độ lưu dạng số: chọn mức gần nhất
  dur.value = TRANS_DUR.reduce((a, [v]) => (Math.abs(Number(v) - tr.dur) < Math.abs(Number(a) - tr.dur) ? v : a), "0.4");
  dur.disabled = tr.type === "none";
  const more = s.more_aspects || [];
  $(`${prefix}-more`).innerHTML = Object.keys(ASPECT_RATIO)
    .filter((a) => a !== s.aspect)
    .map((a) => `<label class="vd-check" title="${ASPECT_HINT[a] || ""}"><input type="checkbox" data-more="${a}" ${more.includes(a) ? "checked" : ""} /> ${a}</label>`)
    .join("");
}
/** Đọc lại ô chọn chuyển cảnh / xuất thêm khung -> phần cài đặt cần lưu */
function readFxSettings(prefix) {
  return {
    trans: { type: $(`${prefix}-trans`).value, dur: Number($(`${prefix}-trans-dur`).value) },
    more_aspects: [...$(`${prefix}-more`).querySelectorAll("input[data-more]:checked")].map((i) => i.dataset.more),
  };
}

// ================================================================
//                            THẺ (TAB)
// ================================================================
function setTab(t) {
  tab = ["tay", "mau", "ai", "phude", "duan"].includes(t) ? t : "tay";
  document.querySelectorAll("#vd-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll("#page-video [data-pane]").forEach((p) => (p.hidden = p.dataset.pane !== tab));
  try {
    sessionStorage.setItem(TAB_KEY, tab);
  } catch {}
  if (tab !== "tay") $("vd-player")?.pause();
  if (tab === "ai") {
    refreshVideoReview();
    refreshVideoStudio();
  }
  if (tab !== "duan") {
    document.querySelectorAll("#vp-slots video").forEach((v) => v.pause());
    stopPoll();
  }
  if (tab !== "phude") pauseVideoSubs();
  if (tab === "phude") refreshVideoSubs();
  if (tab === "mau") refreshTemplates();
  if (tab === "duan") refreshProjects();
}

async function loadLib() {
  try {
    lib = await listVideos();
  } catch {}
  for (const id of ["vt-music", "vp-music"]) {
    const sel = $(id);
    const cur = sel.value;
    sel.innerHTML =
      `<option value="">— Không —</option>` +
      (lib.nhac || []).filter((x) => !x.error).map((x) => `<option value="${esc(x.name)}">${esc(pretty(x.name))}</option>`).join("");
    if (cur) setSelect(sel, cur);
  }
  if (tpl) setSelect($("vt-music"), tpl.spec.settings.audio.music);
  if (proj) setSelect($("vp-music"), proj.settings.audio.music);
}

// ================================================================
//                            MẪU VIDEO
// ================================================================
const STARTER = () => [
  { title: "Mở đầu: cận sản phẩm", shot: "Cận", dur: 3, guide: "Quay dọc, sản phẩm giữa khung, xoay chậm.", texts: [{ ...newText(), text: "{ten_sp}", pos: "top", size: "l", bg: "brand" }] },
  { title: "Chi tiết nổi bật", shot: "Cận tay cầm", dur: 4, guide: "", texts: [] },
  { title: "Kết: giá + liên hệ", shot: "Toàn", dur: 3, guide: "", texts: [{ ...newText(), text: "Giá chỉ {gia}", pos: "bottom", size: "l", bg: "brand" }] },
];

async function refreshTemplates() {
  checkAnalyze(); // thanh "AI đang dựng mẫu" (kể cả việc do máy khác bấm)
  try {
    templates = (await api.listTemplates()).templates;
  } catch (e) {
    toast(e.message, "error");
  }
  renderTplList();
  showTplPane();
}

function renderTplList() {
  $("vt-items").innerHTML = templates.length
    ? templates
        .map(
          (t) => `
    <button type="button" class="vda-item${tpl?.id === t.id ? " active" : ""}" data-id="${t.id}">
      <span class="vda-ar" style="aspect-ratio:${ASPECT_RATIO[t.aspect] || "9 / 16"}"></span>
      <span class="vda-item-body">
        <b>${t.source === "AI" ? `<span class="vda-ai" title="AI dựng từ video mẫu">AI</span>` : ""}${esc(t.name)}</b>
        <small>${t.slots} cảnh · ${fmtS(t.total)} · ${t.aspect}${t.projects ? ` · ${t.projects} dự án` : ""}</small>
        ${t.note ? `<small class="vda-note">${esc(t.note)}</small>` : ""}
      </span>
    </button>`,
        )
        .join("")
    : `<div class="vd-lib-empty">Chưa có mẫu nào.<br />Bấm <b>Mẫu mới</b> để tạo.</div>`;
}
function showTplPane() {
  $("vt-empty").hidden = !!tpl;
  $("vt-editor").hidden = !tpl;
}
function markDirty(v = true) {
  tplDirty = v;
  $("vt-dirty").hidden = !v;
}
async function confirmLeaveTpl() {
  if (!tpl || !tplDirty) return true;
  return showConfirm({ title: "Mẫu chưa lưu", message: "Bỏ các thay đổi chưa lưu của mẫu này?", confirmText: "Bỏ thay đổi", cancelText: "Ở lại", type: "warning" });
}

async function openTemplate(id) {
  if (tpl?.id === id) return;
  if (!(await confirmLeaveTpl())) return;
  const r = await run(() => api.getTemplate(id));
  if (r) setTpl(r.template);
}
function setTpl(t, dirty = false) {
  tpl = {
    id: t.id ?? null,
    name: t.name || "",
    note: t.note || "",
    spec: clone(t.spec),
    source: t.source || "MANUAL",
    sample_file: t.sample_file || "", // mẫu do AI dựng: video mẫu (mỗi cảnh có ref = đoạn tương ứng)
    sample_missing: !!t.sample_missing,
  };
  renderTpl();
  markDirty(dirty);
  renderTplList();
  showTplPane();
}
async function newTemplate() {
  if (!(await confirmLeaveTpl())) return;
  setTpl({ id: null, name: "", note: "", spec: { settings: clone(DEFAULT_SETTINGS), music_mood: "", slots: STARTER() } }, true);
  $("vt-name").focus();
}

function renderTpl() {
  $("vt-name").value = tpl.name;
  $("vt-note").value = tpl.note;
  const s = tpl.spec.settings;
  segSet("vt-aspect", s.aspect);
  $("vt-fit").value = s.fit;
  $("vt-logo").value = s.logo.on ? s.logo.corner : "";
  setSelect($("vt-music"), s.audio.music);
  $("vt-mood").value = tpl.spec.music_mood || "";
  setSelect($("vt-quality"), String(s.quality));
  $("vt-fade").checked = !!s.fade;
  renderFxSettings("vt", s);
  $("vt-copy").disabled = !tpl.id;
  $("vt-del").disabled = !tpl.id;
  renderTplSample();
  renderTplSlots();
  renderTplMeta();
}

// ---------- Cảnh mẫu (mẫu do AI dựng từ video mẫu) ----------
const sampleOk = (file, missing) => !!file && !missing;
const refMid = (r) => Math.round(((Number(r.start) + Number(r.end)) / 2) * 10) / 10;
const refImg = (file, ref, w = 240) => videoUrl("frame", "goc", file, `t=${refMid(ref)}&w=${w}`);
/** Ảnh đoạn tương ứng trong video mẫu, bấm để xem đoạn đó */
const refThumb = (file, ref) =>
  `<button type="button" class="vt-ref" data-act="ref" title="Cảnh mẫu: đoạn ${fmtT(ref.start)} → ${fmtT(ref.end)} của video mẫu. Bấm để xem.">
    <img src="${refImg(file, ref)}" alt="" loading="lazy" /><span>${fmtT(ref.start)}–${fmtT(ref.end)}</span></button>`;

function renderTplSample() {
  const el = $("vt-sample");
  const f = tpl?.sample_file;
  el.hidden = !f;
  if (!f) return void (el.innerHTML = "");
  el.classList.toggle("missing", tpl.sample_missing);
  el.innerHTML = tpl.sample_missing
    ? `<i class="fa-solid fa-triangle-exclamation"></i><span>AI dựng mẫu này từ video mẫu <b>${esc(pretty(f))}</b>, nhưng video đó không còn trong thư viện nên không xem lại được cảnh mẫu.</span>`
    : `<i class="fa-solid fa-wand-magic-sparkles"></i><span>AI dựng mẫu này từ video mẫu <b>${esc(pretty(f))}</b>. Bấm ảnh ở từng cảnh để xem đoạn tương ứng.</span>
       <button type="button" class="qp-btn qp-btn-sm qp-btn-ghost" data-act="sample"><i class="fa-regular fa-circle-play"></i> Xem video mẫu</button>`;
}

/** Xem video mẫu; có ref thì tua tới đoạn đó và lặp lại */
function playRef(file, ref, title) {
  if (!file) return;
  openModal({
    title,
    html: `<div class="vt-refplay">
        <div class="vt-refplay-v"><video id="vt-ref-player" controls autoplay playsinline></video><div class="vp-wait" id="vt-ref-wait" hidden></div></div>
        <div class="vt-refplay-bar">${
          ref
            ? `<span>Đoạn <b>${fmtT(ref.start)} → ${fmtT(ref.end)}</b> (${fmtS(ref.end - ref.start)}) của video mẫu <b>${esc(pretty(file))}</b></span>
               <label class="vd-check"><input type="checkbox" id="vt-ref-loop" checked /> Lặp lại đoạn này</label>`
            : `<span>Video mẫu <b>${esc(pretty(file))}</b></span>`
        }</div>
      </div>`,
  });
  const v = $("vt-ref-player");
  let tries = 0;
  v.onloadedmetadata = () => {
    $("vt-ref-wait").hidden = true;
    if (ref) v.currentTime = ref.start;
  };
  v.ontimeupdate = () => {
    if (ref && $("vt-ref-loop")?.checked && (v.currentTime >= ref.end || v.currentTime < ref.start - 0.5)) v.currentTime = ref.start;
  };
  v.onerror = () => {
    if (!v.isConnected) return;
    const w = $("vt-ref-wait");
    w.hidden = false;
    if (tries++ < 40) {
      w.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>Đang chuẩn bị bản xem trước…</span>`;
      setTimeout(() => v.isConnected && (v.src = videoUrl("preview", "goc", file, `t=${Date.now()}`)), 2500);
    } else w.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i><span>Không phát được video mẫu.</span>`;
  };
  v.src = videoUrl("preview", "goc", file, `t=${Date.now()}`);
}

function renderTplMeta() {
  const vars = varsOf(tpl.spec.slots);
  $("vt-vars").innerHTML =
    `<i class="fa-solid fa-circle-info"></i> <span>Gõ <code>{ten_sp}</code>, <code>{gia}</code>, <code>{khuyen_mai}</code>… vào chữ để mỗi video điền nội dung riêng.` +
    (vars.length ? ` Mẫu này cần điền: ${vars.map((v) => `<span class="vda-chip">${esc(v.label)}</span>`).join(" ")}` : "") +
    `</span>`;
  const total = tpl.spec.slots.reduce((t, s) => t + (Number(s.dur) || 0), 0);
  const a = tpl.spec.settings.aspect;
  $("vt-foot").innerHTML = `<b>${tpl.spec.slots.length}</b> cảnh · tổng <b>${fmtS(total)}</b> · khung ${a} (${ASPECT_HINT[a] || ""})`;
}

function renderTplSlots() {
  const n = tpl.spec.slots.length;
  const withRef = sampleOk(tpl.sample_file, tpl.sample_missing);
  $("vt-slots").innerHTML = tpl.spec.slots
    .map(
      (s, i) => `
    <div class="vt-slot" data-i="${i}">
      <div class="vt-slot-no">${i + 1}</div>
      ${withRef && s.ref ? refThumb(tpl.sample_file, s.ref) : ""}
      <div class="vt-slot-body">
        <div class="vt-slot-row">
          <input type="text" data-f="title" maxlength="255" value="${esc(s.title)}" placeholder="Nội dung cảnh, vd: Mở đầu – cận sản phẩm xoay" />
          <input type="text" data-f="shot" maxlength="50" list="vt-shots" value="${esc(s.shot || "")}" placeholder="Góc máy" class="vt-shot" />
          <label class="vt-dur"><input type="text" inputmode="decimal" data-f="dur" value="${s.dur}" /> giây</label>
          <select data-f="motion" class="vt-motion" title="Chuyển động chậm khi dựng (cảnh tĩnh đỡ đơ)">${opts(MOTION, s.motion || "")}</select>
        </div>
        <textarea data-f="guide" rows="2" maxlength="1000" placeholder="Hướng dẫn quay: quay dọc, sản phẩm giữa khung, xoay chậm 5 giây…">${esc(s.guide || "")}</textarea>
        <div class="vda-texts">${textRows(s.texts)}</div>
        <button type="button" class="vd-link" data-act="add-text"><i class="fa-solid fa-plus"></i> Chữ trên cảnh</button>
      </div>
      <div class="vt-slot-act">
        <button type="button" class="vd-ib" data-act="up" ${i === 0 ? "disabled" : ""} title="Đưa lên"><i class="fa-solid fa-arrow-up"></i></button>
        <button type="button" class="vd-ib" data-act="down" ${i === n - 1 ? "disabled" : ""} title="Đưa xuống"><i class="fa-solid fa-arrow-down"></i></button>
        <button type="button" class="vd-ib" data-act="dup" title="Nhân đôi cảnh"><i class="fa-regular fa-copy"></i></button>
        <button type="button" class="vd-ib danger" data-act="del" ${n <= 1 ? "disabled" : ""} title="Xóa cảnh"><i class="fa-regular fa-trash-can"></i></button>
      </div>
    </div>`,
    )
    .join("");
}

function onTplSlotsInput(e) {
  const el = e.target;
  const card = el.closest(".vt-slot");
  if (!card || !tpl) return;
  const s = tpl.spec.slots[Number(card.dataset.i)];
  if (el.dataset.f) s[el.dataset.f] = el.dataset.f === "dur" ? num(el.value) || 0 : el.value;
  else if (el.dataset.t) setTextField(s.texts[Number(el.closest(".vda-text").dataset.j)], el);
  else return;
  markDirty();
  renderTplMeta();
}

function onTplSlotsClick(e) {
  const card = e.target.closest(".vt-slot");
  if (!card || !tpl) return;
  const i = Number(card.dataset.i);
  const slots = tpl.spec.slots;
  const c = e.target.closest("[data-color]");
  if (c) {
    const row = c.closest(".vda-text");
    slots[i].texts[Number(row.dataset.j)].color = c.dataset.color;
    row.querySelectorAll("[data-color]").forEach((b) => b.classList.toggle("on", b === c));
    return markDirty();
  }
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (!act) return;
  if (act === "ref") return playRef(tpl.sample_file, slots[i].ref, `Cảnh mẫu ${i + 1}: ${slots[i].title}`);
  if (act === "up" && i > 0) [slots[i - 1], slots[i]] = [slots[i], slots[i - 1]];
  else if (act === "down" && i < slots.length - 1) [slots[i + 1], slots[i]] = [slots[i], slots[i + 1]];
  else if (act === "dup") {
    if (slots.length >= MAX_SLOTS) return toast(`Mẫu tối đa ${MAX_SLOTS} cảnh.`);
    slots.splice(i + 1, 0, clone(slots[i]));
  } else if (act === "del") {
    if (slots.length <= 1) return;
    slots.splice(i, 1);
  } else if (act === "add-text") {
    if (slots[i].texts.length >= MAX_TEXTS) return toast(`Mỗi cảnh tối đa ${MAX_TEXTS} dòng chữ.`);
    slots[i].texts.push(newText());
  } else if (act === "del-text") slots[i].texts.splice(Number(e.target.closest(".vda-text").dataset.j), 1);
  else return;
  markDirty();
  renderTplSlots();
  renderTplMeta();
  if (act === "add-text") [...$("vt-slots").querySelectorAll(`.vt-slot[data-i="${i}"] [data-t="text"]`)].pop()?.focus();
}

function tplSetting(fn) {
  if (!tpl) return;
  fn(tpl.spec.settings);
  markDirty();
  renderTplMeta();
}

async function saveTpl() {
  if (!tpl) return false;
  tpl.name = $("vt-name").value.trim();
  tpl.note = $("vt-note").value.trim();
  if (!tpl.name) {
    toast("Nhập tên mẫu.");
    $("vt-name").focus();
    return false;
  }
  const body = { name: tpl.name, note: tpl.note, spec: tpl.spec };
  const btn = $("vt-save");
  btn.disabled = true;
  const r = await run(() => (tpl.id ? api.updateTemplate(tpl.id, body) : api.createTemplate(body)), "Đã lưu mẫu.");
  btn.disabled = false;
  if (!r) return false;
  setTpl(r.template);
  await refreshTemplates();
  return true;
}

async function copyTpl() {
  if (!tpl?.id || !(await confirmLeaveTpl())) return;
  const r = await run(() => api.copyTemplate(tpl.id), "Đã nhân bản mẫu.");
  if (!r) return;
  setTpl(r.template);
  refreshTemplates();
}

async function deleteTpl() {
  if (!tpl?.id) return;
  const t = templates.find((x) => x.id === tpl.id);
  const ok = await showConfirm({
    title: "Xóa mẫu?",
    message: `Xóa mẫu "${tpl.name}".${t?.projects ? ` ${t.projects} dự án đã làm theo mẫu này vẫn giữ nguyên.` : ""}`,
    confirmText: "Xóa",
    type: "danger",
  });
  if (!ok) return;
  if (!(await run(() => api.deleteTemplate(tpl.id), "Đã xóa mẫu."))) return;
  tpl = null;
  markDirty(false);
  refreshTemplates();
}

async function useTpl() {
  if (!tpl) return;
  if ((tplDirty || !tpl.id) && !(await saveTpl())) return;
  openNewProject(tpl.id);
}

/** Kịch bản quay: danh sách cảnh để in / mang theo khi quay */
function showScript() {
  if (!tpl) return;
  const t = tpl;
  const total = t.spec.slots.reduce((s, x) => s + (Number(x.dur) || 0), 0);
  const a = t.spec.settings.aspect;
  const withRef = sampleOk(t.sample_file, t.sample_missing);
  const html = `
    <div class="vt-script" id="vt-script-doc">
      <h2>${esc(t.name || "Mẫu chưa đặt tên")}</h2>
      <p class="vt-script-sub">${t.spec.slots.length} cảnh · tổng ${fmtS(total)} · quay khung ${a} (${ASPECT_HINT[a] || ""})${t.spec.music_mood ? ` · nhạc: ${esc(t.spec.music_mood)}` : ""}</p>
      ${t.note ? `<p class="vt-script-sub">${esc(t.note)}</p>` : ""}
      ${withRef ? `<p class="vt-script-sub">Ảnh bên trái: cảnh tương ứng trong video mẫu ${esc(pretty(t.sample_file))}.</p>` : ""}
      <ol>${t.spec.slots
        .map(
          (s) => `
        <li><div class="vt-script-row">
          ${withRef && s.ref ? `<img class="vt-script-img" src="${refImg(t.sample_file, s.ref, 320)}" alt="" />` : ""}
          <div class="vt-script-c">
          <div class="vt-script-h"><b>${esc(s.title)}</b>${s.shot ? `<span>${esc(s.shot)}</span>` : ""}<span>${fmtS(s.dur)}</span></div>
          ${s.guide ? `<p>${esc(s.guide)}</p>` : ""}
          ${s.texts.length ? `<p class="vt-script-t">Chữ: ${s.texts.map((x) => `“${esc(x.text)}”`).join(", ")}</p>` : ""}
          ${s.motion ? `<p class="vt-script-t">Giữ máy đứng yên: khi dựng sẽ tự ${esc((MOTION.find(([v]) => v === s.motion)?.[1] || "").toLowerCase())}.</p>` : ""}
          <p class="vt-script-check">☐ Đã quay</p>
        </div></div></li>`,
        )
        .join("")}</ol>
    </div>`;
  openModal({ title: "Kịch bản quay", html, tools: `<button type="button" class="qp-btn qp-btn-sm qp-btn-primary" id="vt-print"><i class="fa-solid fa-print"></i> In</button>` });
  $("vt-print").onclick = () => printHtml($("vt-script-doc").outerHTML, t.name || "Kich ban quay");
}

function printHtml(html, title) {
  const f = document.createElement("iframe");
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(f);
  const d = f.contentDocument;
  d.open();
  d.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>` +
      "body{font:14px/1.5 Arial,sans-serif;margin:24px;color:#111}h2{margin:0 0 4px}ol{padding-left:22px}" +
      "li{margin:0 0 14px;page-break-inside:avoid}.vt-script-h{display:flex;gap:14px;align-items:baseline}.vt-script-h span{color:#555}" +
      "p{margin:3px 0}.vt-script-sub{color:#444}.vt-script-check{color:#555}" +
      ".vt-script-row{display:flex;gap:12px;align-items:flex-start}.vt-script-img{width:90px;flex:none;border-radius:6px;border:1px solid #ccc}" +
      ".vt-script-c{flex:1;min-width:0}</style></head><body>" +
      html +
      "</body></html>",
  );
  d.close();
  const done = () => f.remove();
  f.contentWindow.onafterprint = done;
  setTimeout(done, 60000);
  // Ảnh cảnh mẫu: chờ tải xong (tối đa 8 giây) rồi mới in, không thì bản in bị trống ảnh
  const imgs = [...d.images].filter((i) => !i.complete);
  const loaded = Promise.all(
    imgs.map(
      (i) =>
        new Promise((r) => {
          i.addEventListener("load", r, { once: true });
          i.addEventListener("error", r, { once: true });
        }),
    ),
  );
  Promise.race([loaded, new Promise((r) => setTimeout(r, 8000))]).then(() => {
    if (!f.isConnected) return;
    f.contentWindow.focus();
    f.contentWindow.print();
  });
}

// ================================================================
//               AI DỰNG MẪU TỪ VIDEO MẪU (chạy nền)
// ================================================================
const anaRunning = () => ana.job?.state === "running";
const fmtCost = (c) => (c > 0 ? `${c < 0.01 ? "<0,01" : c.toLocaleString("vi-VN", { maximumFractionDigits: 3 })} USD` : "");
const fmtElapsed = (s) => (s >= 60 ? `${Math.floor(s / 60)} phút ${s % 60} giây` : `${s || 0} giây`);
const anaProgOpen = () => !!$("vt-ana-prog");

/** Hỏi máy chủ trạng thái việc phân tích (để hiện thanh tiến độ, kể cả việc do máy khác bấm) */
async function checkAnalyze() {
  let r;
  try {
    r = await api.getAnalyze();
  } catch {
    return;
  }
  onAnaStatus(r);
}

function onAnaStatus(r) {
  const prev = ana.job;
  ana.job = r.job;
  if (r.ai) ana.ai = r.ai;
  if (r.max_dur) ana.max = r.max_dur;
  renderAnaBanner();
  if (anaProgOpen()) renderAnaProgress();
  const j = ana.job;
  if (j && prev?.id === j.id && prev.state === "running" && j.state !== "running") anaFinished(j);
  clearTimeout(ana.timer);
  ana.timer = null;
  if (anaRunning() && pageActive()) ana.timer = setTimeout(checkAnalyze, 1500);
}

/** Phân tích vừa xong / lỗi / hủy */
async function anaFinished(j) {
  const mine = ana.mine || anaProgOpen();
  ana.mine = false;
  if (j.state === "done") {
    if (tab === "mau") await refreshTemplates();
    if (!mine) return;
    if (anaProgOpen()) closeModal();
    const cost = fmtCost(j.cost);
    toast(`AI đã dựng mẫu "${j.template_name}" (${j.slots} cảnh)${cost ? ` · chi phí khoảng ${cost}` : ""}. Xem lại từng cảnh rồi bấm Lưu nếu có sửa.`, "success");
    if (tab !== "mau") setTab("mau");
    if (!tplDirty) {
      tpl = null;
      await openTemplate(j.template_id);
    }
  } else if (j.state === "error" && mine && !anaProgOpen()) toast(`AI phân tích video mẫu lỗi: ${j.error}`, "error");
}

function renderAnaBanner() {
  const b = $("vt-ai-job");
  const j = ana.job;
  b.hidden = !anaRunning();
  if (b.hidden) return;
  b.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles fa-beat-fade"></i>
    <span class="vt-ai-job-t"><b>AI đang dựng mẫu… ${j.percent}%</b><small>${esc(j.text)}</small></span>
    <span class="vt-ai-bar"><i style="width:${j.percent}%"></i></span>`;
}

/** Bấm "AI dựng mẫu từ video mẫu" */
async function openAnalyze() {
  try {
    onAnaStatus(await api.getAnalyze());
  } catch (e) {
    return toast(e.message, "error");
  }
  if (anaRunning()) return openAnaProgress();
  await loadLib();
  const items = (lib.goc || []).filter((x) => !x.error && x.width);
  if (ana.pick && !items.some((x) => x.name === ana.pick)) ana.pick = "";
  const ai = ana.ai || {};
  openModal({
    title: "AI dựng mẫu từ video mẫu",
    wide: true,
    html: `
      <div class="vt-ana">
        <p class="vt-ana-intro">Chọn 1 video quảng cáo / review (của đơn vị khác cũng được). AI sẽ xem video, chia thành các <b>cảnh cần quay</b>
          (nội dung, góc máy, độ dài, hướng dẫn quay), đọc <b>chữ trên hình</b> rồi đổi tên sản phẩm, giá, SĐT… thành ô điền riêng như <code>{ten_sp}</code>, <code>{gia}</code>.
          Video mới của bạn chỉ lấy <b>cách quay + bố cục</b>, không dùng hình / tiếng của video mẫu.</p>
        <div class="vt-ana-h"><b>1. Video mẫu</b><span class="vd-spacer"></span>
          <button type="button" class="qp-btn qp-btn-sm qp-btn-soft" id="vt-ana-upload"><i class="fa-solid fa-cloud-arrow-up"></i> Tải video mẫu lên</button></div>
        <div class="vt-ana-drop" id="vt-ana-drop">
          ${
            items.length
              ? `<div class="vp-pick">${items
                  .map((x) => {
                    const long = x.duration > ana.max;
                    return `<button type="button" class="vp-pick-item${x.name === ana.pick ? " on" : ""}" data-name="${esc(x.name)}" ${long ? `disabled title="Dài quá ${ana.max / 60} phút"` : ""}>
                      <span class="vd-thumb">${x.thumb ? `<img src="${videoUrl("thumb", "goc", x.name)}" alt="" loading="lazy" />` : `<i class="fa-solid fa-film"></i>`}<span>${fmtT(x.duration)}</span></span>
                      <span class="vp-pick-name">${esc(pretty(x.name))}</span></button>`;
                  })
                  .join("")}</div>`
              : `<div class="vd-lib-empty">Chưa có video nào. Bấm <b>Tải video mẫu lên</b> hoặc kéo thả file video vào đây.</div>`
          }
          <div class="vt-ana-up" id="vt-ana-up" hidden></div>
        </div>
        <div class="vt-ana-grid">
          <label class="vd-field">2. Dặn thêm AI (không bắt buộc)
            <textarea id="vt-ana-hint" rows="3" maxlength="1000" placeholder="vd: video review chuột gaming; bỏ đoạn giới thiệu kênh ở đầu; giữ nhịp cắt nhanh"></textarea></label>
          <label class="vd-field">Tên mẫu (để trống: AI tự đặt)
            <input type="text" id="vt-ana-name" maxlength="150" placeholder="vd: Review chuột nhịp nhanh" /></label>
        </div>
        <div class="vt-ana-grid">
          <label class="vd-field">3. Cách chia cảnh
            <select id="vt-ana-split">
              <option value="auto">Tự động (máy tìm chỗ cắt)</option>
              <option value="marks">Tự ghi mốc cắt (giây)</option>
              <option value="even">Chia đều mỗi N giây</option>
            </select></label>
          <label class="vd-field" id="vt-ana-marks-f" hidden>Mốc cắt (giây, cách nhau dấu phẩy)
            <input type="text" id="vt-ana-marks" maxlength="500" placeholder="vd: 5, 12.5, 1:05" /></label>
          <label class="vd-field" id="vt-ana-every-f" hidden>Mỗi bao nhiêu giây
            <input type="number" id="vt-ana-every" min="2" max="60" step="0.5" value="5" /></label>
        </div>
        <div class="vd-hint">Video chuyển cảnh mượt hoặc quay liền 1 mạch thì máy không thấy chỗ cắt: máy chia nhỏ để lấy ảnh dày và nhờ AI tự xác định cảnh theo hành động. Muốn chuẩn hơn nữa, xem video rồi ghi mốc cắt tay.</div>
        <div class="vt-ana-note">
          <i class="fa-solid fa-circle-info"></i>
          <span>AI chỉ <b>xem hình</b> (cả chữ trên hình), chưa nghe được lời nói / nhạc. Video tối đa ${ana.max / 60} phút; máy chủ lấy khoảng 30 ảnh gửi AI, mất chừng 1 phút.</span>
        </div>
        ${
          ai.ready
            ? `<div class="vt-ana-ai"><i class="fa-solid fa-robot"></i><span>Dùng <b>${esc(PROVIDER_NAMES[ai.provider] || ai.provider)}</b>${ai.model ? ` (${esc(ai.model)})` : ""} theo cài đặt ở Trợ lý AI; chi phí tính như Trợ lý AI, hiện sau khi xong.</span></div>`
            : `<div class="vt-ana-ai warn"><i class="fa-solid fa-triangle-exclamation"></i><span>Chưa có API key AI. Vào <b>Trợ lý AI → API key &amp; cài đặt</b> để nhập key rồi quay lại.</span></div>`
        }
      </div>`,
    foot: `<button type="button" class="qp-btn qp-btn-ghost" id="vt-ana-cancel">Đóng</button>
           <button type="button" class="qp-btn qp-btn-primary" id="vt-ana-start" disabled><i class="fa-solid fa-wand-magic-sparkles"></i> Bắt đầu phân tích</button>`,
  });
  const canStart = () => ($("vt-ana-start").disabled = !ana.pick || !ai.ready || !!ana.uploading);
  canStart();
  $("vda-modal-body").onclick = (e) => {
    const b = e.target.closest(".vp-pick-item");
    if (!b || b.disabled) return;
    ana.pick = b.dataset.name;
    $("vda-modal-body").querySelectorAll(".vp-pick-item").forEach((x) => x.classList.toggle("on", x === b));
    canStart();
  };
  $("vt-ana-upload").onclick = () => {
    uploadFor = { sample: true };
    $("vp-file").value = "";
    $("vp-file").click();
  };
  $("vt-ana-cancel").onclick = closeModal;
  $("vt-ana-start").onclick = startAnalyze;
  $("vt-ana-split").onchange = () => {
    const m = $("vt-ana-split").value;
    $("vt-ana-marks-f").hidden = m !== "marks";
    $("vt-ana-every-f").hidden = m !== "even";
  };
  $("vt-ana-hint").focus();
}

/** Tải video mẫu lên ngay trong hộp thoại (bấm nút / kéo thả) rồi chọn luôn */
async function uploadSample(file) {
  if (!VIDEO_EXT.test(file.name)) return toast("Chỉ nhận file video (MP4, MOV, MKV…).");
  if (ana.uploading) return;
  const up = () => $("vt-ana-up");
  ana.uploading = file.name;
  $("vt-ana-start") && ($("vt-ana-start").disabled = true);
  if (up()) {
    up().hidden = false;
    up().innerHTML = `<i class="fa-solid fa-cloud-arrow-up"></i> Đang tải <b>${esc(file.name)}</b> lên… <b class="vt-ana-pct">0%</b>`;
  }
  try {
    const r = await uploadVideoFiles("goc", [file], (f) => {
      const el = up()?.querySelector(".vt-ana-pct");
      if (el) el.textContent = `${Math.round(f * 100)}%`;
    });
    const f = r.files?.[0];
    if (!f?.ok) throw new Error(f?.error || "Tải lên lỗi");
    ana.pick = f.name;
    ana.uploading = null;
    if (up()) {
      // vẽ lại hộp thoại (giữ lời dặn + tên đã gõ)
      const hint = $("vt-ana-hint").value;
      const name = $("vt-ana-name").value;
      const split = [$("vt-ana-split").value, $("vt-ana-marks").value, $("vt-ana-every").value];
      await openAnalyze();
      if ($("vt-ana-hint")) {
        $("vt-ana-hint").value = hint;
        $("vt-ana-name").value = name;
        [$("vt-ana-split").value, $("vt-ana-marks").value, $("vt-ana-every").value] = split;
        $("vt-ana-split").onchange();
      }
    }
  } catch (e) {
    toast(e.message, "error");
    if (up()) up().hidden = true;
  } finally {
    ana.uploading = null;
    const b = $("vt-ana-start");
    if (b) b.disabled = !ana.pick || !ana.ai?.ready;
  }
}

async function startAnalyze() {
  if (!ana.pick) return toast("Chọn video mẫu.");
  const body = { file: ana.pick, hint: $("vt-ana-hint").value.trim(), name: $("vt-ana-name").value.trim() };
  const mode = $("vt-ana-split").value;
  body.split = { mode, marks: $("vt-ana-marks").value.trim(), every: Number($("vt-ana-every").value) || 5 };
  if (mode === "marks" && !body.split.marks) return toast("Ghi ít nhất 1 mốc cắt (giây), vd: 5, 12.5, 1:05.");
  $("vt-ana-start").disabled = true;
  let r;
  try {
    r = await api.startAnalyze(body);
  } catch (e) {
    $("vt-ana-start").disabled = false;
    if (e.status === 409) {
      await checkAnalyze();
      return openAnaProgress();
    }
    return toast(e.message, "error");
  }
  ana.mine = true;
  ana.job = r.job;
  openAnaProgress();
  onAnaStatus({ job: r.job });
}

/** Hộp thoại tiến độ: đóng lại thì vẫn chạy nền (thanh tiến độ ở danh sách mẫu) */
function openAnaProgress() {
  openModal({
    title: "AI dựng mẫu từ video mẫu",
    html: `<div class="vt-ana-prog" id="vt-ana-prog"></div>`,
    foot: `<button type="button" class="qp-btn qp-btn-ghost" id="vt-ana-bg" title="Đóng hộp thoại, AI vẫn làm tiếp; xong sẽ báo"><i class="fa-regular fa-window-minimize"></i> Chạy nền</button>
           <button type="button" class="qp-btn qp-btn-danger" id="vt-ana-stop"><i class="fa-solid fa-stop"></i> Dừng</button>`,
  });
  $("vt-ana-bg").onclick = () => {
    ana.mine = true; // xong thì vẫn báo + mở mẫu
    closeModal();
  };
  $("vt-ana-stop").onclick = async () => {
    const ok = await showConfirm({ title: "Dừng phân tích?", message: "Dừng lại, không tạo mẫu. Phần AI đã chạy (nếu có) vẫn tính phí.", confirmText: "Dừng", type: "danger" });
    if (!ok) return;
    try {
      onAnaStatus(await api.cancelAnalyze());
    } catch (e) {
      toast(e.message, "error");
    }
  };
  renderAnaProgress();
  if (anaRunning() && !ana.timer) checkAnalyze();
}

/**
 * Nội dung hộp tiến độ của việc AI chạy nền (dùng chung: AI dựng mẫu + AI xếp clip).
 * steps = [[stage, nhãn]], extra(stage) = chữ thêm khi bước đó xong, head = dòng đầu (tên video / dự án)
 */
function jobProgressHtml(j, steps, extra, head) {
  const cur = steps.findIndex(([k]) => k === j.stage);
  const done = j.state === "done";
  const items = steps
    .map(([k, label], i) => {
      const st = done || i < cur ? "ok" : i === cur && j.state === "running" ? "on" : i === cur ? "stop" : "";
      const more = st === "ok" ? extra(k) : "";
      const icon = st === "ok" ? "fa-circle-check" : st === "on" ? "fa-spinner fa-spin" : st === "stop" ? "fa-circle-xmark" : "fa-circle";
      return `<li class="${st}"><i class="fa-solid ${icon}"></i> ${label}${more ? ` — ${more}` : ""}</li>`;
    })
    .join("");
  const err = j.state === "error" || j.state === "cancelled";
  return `
    <div class="vt-ana-file">${head}${j.hint ? `<small>Dặn: ${esc(j.hint)}</small>` : ""}</div>
    <div class="vt-ana-pbar${err ? " err" : ""}"><i style="width:${err ? 100 : j.percent}%"></i></div>
    <div class="vt-ana-ptext">${
      err ? `<b class="vt-ana-err">${j.state === "cancelled" ? "Đã dừng." : esc(j.error)}</b>` : `<b>${j.percent}%</b> · ${esc(j.text)}…`
    } <span class="vd-spacer"></span><small>${fmtElapsed(j.elapsed)}${j.cost ? ` · ${fmtCost(j.cost)}` : ""}</small></div>
    <ol class="vt-ana-steps">${items}</ol>
    ${j.state === "running" && j.stage === "ai" ? `<p class="vt-ana-tip">AI thường cần 20–60 giây để xem hết ảnh. Có thể bấm <b>Chạy nền</b> để làm việc khác, xong sẽ báo.</p>` : ""}`;
}

function renderAnaProgress() {
  const box = $("vt-ana-prog");
  const j = ana.job;
  if (!box || !j) return;
  const err = j.state === "error" || j.state === "cancelled";
  box.innerHTML = jobProgressHtml(
    j,
    ANA_STEPS,
    (k) => (k === "canh" && j.scenes ? `${j.scenes} cảnh` : k === "anh" && j.frames ? `${j.frames} ảnh` : ""),
    `<i class="fa-solid fa-film"></i> <b>${esc(pretty(j.file))}</b>`,
  );
  const running = j.state === "running";
  if ($("vt-ana-stop")) $("vt-ana-stop").hidden = !running;
  if ($("vt-ana-bg")) {
    $("vt-ana-bg").innerHTML = running ? `<i class="fa-regular fa-window-minimize"></i> Chạy nền` : "Đóng";
    if (!running) $("vt-ana-bg").onclick = closeModal;
  }
  if (err && !$("vt-ana-retry") && $("vda-modal-foot")) {
    $("vda-modal-foot").insertAdjacentHTML("beforeend", `<button type="button" class="qp-btn qp-btn-primary" id="vt-ana-retry"><i class="fa-solid fa-rotate-right"></i> Phân tích lại</button>`);
    $("vt-ana-retry").onclick = () => {
      ana.pick = j.file;
      openAnalyze().then(() => $("vt-ana-hint") && ($("vt-ana-hint").value = j.hint || ""));
    };
  }
}

// ================================================================
//                          LÀM THEO MẪU
// ================================================================
async function refreshProjects() {
  checkAssist(); // AI xếp clip đang chạy (kể cả do máy khác bấm)
  await loadProjList();
  if (proj) await loadProj(proj.id, { quiet: true });
  showProjPane();
}
async function loadProjList() {
  try {
    projects = (await api.listProjects()).projects;
  } catch (e) {
    toast(e.message, "error");
  }
  renderProjList();
}
function renderProjList() {
  $("vp-items").innerHTML = projects.length
    ? projects
        .map(
          (p) => `
    <button type="button" class="vda-item${proj?.id === p.id ? " active" : ""}" data-id="${p.id}">
      <span class="vda-cover" style="aspect-ratio:${ASPECT_RATIO[p.aspect] || "9 / 16"}">${p.cover ? `<img src="${videoUrl("thumb", "goc", p.cover)}" alt="" loading="lazy" />` : `<i class="fa-solid fa-film"></i>`}</span>
      <span class="vda-item-body">
        <b>${esc(p.name)}</b>
        <small>${esc(p.template_name || "—")}</small>
        <small>${p.filled}/${p.slots} cảnh có clip · ${p.approved} đã duyệt${p.output_file ? ` · <em class="vda-done">đã xuất</em>` : ""}</small>
      </span>
    </button>`,
        )
        .join("")
    : `<div class="vd-lib-empty">Chưa có dự án nào.</div>`;
}
function showProjPane() {
  $("vp-empty").hidden = !!proj;
  $("vp-view").hidden = !proj;
}

async function loadProj(id, { quiet = false } = {}) {
  try {
    setProj((await api.getProject(id)).project);
  } catch (e) {
    if (e.status === 404) {
      proj = null;
      cardSig.clear();
      $("vp-slots").innerHTML = "";
      stopPoll();
      showProjPane();
      renderProjList();
    }
    if (!quiet) toast(e.message, "error");
  }
}

function setProj(p) {
  if (proj?.id !== p.id) {
    cardSig.clear();
    $("vp-slots").innerHTML = "";
    $("vp-vars").dataset.keys = "";
    $("vp-vars").innerHTML = "";
    wantDraft = false;
    watchJob = false;
  }
  proj = p;
  const sum = [p.name, p.slots.length, p.slots.filter((s) => s.clip_file).length, p.slots.filter((s) => s.status === "OK").length, p.slots.find((s) => s.clip_file)?.clip_file || "", p.output_file, p.settings.aspect].join("|");
  if (listSum.has(p.id) && listSum.get(p.id) !== sum) {
    clearTimeout(listTimer);
    listTimer = setTimeout(loadProjList, 500);
  }
  listSum.set(p.id, sum);
  renderProj();
  document.querySelectorAll("#vp-items .vda-item").forEach((b) => b.classList.toggle("active", Number(b.dataset.id) === p.id));
  showProjPane();
  if (wantDraft && p.draft.state === "ready") {
    wantDraft = false;
    openDraft();
  } else if (wantDraft && ["error", "none", "empty"].includes(p.draft.state)) {
    wantDraft = false;
    if (p.draft.error) toast(`Không làm được bản nháp: ${p.draft.error}`, "error");
  }
  if (watchJob && p.job?.state !== "running") {
    watchJob = false;
    if (p.job?.state === "done") toast(p.job.of > 1 ? `Đã xuất xong ${p.job.of} video (${(p.job.files || []).map((f) => f.aspect).join(", ")}).` : "Đã xuất xong video.", "success");
    else if (p.job?.state === "error") toast(`Xuất lỗi: ${p.job.error}`, "error");
    loadProjList();
    loadLib();
  }
  schedulePoll();
}

const busy = (p) =>
  p.slots.some((s) => ["queued", "running"].includes(s.preview.state)) || ["queued", "running"].includes(p.draft.state) || p.job?.state === "running";
function schedulePoll() {
  clearTimeout(pollTimer);
  pollTimer = null;
  if (!proj || tab !== "duan" || !busy(proj)) return;
  // Rời trang Video thì thôi hỏi; mở lại trang (refreshVideoAuto) sẽ nạp lại và hỏi tiếp nếu còn việc
  pollTimer = setTimeout(() => {
    if (proj && tab === "duan" && pageActive()) loadProj(proj.id, { quiet: true });
    else stopPoll();
  }, 1200);
}
function stopPoll() {
  clearTimeout(pollTimer);
  pollTimer = null;
}

function renderProj() {
  const p = proj;
  if (document.activeElement !== $("vp-name")) $("vp-name").value = p.name;
  const filled = p.slots.filter((s) => s.clip_file).length;
  const ok = p.slots.filter((s) => s.status === "OK").length;
  $("vp-sub").textContent = `${p.template_name ? `Mẫu "${p.template_name}" · ` : ""}${p.settings.aspect} · ${fmtS(p.total)} · ${filled}/${p.slots.length} cảnh có clip · ${ok} đã duyệt`;
  const draftBusy = ["queued", "running"].includes(p.draft.state);
  $("vp-draft").disabled = !filled || draftBusy;
  $("vp-draft").innerHTML = draftBusy ? `<i class="fa-solid fa-spinner fa-spin"></i> Đang làm nháp…` : `<i class="fa-solid fa-play"></i> Xem nháp cả video`;
  $("vp-export").disabled = !filled || p.job?.state === "running";
  $("vp-add-slot").disabled = p.slots.length >= MAX_SLOTS;
  $("vp-slots").style.setProperty("--ar", ASPECT_RATIO[p.settings.aspect] || "9 / 16");
  renderProjVars();
  renderProjSettings();
  renderBar();
  renderAsstBanner();
  renderSlots();
}

function renderProjVars() {
  const box = $("vp-vars");
  const keys = proj.vars.map((v) => v.key).join(",");
  if (box.dataset.keys !== keys || !box.innerHTML) {
    box.dataset.keys = keys;
    box.innerHTML =
      `<div class="vp-prod" id="vp-prod"></div>` +
      (proj.vars.length
      ? `<div class="vp-vars-title"><i class="fa-solid fa-pen-to-square"></i> Chữ riêng của video này</div>
         <div class="vp-vars-grid">${proj.vars
           .map(
             (v) => `<label class="vd-field">${esc(v.label)}
               <input type="text" data-var="${esc(v.key)}" maxlength="200" value="${esc(v.value)}" placeholder="điền vào chỗ {${esc(v.key)}}" /></label>`,
           )
           .join("")}</div>`
      : `<div class="vda-sub">Mẫu này không có chữ cần điền riêng ({ten_sp}, {gia}…).</div>`);
  } else {
    for (const inp of box.querySelectorAll("input[data-var]")) {
      if (inp !== document.activeElement) inp.value = proj.vars.find((v) => v.key === inp.dataset.var)?.value ?? "";
    }
  }
  box.querySelectorAll("input[data-var]").forEach((inp) => inp.classList.toggle("missing", !inp.value.trim()));
  renderProdRow();
}

/** Sản phẩm của video (lấy tên, giá, bảo hành điền vào chữ; AI dùng để chọn cảnh) */
function renderProdRow() {
  const el = $("vp-prod");
  if (!el) return;
  const p = proj.product;
  el.innerHTML = `<i class="fa-solid fa-box"></i>${
    p
      ? `<span class="vp-prod-name" title="Sản phẩm của video"><b>${esc(p.name)}</b>${p.retail_price ? ` · ${vnd(p.retail_price)}` : ""}${p.warranty ? ` · BH ${esc(p.warranty)}` : ""}</span>`
      : `<span class="vp-prod-name vda-sub">Chưa chọn sản phẩm trong kho</span>`
  }<button type="button" class="qp-btn qp-btn-sm qp-btn-soft" data-prod="pick" title="Điền tên, giá, bảo hành từ sản phẩm; tên cửa hàng, SĐT, địa chỉ từ Cài đặt">
    <i class="fa-solid fa-box-open"></i> ${p ? "Đổi sản phẩm" : "Lấy chữ từ sản phẩm"}</button>`;
}

function onVarsInput(e) {
  const inp = e.target.closest("input[data-var]");
  if (!inp || !proj) return;
  inp.classList.toggle("missing", !inp.value.trim());
  clearTimeout(varsTimer);
  const id = proj.id;
  varsTimer = setTimeout(async () => {
    const vars = {};
    $("vp-vars").querySelectorAll("input[data-var]").forEach((x) => (vars[x.dataset.var] = x.value));
    const r = await run(() => api.updateProject(id, { vars }));
    if (r && proj?.id === id) setProj(r.project);
  }, 700);
}

function renderProjSettings() {
  const s = proj.settings;
  segSet("vp-aspect", s.aspect);
  $("vp-fit").value = s.fit;
  $("vp-logo").value = s.logo.on ? s.logo.corner : "";
  setSelect($("vp-music"), s.audio.music);
  $("vp-mvol").value = s.audio.music_vol;
  $("vp-mvol-v").textContent = `${s.audio.music_vol}%`;
  $("vp-mvol").disabled = !s.audio.music;
  setSelect($("vp-quality"), String(s.quality));
  $("vp-keep").checked = s.audio.keep;
  $("vp-fade").checked = s.fade;
  renderFxSettings("vp", s);
  const tr = s.trans?.type && s.trans.type !== "none" ? TRANS.find(([v]) => v === s.trans.type)?.[1] : "";
  const more = s.more_aspects?.length ? ` (+ ${s.more_aspects.join(", ")})` : "";
  $("vp-set-sum").textContent =
    `· ${s.aspect}${more} · ${s.logo.on ? `logo ${CORNERS[s.logo.corner]}` : "không logo"} · ${s.audio.music ? `nhạc: ${pretty(s.audio.music)}` : "không nhạc"}` +
    (tr ? ` · chuyển cảnh: ${tr.toLowerCase()}` : "");
}

async function saveSettings(settings) {
  if (!proj) return;
  const id = proj.id;
  const r = await run(() => api.updateProject(id, { settings }));
  if (r && proj?.id === id) setProj(r.project);
  else if (proj) renderProjSettings();
}

function renderBar() {
  const p = proj;
  const parts = [];
  const j = p.job;
  if (j?.state === "running") {
    // Xuất nhiều khung hình: xuất lần lượt từng file
    const which = j.of > 1 ? ` file ${j.step}/${j.of} (${j.aspect})` : "";
    parts.push(`
      <div class="vp-bar-row"><i class="fa-solid fa-spinner fa-spin"></i> ${j.ahead > 0 ? `Đang chờ tới lượt xuất (còn ${j.ahead} video phía trước)${which}…` : `Đang xuất bản cuối${which}… <b>${Math.floor(j.percent || 0)}%</b>${j.eta ? ` · còn khoảng ${j.eta} giây` : ""}`}
        <span class="vd-spacer"></span><button type="button" class="vd-link danger" data-bar="cancel">Hủy</button></div>
      <div class="vp-progress"><span style="width:${Math.floor(j.percent || 0)}%"></span></div>`);
  } else if (j?.state === "error") {
    parts.push(`<div class="vp-bar-row err"><i class="fa-solid fa-triangle-exclamation"></i> Xuất lỗi: ${esc(j.error || "")}</div>`);
  }
  const outs = p.outputs?.length ? p.outputs : p.output_file ? [{ aspect: p.settings.aspect, file: p.output_file }] : [];
  if (outs.length && j?.state !== "running") {
    for (const o of outs) {
      parts.push(`
      <div class="vp-bar-row ok"><i class="fa-solid fa-circle-check"></i> Đã xuất${outs.length > 1 ? ` ${esc(o.aspect)}` : ""}: <b>${esc(pretty(o.file))}</b>
        <span class="vd-spacer"></span>
        <button type="button" class="vd-link" data-bar="view" data-file="${esc(o.file)}"><i class="fa-solid fa-play"></i> Xem</button>
        <a class="vd-link" href="${videoUrl("file", "xuat", o.file, "download=1")}" download><i class="fa-solid fa-download"></i> Tải về</a></div>`);
    }
  }
  if (p.draft.state === "error") parts.push(`<div class="vp-bar-row err"><i class="fa-solid fa-triangle-exclamation"></i> Bản nháp lỗi: ${esc(p.draft.error || "")}</div>`);
  const pv = p.slots.filter((s) => ["queued", "running"].includes(s.preview.state)).length;
  if (pv) parts.push(`<div class="vp-bar-row"><i class="fa-solid fa-spinner fa-spin"></i> Đang dựng xem trước ${pv} cảnh…</div>`);
  const missing = p.slots.filter((s) => s.clip_missing).length;
  if (missing) parts.push(`<div class="vp-bar-row err"><i class="fa-solid fa-triangle-exclamation"></i> ${missing} cảnh có video gốc đã bị xóa, cần chọn clip khác.</div>`);
  $("vp-bar").innerHTML = parts.join("");
  $("vp-bar").hidden = !parts.length;
}

/** Thay {ten_sp}... bằng chữ đã điền (để thẻ cảnh hiện đúng chữ sẽ ra video) */
const fillVars = (text) => String(text || "").replace(VAR_RE, (m, k) => proj?.settings.vars?.[k.toLowerCase()]?.trim() || m);

function slotMedia(s) {
  const pv = s.preview;
  if (uploading.has(s.id)) {
    return `<div class="vp-wait"><i class="fa-solid fa-cloud-arrow-up"></i><span>Đang tải lên <b class="vp-pct">${uploading.get(s.id)}%</b></span></div>`;
  }
  if (!s.clip_file) {
    // Mẫu do AI dựng: hiện mờ cảnh tương ứng của video mẫu để biết cần quay gì
    const ref = projRef(s);
    return `<div class="vp-drop${ref ? " has-ref" : ""}" data-act="upload">${ref ? `<img class="vp-ref-bg" src="${refImg(proj.sample_file, ref, 360)}" alt="" loading="lazy" />` : ""}
      <i class="fa-solid fa-cloud-arrow-up"></i><span>Kéo thả clip vào đây<br />hoặc bấm để chọn</span>${ref ? `<small class="vp-ref-tag">Cảnh mẫu</small>` : ""}</div>`;
  }
  if (s.clip_missing) return `<div class="vp-wait err"><i class="fa-solid fa-triangle-exclamation"></i><span>Video gốc đã bị xóa, chọn clip khác</span></div>`;
  if (pv.state === "ready") return `<video src="${api.slotPreviewUrl(proj.id, s.id, pv.key)}" controls preload="metadata" playsinline></video>`;
  if (pv.state === "running") return `<div class="vp-wait"><i class="fa-solid fa-spinner fa-spin"></i><span>Đang dựng xem trước…</span></div>`;
  if (pv.state === "queued") return `<div class="vp-wait"><i class="fa-regular fa-clock"></i><span>Chờ dựng…</span></div>`;
  if (pv.state === "error") {
    return `<div class="vp-wait err"><i class="fa-solid fa-triangle-exclamation"></i><span>${esc(pv.error || "Dựng lỗi")}</span><button type="button" class="vd-link" data-act="retry">Thử lại</button></div>`;
  }
  return `<div class="vp-wait"><button type="button" class="vd-link" data-act="retry"><i class="fa-solid fa-play"></i> Dựng xem trước</button></div>`;
}

function slotCard(s) {
  const [stText, stCls] = STATUS[s.status] || STATUS.READY;
  const n = proj.slots.length;
  const diff = s.clip_file ? s.len - s.dur : 0;
  const lenNote = s.clip_file
    ? `${fmtT(s.start)} → ${fmtT(s.end)} · <b>${fmtS(s.len)}</b>${Math.abs(diff) >= 0.3 ? ` <span class="vp-warn" title="Độ dài theo mẫu">(mẫu ${fmtS(s.dur)})</span>` : ""}`
    : `Mẫu: ${fmtS(s.dur)}`;
  return `
    <div class="vp-slot-head">
      <span class="vp-no">${s.idx + 1}</span>
      <b class="vp-slot-title" title="${esc(s.title)}">${esc(s.title)}</b>
      <span class="vp-st ${stCls}">${stText}</span>
    </div>
    <div class="vp-media">${slotMedia(s)}${asstBusySlot(s.id) ? `<div class="vp-ai-busy"><i class="fa-solid fa-wand-magic-sparkles fa-beat-fade"></i> AI đang chọn đoạn…</div>` : ""}</div>
    <div class="vp-slot-info">${s.shot ? `<span class="vda-chip">${esc(s.shot)}</span>` : ""}${
      s.motion ? `<span class="vda-chip vp-fx" title="Chuyển động khi dựng"><i class="fa-solid fa-film"></i> ${esc(MOTION.find(([v]) => v === s.motion)?.[1] || s.motion)}</span>` : ""
    }<span>${lenNote}</span>${
      projRef(s) ? `<button type="button" class="vd-link vp-ref-link" data-act="ref" title="Xem đoạn tương ứng trong video mẫu"><i class="fa-regular fa-circle-play"></i> Cảnh mẫu</button>` : ""
    }</div>
    ${s.guide ? `<div class="vp-guide" title="Hướng dẫn quay"><i class="fa-solid fa-video"></i> ${esc(s.guide)}</div>` : ""}
    ${s.ai_note ? `<div class="vp-ai-note${s.clip_file ? "" : " miss"}" title="Ghi chú của AI xếp clip"><i class="fa-solid fa-wand-magic-sparkles"></i> ${esc(s.ai_note.replace(/^AI:\s*/, ""))}</div>` : ""}
    ${s.texts.length ? `<div class="vp-texts">${s.texts.map((t) => `<span>“${esc(fillVars(t.text))}”</span>`).join("")}</div>` : ""}
    ${s.status === "REDO" && s.note ? `<div class="vp-note"><i class="fa-solid fa-comment-dots"></i> ${esc(s.note)}</div>` : ""}
    <div class="vp-slot-act">
      ${
        s.clip_file
          ? `<button type="button" class="vp-btn ok${s.status === "OK" ? " on" : ""}" data-act="ok" title="Duyệt cảnh này"><i class="fa-solid fa-check"></i> Duyệt</button>
             <button type="button" class="vp-btn redo${s.status === "REDO" ? " on" : ""}" data-act="redo" title="Đánh dấu cần sửa"><i class="fa-solid fa-xmark"></i> Cần sửa</button>
             <button type="button" class="vp-btn" data-act="edit" title="Đổi clip, cắt lại, sửa chữ"><i class="fa-solid fa-pen"></i> Sửa</button>`
          : `<button type="button" class="vp-btn primary" data-act="upload"><i class="fa-solid fa-cloud-arrow-up"></i> Tải clip</button>
             <button type="button" class="vp-btn" data-act="pick" title="Chọn video đã tải lên trước đó"><i class="fa-solid fa-film"></i> Chọn có sẵn</button>`
      }
      <span class="vd-spacer"></span>
      ${
        proj.pool?.length && s.status !== "OK"
          ? `<button type="button" class="vd-ib ai" data-act="ai" ${asstRunning() ? "disabled" : ""} title="${
              s.clip_file ? "AI chọn lại đoạn khác cho cảnh này (theo ghi chú cần sửa nếu có)" : "AI tìm đoạn hợp cho cảnh này trong các clip đã quay"
            }"><i class="fa-solid fa-wand-magic-sparkles"></i></button>`
          : ""
      }
      <button type="button" class="vd-ib" data-act="undo" ${s.can_undo ? "" : "disabled"} title="Hoàn tác: quay lại bản trước của cảnh"><i class="fa-solid fa-rotate-left"></i></button>
      <button type="button" class="vd-ib" data-act="up" ${s.idx === 0 ? "disabled" : ""} title="Đưa lên trước"><i class="fa-solid fa-arrow-left"></i></button>
      <button type="button" class="vd-ib" data-act="down" ${s.idx === n - 1 ? "disabled" : ""} title="Đưa ra sau"><i class="fa-solid fa-arrow-right"></i></button>
      <button type="button" class="vd-ib danger" data-act="del" ${n <= 1 ? "disabled" : ""} title="Xóa cảnh"><i class="fa-regular fa-trash-can"></i></button>
    </div>`;
}

const slotSig = (s) =>
  JSON.stringify([
    s.idx, s.title, s.shot, s.guide, s.dur, s.clip_file, s.clip_missing, s.start, s.end, s.texts, s.motion, s.status, s.note, s.can_undo, s.preview,
    proj.slots.length, proj.settings.vars, uploading.has(s.id), projRef(s), s.ai_note, proj.pool?.length || 0, asstRunning(), asstBusySlot(s.id),
  ]);
/** Đoạn mẫu của cảnh (dự án làm theo mẫu AI, video mẫu còn trong thư viện) */
const projRef = (s) => (proj?.sample_file && s.ref ? s.ref : null);

/** Vẽ các thẻ cảnh: thẻ không đổi thì giữ nguyên (video đang phát không bị tắt) */
function renderSlots() {
  const box = $("vp-slots");
  const ids = proj.slots.map((s) => s.id);
  for (const el of [...box.children]) {
    if (!ids.includes(Number(el.dataset.sid))) {
      cardSig.delete(Number(el.dataset.sid));
      el.remove();
    }
  }
  proj.slots.forEach((s, i) => {
    const sig = slotSig(s);
    let el = box.querySelector(`:scope > [data-sid="${s.id}"]`);
    if (!el || cardSig.get(s.id) !== sig) {
      const nel = document.createElement("div");
      nel.className = `vp-slot st-${(STATUS[s.status] || STATUS.READY)[1]}`;
      nel.dataset.sid = s.id;
      nel.innerHTML = slotCard(s);
      if (el) el.replaceWith(nel);
      else box.appendChild(nel);
      el = nel;
      cardSig.set(s.id, sig);
    }
    if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
  });
}

async function slotAction(sid, act) {
  const s = proj?.slots.find((x) => x.id === sid);
  if (!s) return;
  const pid = proj.id;
  const apply = (r) => r && proj?.id === pid && setProj(r.project);
  if (act === "upload") {
    uploadFor = { sid };
    $("vp-file").value = "";
    $("vp-file").click();
  } else if (act === "pick") pickClip((name) => assignClip(sid, name));
  else if (act === "ok") apply(await run(() => api.updateSlot(pid, sid, { status: s.status === "OK" ? "READY" : "OK" })));
  else if (act === "redo") {
    if (s.status === "REDO") apply(await run(() => api.updateSlot(pid, sid, { status: "READY" })));
    else askRedo(s);
  } else if (act === "edit") openSlotEditor(sid);
  else if (act === "ref") playRef(proj.sample_file, s.ref, `Cảnh mẫu ${s.idx + 1}: ${s.title}`);
  else if (act === "ai") {
    if (!proj.pool?.length) return toast('Chưa có clip nào cho AI chọn. Bấm "AI xếp clip" để đưa các clip đã quay lên.');
    if (asstRunning()) return toast("AI đang làm 1 việc khác, chờ xong đã.");
    runAssist({ slot_ids: [sid] }, false);
  }
  else if (act === "undo") apply(await run(() => api.undoSlot(pid, sid)));
  else if (act === "up" || act === "down") apply(await run(() => api.moveSlot(pid, sid, act === "up" ? -1 : 1)));
  else if (act === "retry") apply(await run(() => api.queuePreviews(pid, [sid])));
  else if (act === "del") {
    const ok = await showConfirm({ title: "Xóa cảnh?", message: `Xóa cảnh ${s.idx + 1} "${s.title}" khỏi dự án này (mẫu không đổi).`, confirmText: "Xóa", type: "danger" });
    if (ok) apply(await run(() => api.deleteSlot(pid, sid)));
  }
}

function askRedo(s) {
  openModal({
    title: `Cảnh ${s.idx + 1} cần sửa gì?`,
    html: `<label class="vd-field">Ghi chú (để nhớ / người khác sửa)
      <textarea id="vp-redo-note" rows="3" maxlength="500" placeholder="vd: quay lại cho sáng hơn, cắt bớt đoạn rung">${esc(s.note || "")}</textarea></label>`,
    foot: `<button type="button" class="qp-btn qp-btn-ghost" id="vp-redo-cancel">Hủy</button>
           <button type="button" class="qp-btn qp-btn-primary" id="vp-redo-ok"><i class="fa-solid fa-xmark"></i> Đánh dấu cần sửa</button>`,
  });
  $("vp-redo-note").focus();
  $("vp-redo-cancel").onclick = closeModal;
  $("vp-redo-ok").onclick = async () => {
    const note = $("vp-redo-note").value;
    const pid = proj.id;
    closeModal();
    const r = await run(() => api.updateSlot(pid, s.id, { status: "REDO", note }));
    if (r && proj?.id === pid) setProj(r.project);
  };
}

async function assignClip(sid, name) {
  const pid = proj.id;
  const r = await run(() => api.updateSlot(pid, sid, { clip_file: name }));
  if (r && proj?.id === pid) setProj(r.project);
}

/** Chọn video đã có trong thư viện */
async function pickClip(onPick) {
  await loadLib();
  const items = (lib.goc || []).filter((x) => !x.error);
  openModal({
    title: "Chọn video đã có",
    html: items.length
      ? `<div class="vp-pick">${items
          .map(
            (x) => `<button type="button" class="vp-pick-item" data-name="${esc(x.name)}">
              <span class="vd-thumb">${x.thumb ? `<img src="${videoUrl("thumb", "goc", x.name)}" alt="" loading="lazy" />` : `<i class="fa-solid fa-film"></i>`}<span>${fmtT(x.duration)}</span></span>
              <span class="vp-pick-name">${esc(pretty(x.name))}</span></button>`,
          )
          .join("")}</div>`
      : `<div class="vd-lib-empty">Chưa có video nào. Bấm "Tải clip" ở cảnh để đưa clip lên.</div>`,
    wide: true,
  });
  $("vda-modal-body").onclick = (e) => {
    const b = e.target.closest(".vp-pick-item");
    if (!b) return;
    const name = b.dataset.name;
    closeModal();
    onPick(name);
  };
}

/** Tải clip lên cho 1 cảnh: hiện % ngay trên thẻ */
async function uploadToSlot(sid, file) {
  if (!VIDEO_EXT.test(file.name)) return toast("Chỉ nhận file video (MP4, MOV, MKV…).");
  if (uploading.has(sid)) return toast("Cảnh này đang tải clip lên, chờ xong đã.");
  const pid = proj.id;
  uploading.set(sid, 0);
  renderSlots();
  try {
    const r = await uploadVideoFiles("goc", [file], (f) => {
      uploading.set(sid, Math.round(f * 100));
      const el = $("vp-slots").querySelector(`:scope > [data-sid="${sid}"] .vp-pct`);
      if (el) el.textContent = `${uploading.get(sid)}%`;
    });
    const f = r.files?.[0];
    if (!f?.ok) throw new Error(f?.error || "Tải lên lỗi");
    uploading.delete(sid);
    if (proj?.id === pid) await assignClip(sid, f.name);
    loadLib();
  } catch (e) {
    toast(e.message, "error");
  } finally {
    uploading.delete(sid);
    if (proj?.id === pid) renderSlots();
  }
}

// ---------- Sửa 1 cảnh: đổi clip, cắt, chữ, ghi chú ----------
function openSlotEditor(sid) {
  const s = proj.slots.find((x) => x.id === sid);
  if (!s) return;
  ed = { sid, pid: proj.id, clip_file: s.clip_file, start: s.start, end: s.end, texts: clone(s.texts), dur: s.dur, duration: s.clip_duration || 0, playTo: null };
  const goc = (lib.goc || []).filter((x) => !x.error);
  openModal({
    title: `Sửa cảnh ${s.idx + 1}: ${s.title}`,
    wide: true,
    html: `
    <div class="vp-ed">
      <div class="vp-ed-left">
        <div class="vp-ed-stage"><video id="vp-ed-player" controls playsinline preload="auto"></video>
          <div class="vp-wait" id="vp-ed-wait" hidden></div></div>
        <div class="vp-ed-clip">
          <label class="vd-field">Clip
            <select id="vp-ed-clip">${goc.map((x) => `<option value="${esc(x.name)}">${esc(pretty(x.name))} (${fmtT(x.duration)})</option>`).join("")}</select>
          </label>
          <button type="button" class="qp-btn qp-btn-sm qp-btn-ghost" id="vp-ed-upload"><i class="fa-solid fa-cloud-arrow-up"></i> Tải clip khác</button>
        </div>
        <div class="vp-ed-trim">
          <div class="vp-ed-pt"><span>Bắt đầu</span><input type="text" id="vp-ed-start" inputmode="decimal" />
            <button type="button" class="qp-btn qp-btn-sm qp-btn-ghost" id="vp-ed-setstart" title="Lấy vị trí đang xem làm điểm bắt đầu"><i class="fa-solid fa-arrow-right-to-bracket"></i> Đầu tại đây</button></div>
          <div class="vp-ed-pt"><span>Kết thúc</span><input type="text" id="vp-ed-end" inputmode="decimal" />
            <button type="button" class="qp-btn qp-btn-sm qp-btn-ghost" id="vp-ed-setend" title="Lấy vị trí đang xem làm điểm kết thúc"><i class="fa-solid fa-arrow-right-from-bracket"></i> Cuối tại đây</button></div>
        </div>
        <div class="vp-ed-len">
          <span id="vp-ed-len"></span>
          <span class="vd-spacer"></span>
          <button type="button" class="vd-link" id="vp-ed-fit">Lấy đúng ${fmtS(s.dur)} từ điểm đầu</button>
          <button type="button" class="vd-link" id="vp-ed-play"><i class="fa-solid fa-play"></i> Xem đoạn đã cắt</button>
        </div>
      </div>
      <div class="vp-ed-right">
        <div class="vp-ed-info"><b>${esc(s.title)}</b>${s.shot ? ` · ${esc(s.shot)}` : ""} · mẫu ${fmtS(s.dur)}${s.guide ? `<p>${esc(s.guide)}</p>` : ""}</div>
        <label class="vd-field vp-ed-motion">Chuyển động khi dựng
          <select id="vp-ed-motion" title="Cảnh quay đứng yên trông như máy đang đẩy vào / lia">${opts(MOTION, s.motion || "")}</select></label>
        <div class="vd-box-title"><i class="fa-solid fa-font"></i> Chữ trên cảnh <span class="vd-spacer"></span>
          <button type="button" class="qp-btn qp-btn-sm qp-btn-soft" id="vp-ed-addtext"><i class="fa-solid fa-plus"></i> Thêm chữ</button></div>
        <div class="vda-texts" id="vp-ed-texts"></div>
        <div class="vda-sub">Thời gian chữ tính từ đầu cảnh. Chữ có {ten_sp}, {gia}… sẽ thay bằng nội dung đã điền ở trên.</div>
        <label class="vd-field">Ghi chú <input type="text" id="vp-ed-note" maxlength="500" value="${esc(s.note || "")}" /></label>
      </div>
    </div>`,
    foot: `<button type="button" class="qp-btn qp-btn-ghost" id="vp-ed-cancel">Hủy</button>
           <button type="button" class="qp-btn qp-btn-primary" id="vp-ed-save"><i class="fa-solid fa-check"></i> Lưu, dựng lại cảnh này</button>`,
  });
  setSelect($("vp-ed-clip"), ed.clip_file);
  renderEdTexts();
  renderEdTrim();
  loadEdPlayer();

  const player = $("vp-ed-player");
  player.addEventListener("timeupdate", () => {
    if (ed && ed.playTo !== null && player.currentTime >= ed.playTo) {
      player.pause();
      ed.playTo = null;
    }
  });
  $("vp-ed-clip").onchange = (e) => edSetClip(e.target.value);
  $("vp-ed-upload").onclick = () => {
    uploadFor = { editor: true };
    $("vp-file").value = "";
    $("vp-file").click();
  };
  const readPt = (which) => {
    const v = parseTime($(`vp-ed-${which}`).value);
    if (Number.isFinite(v)) ed[which] = Math.min(Math.max(0, v), ed.duration || v);
    renderEdTrim();
  };
  $("vp-ed-start").onchange = () => readPt("start");
  $("vp-ed-end").onchange = () => readPt("end");
  $("vp-ed-setstart").onclick = () => {
    ed.start = Math.round(player.currentTime * 100) / 100;
    if (ed.end <= ed.start) ed.end = Math.round(Math.min(ed.duration || ed.start + ed.dur, ed.start + ed.dur) * 100) / 100;
    renderEdTrim();
  };
  $("vp-ed-setend").onclick = () => {
    ed.end = Math.round(player.currentTime * 100) / 100;
    renderEdTrim();
  };
  $("vp-ed-fit").onclick = () => {
    ed.end = Math.round(Math.min(ed.duration || ed.start + ed.dur, ed.start + ed.dur) * 100) / 100;
    renderEdTrim();
  };
  $("vp-ed-play").onclick = () => {
    ed.playTo = ed.end;
    player.currentTime = ed.start;
    player.play().catch(() => {});
  };
  $("vp-ed-addtext").onclick = () => {
    if (ed.texts.length >= MAX_TEXTS) return toast(`Mỗi cảnh tối đa ${MAX_TEXTS} dòng chữ.`);
    ed.texts.push(newText());
    renderEdTexts();
    [...$("vp-ed-texts").querySelectorAll('[data-t="text"]')].pop()?.focus();
  };
  const texts = $("vp-ed-texts");
  const onText = (e) => {
    const row = e.target.closest(".vda-text");
    if (row && e.target.dataset.t) setTextField(ed.texts[Number(row.dataset.j)], e.target);
  };
  texts.addEventListener("input", onText);
  texts.addEventListener("change", onText);
  texts.addEventListener("click", (e) => {
    const row = e.target.closest(".vda-text");
    if (!row) return;
    const c = e.target.closest("[data-color]");
    if (c) {
      ed.texts[Number(row.dataset.j)].color = c.dataset.color;
      row.querySelectorAll("[data-color]").forEach((b) => b.classList.toggle("on", b === c));
    } else if (e.target.closest('[data-act="del-text"]')) {
      ed.texts.splice(Number(row.dataset.j), 1);
      renderEdTexts();
    }
  });
  $("vp-ed-cancel").onclick = closeModal;
  $("vp-ed-save").onclick = saveSlotEditor;
}

function renderEdTexts() {
  $("vp-ed-texts").innerHTML = textRows(ed.texts);
}
function renderEdTrim() {
  $("vp-ed-start").value = fmtT(ed.start);
  $("vp-ed-end").value = fmtT(ed.end);
  const len = ed.end - ed.start;
  const bad = len < 0.2;
  $("vp-ed-len").innerHTML = bad
    ? `<span class="vp-warn">Đoạn cắt quá ngắn (cần ít nhất 0,2 giây)</span>`
    : `Giữ lại <b>${fmtS(len)}</b>${Math.abs(len - ed.dur) >= 0.3 ? ` <span class="vp-warn">(mẫu ${fmtS(ed.dur)})</span>` : ""}`;
  $("vp-ed-save").disabled = bad;
}
function edSetClip(name) {
  const it = (lib.goc || []).find((x) => x.name === name);
  ed.clip_file = name;
  ed.duration = it?.duration || 0;
  ed.start = 0;
  ed.end = Math.round(Math.min(ed.duration || ed.dur, ed.dur) * 100) / 100;
  setSelect($("vp-ed-clip"), name);
  renderEdTrim();
  loadEdPlayer();
}
/** Xem clip gốc (video HEVC / .mkv: máy chủ làm bản xem trước, chờ vài giây) */
function loadEdPlayer(tries = 0) {
  const player = $("vp-ed-player");
  const wait = $("vp-ed-wait");
  if (!player || !ed) return;
  const name = ed.clip_file;
  wait.hidden = true;
  player.onerror = () => {
    if (!ed || ed.clip_file !== name) return;
    wait.hidden = false;
    if (tries < 40) {
      wait.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>Đang chuẩn bị bản xem trước cho clip này…</span>`;
      setTimeout(() => ed?.clip_file === name && loadEdPlayer(tries + 1), 2500);
    } else {
      wait.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i><span>Không phát được clip này. Vẫn cắt được bằng cách gõ số giây.</span>`;
    }
  };
  player.onloadedmetadata = () => {
    wait.hidden = true;
    if (!ed) return;
    if (!ed.duration && player.duration) ed.duration = player.duration;
    player.currentTime = ed.start;
  };
  player.src = videoUrl("preview", "goc", name, `t=${Date.now()}`);
}

async function saveSlotEditor() {
  if (!ed) return;
  const { pid, sid } = ed;
  const body = { clip_file: ed.clip_file, start: ed.start, end: ed.end, texts: ed.texts, motion: $("vp-ed-motion").value, note: $("vp-ed-note").value };
  $("vp-ed-save").disabled = true;
  const r = await run(() => api.updateSlot(pid, sid, body));
  if (!r) {
    if ($("vp-ed-save")) $("vp-ed-save").disabled = false;
    return;
  }
  closeModal();
  if (proj?.id === pid) setProj(r.project);
}

// ---------- Dự án: tạo / xóa / nháp / xuất ----------
async function openNewProject(templateId = null) {
  try {
    templates = (await api.listTemplates()).templates;
  } catch (e) {
    return toast(e.message, "error");
  }
  if (!templates.length) {
    toast("Chưa có mẫu nào. Tạo mẫu ở thẻ Mẫu video trước.");
    return setTab("mau");
  }
  openModal({
    title: "Làm video mới theo mẫu",
    html: `
      <div class="vp-newp">
        <label class="vd-field">Mẫu
          <select id="vp-new-tpl">${templates.map((t) => `<option value="${t.id}">${esc(t.name)} — ${t.slots} cảnh, ${fmtS(t.total)}, ${t.aspect}</option>`).join("")}</select>
        </label>
        <label class="vd-field">Tên video (để trống: tên mẫu + ngày)
          <input type="text" id="vp-new-name" maxlength="150" placeholder="vd: Chuột Logitech G102" />
        </label>
      </div>`,
    foot: `<button type="button" class="qp-btn qp-btn-ghost" id="vp-new-cancel">Hủy</button>
           <button type="button" class="qp-btn qp-btn-primary" id="vp-new-ok"><i class="fa-solid fa-plus"></i> Tạo</button>`,
  });
  if (templateId) $("vp-new-tpl").value = String(templateId);
  $("vp-new-name").focus();
  $("vp-new-cancel").onclick = closeModal;
  const create = async () => {
    if ($("vp-new-ok").disabled) return;
    $("vp-new-ok").disabled = true;
    const r = await run(() => api.createProject({ template_id: Number($("vp-new-tpl").value), name: $("vp-new-name").value }));
    if (!r) {
      if ($("vp-new-ok")) $("vp-new-ok").disabled = false;
      return;
    }
    closeModal();
    for (const w of r.warnings || []) toast(w);
    if (tab !== "duan") setTab("duan");
    setProj(r.project);
    loadProjList();
  };
  $("vp-new-ok").onclick = create;
  $("vp-new-name").onkeydown = (e) => e.key === "Enter" && create();
}

async function deleteProj() {
  if (!proj) return;
  const ok = await showConfirm({
    title: "Xóa dự án?",
    message: `Xóa dự án "${proj.name}" cùng các bản xem trước. Video đã xuất và video gốc vẫn giữ trong thư viện.`,
    confirmText: "Xóa",
    type: "danger",
  });
  if (!ok) return;
  const id = proj.id;
  if (!(await run(() => api.deleteProject(id), "Đã xóa dự án."))) return;
  proj = null;
  cardSig.clear();
  $("vp-slots").innerHTML = "";
  stopPoll();
  showProjPane();
  loadProjList();
}

async function draftClick() {
  if (!proj) return;
  if (proj.draft.state === "ready") return openDraft();
  const pid = proj.id;
  const r = await run(() => api.requestDraft(pid));
  if (!r || proj?.id !== pid) return;
  wantDraft = r.project.draft.state !== "ready";
  setProj(r.project);
  if (r.project.draft.state === "ready") openDraft();
}
function openDraft() {
  if (!proj) return;
  openModal({
    title: `Bản nháp: ${proj.name}`,
    html: `<video class="vda-player" src="${api.draftUrl(proj.id, proj.draft.key)}" controls autoplay playsinline></video>
      <div class="vda-sub vda-player-note">Bản nháp 480p nối từ bản xem trước các cảnh${proj.settings.trans?.type && proj.settings.trans.type !== "none" ? ", có chuyển cảnh" : ""} (chưa có hiện dần / tối dần đầu cuối). Chưa ưng cảnh nào thì đóng lại, sửa riêng cảnh đó. Bản cuối xuất ở chất lượng cao.</div>`,
    wide: true,
  });
}
function openOutput(file) {
  const f = file || proj?.output_file;
  if (!f) return;
  openModal({
    title: pretty(f),
    html: `<video class="vda-player" src="${videoUrl("file", "xuat", f)}" controls autoplay playsinline></video>`,
    tools: `<a class="qp-btn qp-btn-sm qp-btn-primary" href="${videoUrl("file", "xuat", f, "download=1")}" download><i class="fa-solid fa-download"></i> Tải về máy</a>`,
    wide: true,
  });
}

async function exportClick(skipEmpty = false) {
  if (!proj) return;
  const pid = proj.id;
  if (!skipEmpty) {
    const notOk = proj.slots.filter((s) => s.clip_file && s.status !== "OK");
    if (notOk.length) {
      const go = await showConfirm({
        title: "Còn cảnh chưa duyệt",
        message: `Cảnh ${notOk.map((s) => s.idx + 1).join(", ")} chưa duyệt. Vẫn xuất bản cuối?`,
        confirmText: "Vẫn xuất",
        type: "info",
      });
      if (!go) return;
    }
  }
  try {
    await api.exportProject(pid, skipEmpty ? { skip_empty: true } : {});
    watchJob = true;
    if (proj?.id === pid) await loadProj(pid, { quiet: true });
  } catch (e) {
    if (e.data?.code === "EMPTY_SLOTS") {
      const go = await showConfirm({ title: "Còn cảnh chưa có clip", message: `${e.message} Xuất luôn, bỏ qua các cảnh trống?`, confirmText: "Bỏ qua, xuất luôn", type: "warning" });
      if (go) exportClick(true);
      return;
    }
    if (e.data?.code === "MISSING_VARS") {
      toast(e.message);
      $("vp-vars").querySelector(`input[data-var="${e.data.vars?.[0]}"]`)?.focus();
      return;
    }
    toast(e.message, "error");
  }
}

// ================================================================
//      AI LÀM GIÚP DỰ ÁN: lấy chữ từ sản phẩm, AI xếp clip vào cảnh
// ================================================================
/** Chọn sản phẩm trong kho -> điền tên, giá lẻ, bảo hành (+ tên cửa hàng / SĐT / địa chỉ còn trống) */
function openProductPicker() {
  if (!proj) return;
  const pid = proj.id;
  openModal({
    title: "Lấy chữ từ sản phẩm trong kho",
    html: `<div class="vp-prod-pick">
        <input type="search" id="vp-prod-q" placeholder="Gõ tên, mã hoặc hãng sản phẩm…" autocomplete="off" />
        <div class="vp-prod-list" id="vp-prod-list"><div class="vd-lib-empty"><i class="fa-solid fa-spinner fa-spin"></i> Đang tải…</div></div>
        <p class="vda-sub">Điền <b>Tên sản phẩm</b>, <b>Giá</b> (giá lẻ), <b>Bảo hành</b>; Tên cửa hàng / SĐT / Địa chỉ lấy ở Cài đặt (chỉ điền ô còn trống). Sửa lại tay được.</p>
      </div>`,
    foot: proj.product ? `<button type="button" class="qp-btn qp-btn-ghost" id="vp-prod-unlink"><i class="fa-solid fa-link-slash"></i> Bỏ chọn sản phẩm</button>` : "",
  });
  let timer = null;
  let seqN = 0;
  const load = async () => {
    const my = ++seqN;
    let r;
    try {
      r = await api.searchProducts($("vp-prod-q")?.value || "");
    } catch (e) {
      if ($("vp-prod-list")) $("vp-prod-list").innerHTML = `<div class="vd-lib-empty">${esc(e.message)}</div>`;
      return;
    }
    const list = $("vp-prod-list");
    if (my !== seqN || !list) return;
    list.innerHTML = r.products.length
      ? r.products
          .map(
            (x) => `<button type="button" class="vp-prod-item${proj?.product?.id === x.id ? " on" : ""}" data-id="${x.id}">
              <span class="vp-prod-main"><b>${esc(x.name)}</b><small>${esc([x.sku, x.brand, x.category].filter(Boolean).join(" · "))} · tồn ${x.stock}</small></span>
              <span class="vp-prod-price">${x.retail_price ? vnd(x.retail_price) : "—"}<small>${esc(x.warranty || "")}</small></span></button>`,
          )
          .join("")
      : `<div class="vd-lib-empty">Không thấy sản phẩm nào.</div>`;
  };
  $("vp-prod-q").addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(load, 250);
  });
  $("vp-prod-q").focus();
  $("vda-modal-body").onclick = async (e) => {
    const b = e.target.closest(".vp-prod-item");
    if (!b || b.disabled) return;
    b.disabled = true;
    const name = b.querySelector("b").textContent;
    const r = await run(() => api.setProduct(pid, Number(b.dataset.id)));
    if (!r) return void (b.disabled = false);
    closeModal();
    if (proj?.id === pid) setProj(r.project);
    toast(
      r.filled.length
        ? `Đã điền ${r.filled.map((k) => VAR_LABELS[k] || k).join(", ")} từ "${name}".`
        : `Đã chọn sản phẩm "${name}" (mẫu này không có chữ tên / giá cần điền).`,
      "success",
    );
  };
  if ($("vp-prod-unlink")) {
    $("vp-prod-unlink").onclick = async () => {
      const r = await run(() => api.setProduct(pid, null), "Đã bỏ chọn sản phẩm (chữ đã điền giữ nguyên).");
      closeModal();
      if (r && proj?.id === pid) setProj(r.project);
    };
  }
  load();
}

const asstRunning = () => asst.job?.state === "running";
const asstBusySlot = (sid) => asstRunning() && asst.job.pid === proj?.id && asst.job.slot_ids.includes(sid);
const asstProgOpen = () => !!$("vp-asst-prog");
const busyKey = (j) => JSON.stringify(j?.state === "running" ? [j.pid, j.slot_ids] : null);

async function checkAssist() {
  let r;
  try {
    r = await api.getAssist();
  } catch {
    return;
  }
  onAsstStatus(r);
}

function onAsstStatus(r) {
  const prev = asst.job;
  asst.job = r.job;
  if (r.ai) asst.ai = r.ai;
  if (r.max_clips) asst.max = r.max_clips;
  renderAsstBanner();
  if (asstProgOpen()) renderAsstProgress();
  const j = asst.job;
  if (proj && busyKey(prev) !== busyKey(j)) renderSlots(); // thẻ cảnh: "AI đang chọn đoạn…" / nút AI bật tắt
  if (j && prev?.id === j.id && prev.state === "running" && j.state !== "running") asstFinished(j);
  clearTimeout(asst.timer);
  asst.timer = null;
  if (asstRunning() && pageActive()) asst.timer = setTimeout(checkAssist, 1500);
}

function asstSummary(j) {
  const one = j.mode === "redo" && j.slot_nos.length === 1;
  const parts = [
    one
      ? j.assigned.length
        ? `AI đã chọn lại cảnh ${j.slot_nos[0]}`
        : `AI không tìm được đoạn khác hợp hơn cho cảnh ${j.slot_nos[0]}`
      : `AI đã xếp clip cho ${j.assigned.length}/${j.slot_ids.length} cảnh`,
  ];
  if (j.missing.length && !one) parts.push(`chưa có clip hợp: ${j.missing.map((m) => `cảnh ${m.no}`).join(", ")} (xem gợi ý nên quay gì trên thẻ cảnh)`);
  if (j.failed?.length) parts.push(`không gắn được: ${j.failed.map((f) => `cảnh ${f.no} (${f.error})`).join(", ")}`);
  if (j.vars.length) parts.push(`đã điền ${j.vars.map((v) => v.label).join(", ")}`);
  const cost = fmtCost(j.cost);
  return `${parts.join("; ")}.${cost ? ` Chi phí khoảng ${cost}.` : ""}${j.assigned.length ? " Xem từng cảnh rồi Duyệt / Cần sửa." : ""}`;
}

/** AI xếp clip xong / lỗi / dừng */
async function asstFinished(j) {
  const mine = asst.mine || asstProgOpen();
  asst.mine = false;
  if (proj?.id === j.pid) await loadProj(j.pid, { quiet: true });
  if (!mine) return;
  if (j.state === "done") {
    if (asstProgOpen()) closeModal();
    toast(asstSummary(j), j.assigned.length ? "success" : "warning");
  } else if (j.state === "error" && !asstProgOpen()) toast(`AI xếp clip lỗi: ${j.error}`, "error");
}

function renderAsstBanner() {
  const b = $("vp-ai-job");
  const j = asst.job;
  const show = asstRunning() && !!proj && proj.id === j.pid;
  b.hidden = !show;
  $("vp-ai").innerHTML = asstRunning() ? `<i class="fa-solid fa-spinner fa-spin"></i> AI đang xếp…` : `<i class="fa-solid fa-wand-magic-sparkles"></i> AI xếp clip`;
  if (!show) return;
  const what = j.mode === "redo" ? `AI đang chọn lại cảnh ${j.slot_nos.join(", ")}` : `AI đang xếp clip vào ${j.slot_ids.length} cảnh`;
  b.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles fa-beat-fade"></i>
    <span class="vt-ai-job-t"><b>${what}… ${j.percent}%</b><small>${esc(j.text)}</small></span>
    <span class="vt-ai-bar"><i style="width:${j.percent}%"></i></span>`;
}

/** Bấm "AI xếp clip": chọn clip đã quay, cảnh cần xếp, lời dặn */
async function openAssist() {
  if (!proj) return;
  try {
    onAsstStatus(await api.getAssist());
  } catch (e) {
    return toast(e.message, "error");
  }
  if (asstRunning()) return openAsstProgress();
  await loadLib();
  const p = proj;
  const lib0 = (lib.goc || []).filter((x) => !x.error && x.width && x.name !== p.sample_file);
  // Chọn sẵn: kho clip đã lưu; chưa có thì các clip đang dùng ở các cảnh
  const base = p.pool?.length ? p.pool.map((x) => x.name) : [...new Set(p.slots.map((s) => s.clip_file).filter(Boolean))];
  asst.sel = new Set(base.filter((n) => lib0.some((x) => x.name === n)));
  const empty = p.slots.filter((s) => !s.clip_file).length;
  const notOk = p.slots.filter((s) => s.status !== "OK").length;
  const ai = asst.ai || {};
  openModal({
    title: "AI xếp clip vào cảnh",
    wide: true,
    html: `
      <div class="vt-ana">
        <p class="vt-ana-intro">Chọn các clip đã quay cho video này (quay thoải mái, 1 clip có thể chứa nhiều cảnh). AI xem từng đoạn, chọn <b>đoạn đẹp nhất</b>
          đúng nội dung + góc máy cho từng cảnh${p.sample_file ? " (so với cảnh mẫu)" : ""} rồi gắn vào cảnh để bạn duyệt. Cảnh không có clip hợp: AI ghi nên quay gì.</p>
        <div class="vt-ana-h"><b>1. Clip đã quay</b><span class="vda-sub" id="vp-as-count"></span><span class="vd-spacer"></span>
          <button type="button" class="qp-btn qp-btn-sm qp-btn-soft" id="vp-as-upload"><i class="fa-solid fa-cloud-arrow-up"></i> Tải clip lên</button>
          <input type="file" id="vp-as-file" accept="video/*,.mkv,.mts,.m2ts" multiple hidden /></div>
        <div class="vt-ana-drop" id="vp-as-drop"><div id="vp-as-grid"></div><div class="vt-ana-up" id="vp-as-up" hidden></div></div>
        <div class="vt-ana-grid">
          <div class="vd-field vp-as-mode">2. Xếp vào
            <label class="vd-check"><input type="radio" name="vp-as-mode" value="empty" ${empty ? "checked" : "disabled"} /> Cảnh còn trống (${empty})</label>
            <label class="vd-check"><input type="radio" name="vp-as-mode" value="all" ${empty ? "" : "checked"} ${notOk ? "" : "disabled"} /> Mọi cảnh chưa duyệt (${notOk}) — cảnh đã duyệt giữ nguyên</label>
          </div>
          <label class="vd-field">Dặn thêm AI (không bắt buộc)
            <textarea id="vp-as-hint" rows="3" maxlength="1000" placeholder="vd: ưu tiên cảnh có tay cầm; clip quay lần 2 bị rung, hạn chế dùng"></textarea></label>
        </div>
        <div class="vt-ana-note"><i class="fa-solid fa-box"></i><span>${
          p.product
            ? `Sản phẩm: <b>${esc(p.product.name)}</b> — AI dùng tên, thông số để chọn cảnh và điền chữ còn trống.`
            : `Chưa chọn sản phẩm: chọn ở <b>Lấy chữ từ sản phẩm</b> để điền tên, giá. AI chỉ điền được tên nếu đọc thấy trên hộp.`
        }</span></div>
        <div class="vt-ana-note"><i class="fa-solid fa-circle-info"></i><span>AI chỉ <b>xem hình</b>, không nghe tiếng. Mỗi lần tối đa ${asst.max} clip (~40 ảnh). AI không tự điền giá, khuyến mãi, SĐT. Đổi ý thì bấm <b>Hoàn tác</b> ở từng cảnh.</span></div>
        ${
          ai.ready
            ? `<div class="vt-ana-ai"><i class="fa-solid fa-robot"></i><span>Dùng <b>${esc(PROVIDER_NAMES[ai.provider] || ai.provider)}</b>${ai.model ? ` (${esc(ai.model)})` : ""} theo cài đặt ở Trợ lý AI; chi phí hiện sau khi xong.</span></div>`
            : `<div class="vt-ana-ai warn"><i class="fa-solid fa-triangle-exclamation"></i><span>Chưa có API key AI. Vào <b>Trợ lý AI → API key &amp; cài đặt</b> để nhập key rồi quay lại.</span></div>`
        }
      </div>`,
    foot: `<button type="button" class="qp-btn qp-btn-ghost" id="vp-as-cancel">Đóng</button>
           <button type="button" class="qp-btn qp-btn-primary" id="vp-as-start" disabled><i class="fa-solid fa-wand-magic-sparkles"></i> Bắt đầu xếp clip</button>`,
  });
  renderAsstGrid();
  $("vp-as-grid").onclick = (e) => {
    const b = e.target.closest(".vp-pick-item");
    if (!b) return;
    const n = b.dataset.name;
    if (asst.sel.has(n)) asst.sel.delete(n);
    else asst.sel.add(n);
    b.classList.toggle("on", asst.sel.has(n));
    renderAsstGrid(false);
  };
  $("vp-as-upload").onclick = () => $("vp-as-file").click();
  $("vp-as-file").onchange = (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (files.length) uploadAsstFiles(files);
  };
  $("vp-as-cancel").onclick = closeModal;
  $("vp-as-start").onclick = () => {
    const files = [...asst.sel];
    if (!files.length) return toast("Chọn ít nhất 1 clip.");
    if (files.length > asst.max) return toast(`Mỗi lần tối đa ${asst.max} clip, bỏ chọn bớt.`);
    const mode = document.querySelector('input[name="vp-as-mode"]:checked')?.value || "empty";
    runAssist({ files, mode, hint: $("vp-as-hint").value.trim() }, true);
  };
}

/** Lưới clip trong hộp AI xếp clip (full = vẽ lại cả lưới; false = chỉ cập nhật số đã chọn) */
function renderAsstGrid(full = true) {
  const grid = $("vp-as-grid");
  if (!grid || !proj) return;
  const items = (lib.goc || []).filter((x) => !x.error && x.width && x.name !== proj.sample_file);
  const used = new Set(proj.slots.map((s) => s.clip_file).filter(Boolean));
  if (full) {
    grid.innerHTML = items.length
      ? `<div class="vp-pick">${items
          .map(
            (x) => `<button type="button" class="vp-pick-item${asst.sel.has(x.name) ? " on" : ""}" data-name="${esc(x.name)}" title="${esc(pretty(x.name))}">
              <span class="vd-thumb">${x.thumb ? `<img src="${videoUrl("thumb", "goc", x.name)}" alt="" loading="lazy" />` : `<i class="fa-solid fa-film"></i>`}<span>${fmtT(x.duration)}</span>
                <i class="fa-solid fa-circle-check vp-pick-tick"></i></span>
              <span class="vp-pick-name">${used.has(x.name) ? `<i class="fa-solid fa-link" title="Đang dùng ở cảnh"></i> ` : ""}${esc(pretty(x.name))}</span></button>`,
          )
          .join("")}</div>`
      : `<div class="vd-lib-empty">Chưa có video nào. Bấm <b>Tải clip lên</b> hoặc kéo thả các clip vào đây.</div>`;
  }
  const sel = items.filter((x) => asst.sel.has(x.name));
  const total = sel.reduce((t, x) => t + (x.duration || 0), 0);
  $("vp-as-count").textContent = sel.length ? `đã chọn ${sel.length} clip · ${fmtT(total)}` : "chưa chọn clip nào";
  const start = $("vp-as-start");
  if (start) start.disabled = !sel.length || !asst.ai?.ready || asst.uploading;
}

/** Tải nhiều clip lên ngay trong hộp AI xếp clip rồi chọn luôn */
async function uploadAsstFiles(files) {
  const ok = files.filter((f) => VIDEO_EXT.test(f.name));
  if (!ok.length) return toast("Chỉ nhận file video (MP4, MOV, MKV…).");
  if (asst.uploading) return toast("Đang tải clip lên, chờ xong đã.");
  asst.uploading = true;
  const up = () => $("vp-as-up");
  if (up()) {
    up().hidden = false;
    up().innerHTML = `<i class="fa-solid fa-cloud-arrow-up"></i> Đang tải ${ok.length} clip lên… <b class="vt-ana-pct">0%</b>`;
  }
  renderAsstGrid(false);
  try {
    const r = await uploadVideoFiles("goc", ok, (f) => {
      const el = up()?.querySelector(".vt-ana-pct");
      if (el) el.textContent = `${Math.round(f * 100)}%`;
    });
    const bad = (r.files || []).filter((f) => !f.ok);
    for (const f of r.files || []) if (f.ok) asst.sel.add(f.name);
    if (bad.length) toast(bad.map((f) => `${f.name}: ${f.error}`).join("\n"), "error");
    await loadLib();
  } catch (e) {
    toast(e.message, "error");
  } finally {
    asst.uploading = false;
    if (up()) up().hidden = true;
    renderAsstGrid();
  }
}

/** Bắt đầu AI xếp clip: withModal = mở hộp tiến độ (bấm từ hộp AI xếp clip); "AI chọn lại" ở thẻ cảnh thì chỉ hiện trên thẻ */
async function runAssist(body, withModal) {
  if (!proj) return;
  const pid = proj.id;
  const btn = $("vp-as-start");
  if (btn) btn.disabled = true;
  let r;
  try {
    r = await api.startAssist(pid, body);
  } catch (e) {
    if (btn) btn.disabled = false;
    if (e.status === 409) {
      await checkAssist();
      return openAsstProgress();
    }
    return toast(e.message, "error");
  }
  asst.mine = true;
  if (withModal) openAsstProgress();
  onAsstStatus({ job: r.job });
  if (body.files && proj?.id === pid) loadProj(pid, { quiet: true }); // kho clip đã lưu -> nút "AI chọn lại" ở thẻ cảnh
}

function openAsstProgress() {
  openModal({
    title: "AI xếp clip vào cảnh",
    html: `<div class="vt-ana-prog" id="vp-asst-prog"></div>`,
    foot: `<button type="button" class="qp-btn qp-btn-ghost" id="vp-as-bg" title="Đóng hộp thoại, AI vẫn làm tiếp; xong sẽ báo"><i class="fa-solid fa-angles-down"></i> Chạy nền</button>
           <button type="button" class="qp-btn qp-btn-danger" id="vp-as-stop"><i class="fa-solid fa-stop"></i> Dừng</button>`,
  });
  $("vp-as-bg").onclick = () => {
    if (asstRunning()) asst.mine = true;
    closeModal();
  };
  $("vp-as-stop").onclick = async () => {
    const ok = await showConfirm({ title: "Dừng AI xếp clip?", message: "Dừng lại, các cảnh giữ nguyên như trước. Phần AI đã chạy (nếu có) vẫn tính phí.", confirmText: "Dừng", type: "danger" });
    if (!ok) return;
    try {
      onAsstStatus(await api.cancelAssist());
    } catch (e) {
      toast(e.message, "error");
    }
  };
  renderAsstProgress();
  if (asstRunning() && !asst.timer) checkAssist();
}

function renderAsstProgress() {
  const box = $("vp-asst-prog");
  const j = asst.job;
  if (!box || !j) return;
  const what = j.mode === "redo" ? `chọn lại cảnh ${j.slot_nos.join(", ")}` : `${j.slot_ids.length} cảnh · ${j.clips} clip`;
  box.innerHTML = jobProgressHtml(
    j,
    ASST_STEPS,
    (k) => (k === "canh" && j.scenes ? `${j.clips} clip, ${j.scenes} đoạn` : k === "anh" && j.frames ? `${j.frames + j.refs} ảnh${j.refs ? ` (${j.refs} cảnh mẫu)` : ""}` : ""),
    `<i class="fa-solid fa-wand-magic-sparkles"></i> <b>${esc(j.project_name)}</b> <span class="vda-sub">${what}</span>`,
  );
  const running = j.state === "running";
  if ($("vp-as-stop")) $("vp-as-stop").hidden = !running;
  if ($("vp-as-bg")) $("vp-as-bg").innerHTML = running ? `<i class="fa-solid fa-angles-down"></i> Chạy nền` : "Đóng";
}

// ================================================================
//                            GẮN SỰ KIỆN
// ================================================================
function bind() {
  $("vd-tabs").addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-tab]");
    if (!b || b.dataset.tab === tab) return;
    if (tab === "mau" && !(await confirmLeaveTpl())) return;
    if (tab === "mau" && tplDirty) {
      // bỏ thay đổi chưa lưu: mở lại bản đã lưu khi quay về
      markDirty(false);
      tpl = null;
    }
    setTab(b.dataset.tab);
  });

  // ---- Mẫu ----
  $("vt-new").onclick = newTemplate;
  $("vt-new2").onclick = newTemplate;
  $("vt-items").addEventListener("click", (e) => {
    const b = e.target.closest(".vda-item");
    if (b) openTemplate(Number(b.dataset.id));
  });
  $("vt-name").addEventListener("input", () => {
    if (!tpl) return;
    tpl.name = $("vt-name").value;
    markDirty();
  });
  $("vt-note").addEventListener("input", () => {
    if (!tpl) return;
    tpl.note = $("vt-note").value;
    markDirty();
  });
  $("vt-aspect").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-v]");
    if (!b) return;
    tplSetting((s) => {
      s.aspect = b.dataset.v;
      s.more_aspects = (s.more_aspects || []).filter((a) => a !== s.aspect);
    });
    segSet("vt-aspect", b.dataset.v);
    if (tpl) renderFxSettings("vt", tpl.spec.settings);
  });
  const tplFx = () => {
    tplSetting((s) => Object.assign(s, readFxSettings("vt")));
    if (tpl) renderFxSettings("vt", tpl.spec.settings);
  };
  $("vt-trans").onchange = tplFx;
  $("vt-trans-dur").onchange = tplFx;
  $("vt-more").addEventListener("change", tplFx);
  $("vt-fit").onchange = (e) => tplSetting((s) => (s.fit = e.target.value));
  $("vt-logo").onchange = (e) => tplSetting((s) => (s.logo = { ...s.logo, on: !!e.target.value, corner: e.target.value || s.logo.corner }));
  $("vt-music").onchange = (e) => tplSetting((s) => (s.audio = { ...s.audio, music: e.target.value }));
  $("vt-quality").onchange = (e) => tplSetting((s) => (s.quality = Number(e.target.value)));
  $("vt-fade").onchange = (e) => tplSetting((s) => (s.fade = e.target.checked));
  $("vt-mood").addEventListener("input", (e) => {
    if (!tpl) return;
    tpl.spec.music_mood = e.target.value;
    markDirty();
  });
  const slots = $("vt-slots");
  slots.addEventListener("input", onTplSlotsInput);
  slots.addEventListener("change", onTplSlotsInput);
  slots.addEventListener("click", onTplSlotsClick);
  $("vt-add-slot").onclick = () => {
    if (!tpl) return;
    if (tpl.spec.slots.length >= MAX_SLOTS) return toast(`Mẫu tối đa ${MAX_SLOTS} cảnh.`);
    tpl.spec.slots.push({ title: `Cảnh ${tpl.spec.slots.length + 1}`, shot: "", dur: 3, guide: "", texts: [] });
    markDirty();
    renderTplSlots();
    renderTplMeta();
    [...slots.querySelectorAll('[data-f="title"]')].pop()?.focus();
  };
  $("vt-save").onclick = saveTpl;
  $("vt-copy").onclick = copyTpl;
  $("vt-del").onclick = deleteTpl;
  $("vt-use").onclick = useTpl;
  $("vt-script").onclick = showScript;
  // ---- AI dựng mẫu từ video mẫu ----
  $("vt-ai").onclick = openAnalyze;
  $("vt-ai2").onclick = openAnalyze;
  $("vt-ai-job").onclick = openAnaProgress;
  $("vt-sample").addEventListener("click", (e) => {
    if (e.target.closest("[data-act='sample']") && tpl?.sample_file) playRef(tpl.sample_file, null, "Video mẫu");
  });

  // ---- Dự án ----
  $("vp-new").onclick = () => openNewProject();
  $("vp-new2").onclick = () => openNewProject();
  $("vp-items").addEventListener("click", (e) => {
    const b = e.target.closest(".vda-item");
    if (b && Number(b.dataset.id) !== proj?.id) loadProj(Number(b.dataset.id));
  });
  $("vp-name").addEventListener("change", async (e) => {
    if (!proj) return;
    const pid = proj.id;
    const r = await run(() => api.updateProject(pid, { name: e.target.value }));
    if (r && proj?.id === pid) {
      setProj(r.project);
      loadProjList();
    } else if (proj) $("vp-name").value = proj.name;
  });
  $("vp-vars").addEventListener("input", onVarsInput);
  $("vp-vars").addEventListener("click", (e) => e.target.closest("[data-prod]") && openProductPicker());
  // ---- AI xếp clip ----
  $("vp-ai").onclick = openAssist;
  $("vp-ai-job").onclick = openAsstProgress;
  $("vp-aspect").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-v]");
    if (b && proj && b.dataset.v !== proj.settings.aspect) saveSettings({ aspect: b.dataset.v });
  });
  $("vp-fit").onchange = (e) => saveSettings({ fit: e.target.value });
  $("vp-logo").onchange = (e) => saveSettings({ logo: { on: !!e.target.value, corner: e.target.value || proj.settings.logo.corner } });
  $("vp-music").onchange = (e) => saveSettings({ audio: { music: e.target.value } });
  $("vp-mvol").addEventListener("input", (e) => ($("vp-mvol-v").textContent = `${e.target.value}%`));
  $("vp-mvol").onchange = (e) => saveSettings({ audio: { music_vol: Number(e.target.value) } });
  $("vp-quality").onchange = (e) => saveSettings({ quality: Number(e.target.value) });
  $("vp-keep").onchange = (e) => saveSettings({ audio: { keep: e.target.checked } });
  $("vp-fade").onchange = (e) => saveSettings({ fade: e.target.checked });
  $("vp-trans").onchange = () => saveSettings({ trans: readFxSettings("vp").trans });
  $("vp-trans-dur").onchange = () => saveSettings({ trans: readFxSettings("vp").trans });
  $("vp-more").addEventListener("change", () => saveSettings({ more_aspects: readFxSettings("vp").more_aspects }));
  $("vp-del").onclick = deleteProj;
  $("vp-draft").onclick = draftClick;
  $("vp-export").onclick = () => exportClick(false);
  $("vp-add-slot").onclick = async () => {
    if (!proj) return;
    const pid = proj.id;
    const r = await run(() => api.addSlot(pid, {}));
    if (r && proj?.id === pid) setProj(r.project);
  };
  $("vp-bar").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-bar]");
    if (!b) return;
    if (b.dataset.bar === "view") openOutput(b.dataset.file);
    if (b.dataset.bar === "cancel") {
      try {
        await cancelVideoJob(proj?.job?.job_id);
      } catch {}
      if (proj) loadProj(proj.id, { quiet: true });
    }
  });

  const box = $("vp-slots");
  box.addEventListener("click", (e) => {
    const card = e.target.closest(".vp-slot");
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (card && act) slotAction(Number(card.dataset.sid), act);
  });
  // Kéo thả clip vào thẻ cảnh (hoặc video mẫu vào ô chọn video của "AI dựng mẫu"). Thả file ra chỗ khác: bỏ qua,
  // không để cửa sổ app tự mở file video (mất trang đang làm).
  const hasFiles = (e) => !!e.dataTransfer?.types?.includes("Files");
  const slotAt = (e) => e.target.closest?.("#vp-slots > .vp-slot, #vt-ana-drop, #vp-as-drop") || null;
  for (const area of [...document.querySelectorAll("#page-video .vda"), $("vda-modal")]) {
    area.addEventListener("dragover", (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const card = slotAt(e);
      e.dataTransfer.dropEffect = card ? "copy" : "none";
      document.querySelectorAll("#vp-slots > .vp-slot.over, #vt-ana-drop.over, #vp-as-drop.over").forEach((c) => c !== card && c.classList.remove("over"));
      card?.classList.add("over");
    });
    area.addEventListener("dragleave", (e) => {
      const card = slotAt(e);
      if (card && !card.contains(e.relatedTarget)) card.classList.remove("over");
    });
    area.addEventListener("drop", (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      document.querySelectorAll("#vp-slots > .vp-slot.over, #vt-ana-drop.over, #vp-as-drop.over").forEach((c) => c.classList.remove("over"));
      const card = slotAt(e);
      const file = e.dataTransfer.files?.[0];
      if (!card || !file) return;
      if (card.id === "vp-as-drop") uploadAsstFiles([...e.dataTransfer.files]);
      else if (card.id === "vt-ana-drop") uploadSample(file);
      else if (proj) uploadToSlot(Number(card.dataset.sid), file);
    });
  }
  $("vp-file").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    const target = uploadFor;
    uploadFor = null;
    if (!file || !target) return;
    if (target.sid) return uploadToSlot(target.sid, file);
    if (target.sample) return uploadSample(file);
    if (!target.editor || !ed) return;
    if (!VIDEO_EXT.test(file.name)) return toast("Chỉ nhận file video (MP4, MOV, MKV…).");
    const btn = $("vp-ed-upload");
    btn.disabled = true;
    btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> <span>0%</span>`;
    try {
      const r = await uploadVideoFiles("goc", [file], (f) => {
        const sp = $("vp-ed-upload")?.querySelector("span");
        if (sp) sp.textContent = `${Math.round(f * 100)}%`;
      });
      const f = r.files?.[0];
      if (!f?.ok) throw new Error(f?.error || "Tải lên lỗi");
      await loadLib();
      if (ed) {
        const it = lib.goc.find((x) => x.name === f.name);
        $("vp-ed-clip").insertAdjacentHTML("afterbegin", `<option value="${esc(f.name)}">${esc(pretty(f.name))}${it ? ` (${fmtT(it.duration)})` : ""}</option>`);
        edSetClip(f.name);
      }
    } catch (err) {
      toast(err.message, "error");
    } finally {
      const b = $("vp-ed-upload");
      if (b) {
        b.disabled = false;
        b.innerHTML = `<i class="fa-solid fa-cloud-arrow-up"></i> Tải clip khác`;
      }
    }
  });

  // ---- Hộp thoại ----
  $("vda-modal-close").onclick = closeModal;
  $("vda-modal").addEventListener("mousedown", (e) => e.target.id === "vda-modal" && closeModal());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modalOpen() && pageActive()) closeModal();
  });

  // ---- Máy khác sửa ----
  let remoteTimer = null;
  onSocketEvents({
    "video:changed": (d) => {
      if (!ready || d?.client === api.CLIENT_ID) return;
      clearTimeout(remoteTimer);
      remoteTimer = setTimeout(() => {
        if (!pageActive()) return;
        if (d.what === "template" && tab === "mau") {
          refreshTemplates();
          if (tpl?.id && tpl.id === d.id && !tplDirty) {
            const id = tpl.id;
            tpl = null;
            openTemplate(id);
          }
        } else if (d.what === "project" && tab === "duan") {
          loadProjList();
          if (proj && proj.id === d.id && !modalOpen()) loadProj(proj.id, { quiet: true });
        }
      }, 400);
    },
  });
}

/** Gọi 1 lần sau khi nạp video.html */
export function initVideoAuto() {
  if (ready || !$("vd-tabs")) return;
  bind();
  initVideoReview();
  initVideoStudio({ openAnalyze });
  initVideoSubs();
  ready = true;
  let saved = "tay";
  try {
    saved = sessionStorage.getItem(TAB_KEY) || "tay";
  } catch {}
  setTab(saved);
}

/** Chuyển sang thẻ Dựng tay (từ thẻ AI làm video: "Mở trong Dựng tay") */
export function showEditorTab() {
  setTab("tay");
}

/** Mở trang Video: nạp lại thư viện + thẻ đang mở */
export async function refreshVideoAuto() {
  if (!ready) return;
  try {
    const st = await getVideoStatus();
    $("vd-tabs-hint").innerHTML = st.ffmpeg ? "" : `<i class="fa-solid fa-triangle-exclamation"></i> Máy chủ chưa có FFmpeg: chưa dựng được video`;
  } catch {}
  await loadLib();
  if (tab === "ai") {
    refreshVideoReview();
    refreshVideoStudio();
  }
  if (tab === "mau") refreshTemplates();
  else checkAnalyze(); // AI dựng mẫu xong lúc đang ở thẻ khác: vẫn báo
  if (tab === "duan") refreshProjects();
  else {
    stopPoll();
    checkAssist();
  }
}
