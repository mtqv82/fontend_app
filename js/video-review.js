// File: src/js/video-review.js
// Phần "Video thô" của thẻ "AI làm video": chọn / tải lên các video quay thô -> (tùy chọn) AI duyệt: video nào dùng được, đoạn nào lỗi,
// nên quay lại thế nào, còn thiếu cảnh gì (backend/services/video-review.js). Video đã chọn cũng là nguyên liệu cho bước 3 (video-studio.js).
// Việc chạy nền trên máy chủ; giao diện hỏi trạng thái mỗi ~1 giây.
import { escapeHtml as esc } from "./utils/utils.js";
import { showCustomAlert } from "./alert.js";
import { listVideos, uploadVideoFiles, videoUrl } from "./api/video.js";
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
const seg = (s) => `${fmtT(s.start)} – ${fmtT(s.end)}`;
const VERDICT = { "dùng được": ["ok", "fa-circle-check"], "dùng một phần": ["part", "fa-circle-half-stroke"], "nên quay lại": ["bad", "fa-rotate-right"] };

let ready = false;
let files = []; // video gốc trong thư viện
const picked = new Set();
let job = null;
let ai = { ready: false };
let maxClips = 8;
let timer = null;
let uploading = false;

const paneShown = () => $("vst-pane") && !$("vst-pane").hidden;
/** Video thô đang chọn (cho bước 3) */
export const getPickedVideos = () => [...picked];
export const getReviewAi = () => ai;
const emitPicked = () => window.dispatchEvent(new CustomEvent("qv-video-picked"));
const running = () => job?.state === "running";

// ---------------- Danh sách video ----------------
function renderList() {
  const box = $("vrv-items");
  if (!files.length) {
    box.innerHTML = `<div class="vrv-none">Chưa có video nào. Bấm <b>Tải video thô lên</b>.</div>`;
  } else {
    box.innerHTML = files
      .map(
        (f) => `<label class="vrv-item${picked.has(f.name) ? " on" : ""}">
          <input type="checkbox" data-name="${esc(f.name)}" ${picked.has(f.name) ? "checked" : ""} ${running() ? "disabled" : ""} />
          <span class="vda-cover">${f.thumb ? `<img src="${videoUrl("thumb", "goc", f.name)}" alt="" loading="lazy" />` : `<i class="fa-solid fa-film"></i>`}</span>
          <span class="vda-item-body"><b title="${esc(pretty(f.name))}">${esc(pretty(f.name))}</b><small>${f.duration ? fmtT(f.duration) : "?"} · ${f.width || "?"}×${f.height || "?"}</small></span>
        </label>`,
      )
      .join("");
  }
  const n = picked.size;
  $("vrv-count").textContent = n ? `Đã chọn ${n}/${maxClips}` : `Chọn tối đa ${maxClips} video`;
  syncButtons();
  emitPicked();
}

function syncButtons() {
  const b = $("vrv-start");
  if (!b) return;
  b.disabled = !picked.size || !ai.ready || running() || uploading;
  b.hidden = running();
  $("vrv-stop").hidden = !running();
  $("vrv-ai-warn").hidden = !!ai.ready;
}

async function loadFiles() {
  try {
    const r = await listVideos();
    files = (r.goc || []).filter((f) => !f.error);
    for (const n of [...picked]) if (!files.some((f) => f.name === n)) picked.delete(n);
  } catch (e) {
    toast(e.message, "error");
  }
  renderList();
}

async function upload(list) {
  const vids = [...list].filter((f) => VIDEO_EXT.test(f.name));
  if (!vids.length) return toast("Chỉ nhận file video (MP4, MOV, MKV…).");
  uploading = true;
  syncButtons();
  const note = $("vrv-up");
  note.hidden = false;
  try {
    note.innerHTML = `<i class="fa-solid fa-cloud-arrow-up"></i> Đang tải lên… <b id="vrv-up-pct">0%</b>`;
    const r = await uploadVideoFiles("goc", vids, (f) => ($("vrv-up-pct") && ($("vrv-up-pct").textContent = `${Math.round(f * 100)}%`)));
    await loadFiles();
    const okNames = (r.files || []).filter((f) => f.ok).map((f) => f.name);
    for (const n of okNames) if (picked.size < maxClips) picked.add(n);
    const bad = (r.files || []).filter((f) => !f.ok);
    if (bad.length) toast(bad.map((f) => `${f.name}: ${f.error}`).join("\n"), "error");
  } catch (e) {
    toast(e.message, "error");
  } finally {
    uploading = false;
    note.hidden = true;
    renderList();
  }
}

// ---------------- Báo cáo ----------------
function clipCard(c) {
  const [cls, icon] = VERDICT[c.verdict] || VERDICT["dùng một phần"];
  const good = c.good_parts.length
    ? `<div class="vrv-sec"><b><i class="fa-solid fa-thumbs-up"></i> Đoạn đẹp</b><ul>${c.good_parts.map((g) => `<li><span class="vrv-t">${seg(g)}</span> ${esc(g.note)}</li>`).join("")}</ul></div>`
    : "";
  const bad = c.problems.length
    ? `<div class="vrv-sec"><b><i class="fa-solid fa-triangle-exclamation"></i> Chỗ chưa ổn</b><ul>${c.problems
        .map((p) => `<li><span class="vrv-t">${seg(p)}</span> <span class="vrv-tag">${esc(p.type)}</span> ${esc(p.detail)}</li>`)
        .join("")}</ul></div>`
    : "";
  const re = c.reshoot ? `<div class="vrv-reshoot"><b><i class="fa-solid fa-camera-rotate"></i> Quay lại thế nào</b><p>${esc(c.reshoot).replace(/\n/g, "<br>")}</p></div>` : "";
  const m = c.metrics || {};
  const meas = [
    m.brightness != null ? `Độ sáng ${m.brightness}/255` : "",
    m.audio ? `Tiếng ${m.audio.mean} dB` : "Không có tiếng",
    `${c.width}×${c.height}`,
    fmtT(c.duration),
  ]
    .filter(Boolean)
    .join(" · ");
  return `<article class="vrv-card ${cls}">
    <header>
      <span class="vda-cover vrv-thumb"><img src="${videoUrl("thumb", "goc", c.file)}" alt="" loading="lazy" /></span>
      <div class="vrv-head"><b title="${esc(pretty(c.file))}">${esc(pretty(c.file))}</b><small>${esc(meas)}</small></div>
      <span class="vrv-badge ${cls}"><i class="fa-solid ${icon}"></i> ${esc(c.verdict)} · ${c.score}/10</span>
    </header>
    <p class="vrv-sum">${esc(c.summary)}</p>${good}${bad}${re}
  </article>`;
}

function renderReport() {
  const box = $("vrv-report");
  const r = job?.report;
  if (!r) {
    box.innerHTML = "";
    return;
  }
  const miss = r.missing_shots.length
    ? `<section class="vrv-block"><h4><i class="fa-solid fa-circle-plus"></i> Còn thiếu cảnh</h4>${r.missing_shots.map((m) => `<div class="vrv-miss"><b>${esc(m.title)}</b><span>${esc(m.how)}</span></div>`).join("")}</section>`
    : "";
  const ord = r.order.length
    ? `<section class="vrv-block"><h4><i class="fa-solid fa-list-ol"></i> Gợi ý thứ tự ghép</h4><ol>${r.order.map((o) => `<li><b>${esc(pretty(o.file))}</b> <span class="vrv-t">${seg(o)}</span> ${esc(o.why)}</li>`).join("")}</ol></section>`
    : "";
  const cost = job.cost ? ` · chi phí ~$${job.cost}` : "";
  box.innerHTML = `
    <section class="vrv-overall ${r.overall.ready ? "ok" : "warn"}">
      <i class="fa-solid ${r.overall.ready ? "fa-circle-check" : "fa-circle-exclamation"}"></i>
      <div><b>${r.overall.ready ? "Đủ dùng để dựng video" : "Chưa đủ để dựng video, cần quay thêm / quay lại"}</b><p>${esc(r.overall.summary)}</p>
      <small>${job.provider ? `${esc(job.provider)}${job.model ? ` (${esc(job.model)})` : ""}` : ""}${cost}</small></div>
    </section>
    ${r.clips.map(clipCard).join("")}${miss}${ord}`;
}

// ---------------- Tiến độ ----------------
function renderJob() {
  const p = $("vrv-prog");
  if (!running()) {
    p.hidden = true;
    return;
  }
  p.hidden = false;
  $("vrv-prog-text").textContent = job.text || "Đang duyệt…";
  $("vrv-prog-pct").textContent = `${job.percent || 0}%`;
  $("vrv-prog-bar").style.width = `${job.percent || 0}%`;
}

function onJob(next) {
  const was = running();
  job = next;
  renderJob();
  renderReport();
  renderList();
  if (running()) {
    for (const n of job.files || []) picked.add(n);
    if (job.context && !$("vst-prompt").value) $("vst-prompt").value = job.context;
    schedule(1000);
  } else if (was) {
    if (job?.state === "error") toast(job.error || "Lỗi không rõ", "error");
    else if (job?.state === "cancelled") toast("Đã hủy duyệt video.");
  }
}

function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(poll, ms);
}

async function poll() {
  if (!paneShown()) return;
  try {
    const r = await api.getReview();
    ai = r.ai || ai;
    maxClips = r.max_clips || maxClips;
    onJob(r.job);
  } catch {
    schedule(3000);
  }
}

async function start() {
  if (!picked.size) return toast("Chọn ít nhất 1 video để duyệt.");
  $("vrv-start").disabled = true;
  try {
    const r = await api.startReview({ files: [...picked], context: $("vst-prompt").value.trim() });
    onJob(r.job);
  } catch (e) {
    syncButtons();
    if (e.status === 409) return poll();
    toast(e.message, "error");
  }
}

export function initVideoReview() {
  if (ready || !$("vst-pane")) return;
  ready = true;
  $("vrv-items").addEventListener("change", (e) => {
    const c = e.target.closest("input[data-name]");
    if (!c) return;
    if (c.checked && picked.size >= maxClips) {
      c.checked = false;
      return toast(`Mỗi lần duyệt tối đa ${maxClips} video.`);
    }
    c.checked ? picked.add(c.dataset.name) : picked.delete(c.dataset.name);
    renderList();
  });
  $("vrv-upload").onclick = () => $("vrv-file").click();
  $("vrv-file").onchange = (e) => {
    upload(e.target.files);
    e.target.value = "";
  };
  $("vrv-start").onclick = start;
  $("vrv-stop").onclick = async () => {
    try {
      await api.cancelReview();
    } catch {}
    poll();
  };
}

/** Mở thẻ: nạp lại danh sách video + trạng thái việc / báo cáo gần nhất */
export async function refreshVideoReview() {
  if (!ready) return;
  await loadFiles();
  await poll();
  if (!job) renderReport();
}
