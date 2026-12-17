// File: src/js/video-studio.js
// Thẻ "AI làm video": ① video mẫu (chọn / phân tích thành mẫu) ② video thô (video-review.js) ③ yêu cầu viết tự do -> AI dựng
// (backend/services/video-compose.js) -> bản dựng chuyển sang thẻ Dựng tay để xem lại / chỉnh / xuất, hoặc xuất luôn.
import { escapeHtml as esc } from "./utils/utils.js";
import { showCustomAlert } from "./alert.js";
import { videoUrl, renderVideo } from "./api/video.js";
import * as api from "./api/video-auto.js";
import { getPickedVideos, getReviewAi } from "./video-review.js";

const $ = (id) => document.getElementById(id);
const pretty = (n) => String(n || "").replace(/^\d{8}-\d{6}_/, "").replace(/\.[^.]+$/, "");
const toast = (msg, type = "warning") => showCustomAlert(msg, type, type === "error" ? "Lỗi" : type === "success" ? "Xong" : "Thông báo");
const fmtT = (t) => {
  t = Math.max(0, Number(t) || 0);
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, "0")}`;
};

let ready = false;
let hooks = { openAnalyze: null };
let templates = [];
let anaTimer = null;
let makeTimer = null;
let anaSeen = ""; // mã việc phân tích mẫu đã xử lý xong
let mk = null; // việc làm video
let aiOk = false;

const shown = () => $("vst-pane") && !$("vst-pane").hidden;
const making = () => mk?.state === "running";

// ---------------- 1. Video mẫu ----------------
function renderTplOptions(selectId) {
  const sel = $("vst-tpl");
  const cur = selectId !== undefined && selectId !== null ? String(selectId) : sel.value;
  sel.innerHTML =
    `<option value="">Không dùng mẫu</option>` +
    templates.map((t) => `<option value="${t.id}">${esc(t.name)} (${t.slots} cảnh · ${Math.round(t.total)} giây)</option>`).join("");
  sel.value = templates.some((t) => String(t.id) === cur) ? cur : "";
  showTplInfo();
}

async function loadTemplates(selectId) {
  try {
    templates = (await api.listTemplates()).templates || [];
  } catch {
    templates = [];
  }
  renderTplOptions(selectId);
}

async function showTplInfo() {
  const box = $("vst-tpl-info");
  const id = $("vst-tpl").value;
  if (!id) {
    box.hidden = true;
    return;
  }
  try {
    const t = (await api.getTemplate(id)).template;
    if ($("vst-tpl").value !== id) return;
    box.hidden = false;
    box.innerHTML =
      `<b>AI tham khảo ${t.spec.slots.length} cảnh này (mức bám chọn ở bước 3):</b><ol>` +
      t.spec.slots.map((s) => `<li>${esc(s.title)}${s.shot ? ` <small>[${esc(s.shot)}]</small>` : ""} <span class="vrv-t">${Math.round(s.dur * 10) / 10}s</span></li>`).join("") +
      `</ol>`;
  } catch {
    box.hidden = true;
  }
}

async function pollAnalyze() {
  clearTimeout(anaTimer);
  if (!shown()) return;
  let j = null;
  try {
    j = (await api.getAnalyze()).job;
  } catch {}
  const box = $("vst-ana-job");
  if (j?.state === "running") {
    box.hidden = false;
    $("vst-ana-text").textContent = `Phân tích video mẫu: ${j.text || ""}`;
    $("vst-ana-pct").textContent = `${j.percent || 0}%`;
    $("vst-ana-bar").style.width = `${j.percent || 0}%`;
    anaTimer = setTimeout(pollAnalyze, 1200);
    return;
  }
  box.hidden = true;
  if (j?.state === "done" && j.id !== anaSeen) {
    // phân tích xong: chọn luôn mẫu vừa tạo
    const first = !anaSeen;
    anaSeen = j.id;
    await loadTemplates(j.template_id);
    if (!first) toast(`Đã tạo mẫu "${j.template_name}" (${j.slots} cảnh). Mẫu đã được chọn ở bước 1.`, "success");
  } else if (j && !anaSeen) anaSeen = j.id;
  anaTimer = setTimeout(pollAnalyze, 4000);
}

// ---------------- 3. Làm video ----------------
function syncMake() {
  if (!$("vst-make")) return;
  const n = getPickedVideos().length;
  const prompt = $("vst-prompt").value.trim();
  $("vst-make").disabled = !n || prompt.length < 3 || !aiOk || making();
  $("vst-make").hidden = making();
  $("vst-stop").hidden = !making();
  $("vst-make").title = !n ? "Chọn ít nhất 1 video thô ở bước 2" : prompt.length < 3 ? "Ghi yêu cầu cho AI" : !aiOk ? "Chưa có API key AI" : "";
}

function resultHtml(res) {
  const sp = res.spec;
  const rows = res.used
    .map(
      (u, i) => `<li><img src="${videoUrl("frame", "goc", u.file, `t=${u.start}&w=160`)}" alt="" loading="lazy" />
        <div><b>${i + 1}. ${esc(pretty(u.file))}</b> <span class="vrv-t">${fmtT(u.start)} – ${fmtT(u.end)}</span>${u.motion ? ` <span class="vrv-tag vst-mo">${esc(u.motion)}</span>` : ""}
        <small>${esc(u.why || "")}</small></div></li>`,
    )
    .join("");
  const texts = sp.texts.length
    ? `<div class="vst-sub"><b>Chữ trên video</b><ul>${sp.texts.map((t) => `<li><span class="vrv-t">${fmtT(t.from)}${t.to ? ` – ${fmtT(t.to)}` : " → hết"}</span> ${esc(t.text)}</li>`).join("")}</ul></div>`
    : "";
  return `<div class="vst-res">
    <div class="vst-res-head"><i class="fa-solid fa-circle-check"></i>
      <div><b>${esc(sp.name)}</b><small>${esc(sp.aspect)} · dài khoảng ${fmtT(res.total)} · ${res.used.length} đoạn · chuyển cảnh ${esc(sp.trans.type)}${sp.audio.music ? ` · nhạc ${esc(pretty(sp.audio.music))}` : ""}</small></div></div>
    ${res.notes ? `<p class="vst-notes">${esc(res.notes).replace(/\n/g, "<br>")}</p>` : ""}
    <ol class="vst-clips">${rows}</ol>${texts}
    <div class="vst-res-act">
      <button type="button" class="qp-btn qp-btn-primary" id="vst-open"><i class="fa-solid fa-scissors"></i> Mở trong Dựng tay để xem lại / chỉnh</button>
      <button type="button" class="qp-btn qp-btn-soft" id="vst-export"><i class="fa-solid fa-film"></i> Xuất video luôn</button>
    </div>
  </div>`;
}

function renderMake() {
  const box = $("vst-make-job");
  if (making()) {
    box.hidden = false;
    $("vst-make-text").textContent = mk.text || "Đang làm video…";
    $("vst-make-pct").textContent = `${mk.percent || 0}%`;
    $("vst-make-bar").style.width = `${mk.percent || 0}%`;
  } else box.hidden = true;
  if (mk?.state === "done" && mk.result) {
    const cost = mk.cost ? `<small class="vst-cost">${esc(mk.provider || "")}${mk.model ? ` (${esc(mk.model)})` : ""} · chi phí ~$${mk.cost}</small>` : "";
    $("vst-result").innerHTML = resultHtml(mk.result) + cost;
  } else if (!making()) $("vst-result").innerHTML = "";
  syncMake();
}

function onMake(next) {
  const was = making();
  mk = next;
  renderMake();
  if (making()) makeTimer = setTimeout(pollMake, 1000);
  else if (was) {
    if (mk?.state === "error") toast(mk.error || "Lỗi không rõ", "error");
    else if (mk?.state === "cancelled") toast("Đã hủy.");
  }
}

async function pollMake() {
  clearTimeout(makeTimer);
  if (!shown()) return;
  try {
    const r = await api.getCompose();
    aiOk = !!r.ai?.ready;
    onMake(r.job);
  } catch {
    makeTimer = setTimeout(pollMake, 3000);
  }
}

async function startMake() {
  const files = getPickedVideos();
  const prompt = $("vst-prompt").value.trim();
  if (!files.length) return toast("Chọn ít nhất 1 video thô ở bước 2.");
  if (prompt.length < 3) return toast("Ghi yêu cầu cho AI ở bước 3.");
  $("vst-make").disabled = true;
  try {
    const r = await api.startCompose({
      prompt,
      files,
      template_id: $("vst-tpl").value ? Number($("vst-tpl").value) : null,
      aspect: $("vst-aspect").value,
      target: Number($("vst-target").value) || 0,
      follow: $("vst-follow").value,
    });
    onMake(r.job);
  } catch (e) {
    syncMake();
    if (e.status === 409) return pollMake();
    toast(e.message, "error");
  }
}

async function exportNow() {
  const sp = mk?.result?.spec;
  if (!sp) return;
  $("vst-export").disabled = true;
  try {
    const r = await renderVideo(sp);
    toast(r.job.state === "queued" ? `Đã xếp vào hàng xuất (còn ${r.job.ahead} video xuất trước). Xong sẽ có thông báo.` : "Đang xuất video, xong sẽ có thông báo. Xem ở Dựng tay → thư viện Đã xuất.", "success");
  } catch (e) {
    toast(e.message, "error");
  } finally {
    if ($("vst-export")) $("vst-export").disabled = false;
  }
}

// ---------------- khởi tạo ----------------
/** h.openAnalyze: mở hộp phân tích video mẫu (video-auto.js) */
export function initVideoStudio(h) {
  if (ready || !$("vst-pane")) return;
  hooks = { ...hooks, ...h };
  ready = true;
  $("vst-tpl").onchange = showTplInfo;
  $("vst-ana").onclick = () => hooks.openAnalyze?.();
  $("vst-prompt").addEventListener("input", syncMake);
  window.addEventListener("qv-video-picked", syncMake);
  $("vst-make").onclick = startMake;
  $("vst-stop").onclick = async () => {
    try {
      await api.cancelCompose();
    } catch {}
    pollMake();
  };
  $("vst-result").addEventListener("click", (e) => {
    if (e.target.closest("#vst-open") && mk?.result) window.dispatchEvent(new CustomEvent("qv-video-open-editor", { detail: { spec: mk.result.spec } }));
    if (e.target.closest("#vst-export")) exportNow();
  });
}

/** Mở thẻ: nạp mẫu + trạng thái phân tích mẫu + việc làm video gần nhất */
export async function refreshVideoStudio() {
  if (!ready) return;
  aiOk = !!getReviewAi().ready;
  await loadTemplates();
  pollAnalyze();
  await pollMake();
  if (!mk) renderMake();
}
