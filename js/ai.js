// TRỢ LÝ AI: chat với Claude / OpenAI để phân tích doanh thu / kho / công nợ (máy chủ tra dữ liệu, AI trả lời)
// + Gửi kèm ảnh (AI xem ảnh) và viết bài đăng Facebook theo mẫu của cửa hàng, đăng thẳng lên Fanpage.
//   AI đặt bài đăng trong khối ```facebook ... ``` -> hiện thành thẻ "Bài đăng Facebook" (sửa chữ, chọn ảnh, đăng).
import { copyNative } from "./utils/native.js";
import {
  getAiConfig,
  saveAiConfig,
  testAi,
  streamChat,
  getOpenAiModels,
  getGeminiModels,
  uploadAiImages,
  deleteAiImages,
  aiImageUrl,
  getFb,
  connectFb,
  selectFbPage,
  disconnectFb,
  saveFbTemplate,
  saveFbTemplates,
  postFb,
} from "./api/ai.js";
import { escapeHtml } from "./utils/utils.js";
import { md } from "./utils/markdown.js";
import { showCustomAlert, showConfirm } from "./alert.js";

const e = escapeHtml;
const $ = (id) => document.getElementById(id);
const STORE = "qv_ai_chats";
const MAX_CHATS = 40;
const MAX_IMGS = 10; // ảnh gửi kèm mỗi câu hỏi / mỗi bài đăng

const QUICK = [
  { icon: "fa-brands fa-facebook", text: "Viết bài đăng Facebook", fill: "Viết bài đăng Facebook cho bộ PC: " },
  { icon: "fa-solid fa-chart-line", text: "Phân tích doanh thu và lãi gộp tháng này so với tháng trước" },
  { icon: "fa-solid fa-fire", text: "Top 10 sản phẩm bán chạy 30 ngày qua, món nào lãi tốt nhất?" },
  { icon: "fa-solid fa-boxes-stacked", text: "Hàng nào tồn lâu không bán được, nên xả hàng nào trước?" },
  { icon: "fa-solid fa-cart-flatbed", text: "Những món sắp hết và đang bán chạy, nên nhập thêm gì?" },
  { icon: "fa-solid fa-layer-group", text: "Danh mục nào đem lại lãi tốt nhất, danh mục nào lãi mỏng?" },
  { icon: "fa-solid fa-hand-holding-dollar", text: "Tình hình công nợ khách hàng và nhà cung cấp hiện tại" },
  { icon: "fa-solid fa-screwdriver-wrench", text: "Tóm tắt tình hình bảo hành, sản phẩm nào hay lỗi?" },
  { icon: "fa-solid fa-calendar-week", text: "Doanh thu từng ngày 2 tuần qua, ngày nào bán tốt nhất?" },
];

const MODEL_NAMES = {
  "claude-opus-5-5": "Opus 5.5",
  "claude-sonnet-5-5": "Sonnet 5.5",
  "claude-haiku-5-5": "Haiku 5.5",
};
const PROV_NAMES = { claude: "Claude", openai: "OpenAI", gemini: "Gemini" };
const PROVS = ["claude", "openai", "gemini"];
const modelName = (m) => MODEL_NAMES[m] || m || "";
const anyKey = () => !!conf && (conf.claude.has_key || conf.claude.env_key || conf.openai.has_key || conf.gemini?.has_key);
const fmtUsd = (v) => (v >= 1 ? `$${v.toFixed(2)}` : v >= 0.01 ? `$${v.toFixed(3)}` : `$${(v || 0).toFixed(4)}`);
const pad = (n) => String(n).padStart(2, "0");
const fmtTime = (ms) => {
  const d = new Date(ms);
  return isNaN(d) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
};

let chats = [];
let activeId = null;
let busy = null; // AbortController khi đang trả lời
let waiting = false; // đang chờ ảnh tải lên xong rồi mới gửi
let conf = null;
let fbConf = null;
let staleServer = false;
const STALE_MSG = "Server đang chạy bản cũ. Hãy tắt hẳn server (cửa sổ đen node) rồi mở lại phần mềm, sau đó nhấn Ctrl+Shift+R.";

// ---------- Lưu trữ ----------
function loadChats() {
  try {
    chats = JSON.parse(localStorage.getItem(STORE) || "[]");
    if (!Array.isArray(chats)) chats = [];
  } catch {
    chats = [];
  }
}
// Tên mọi ảnh trên máy chủ mà cuộc trò chuyện dùng (ảnh gửi kèm + ảnh thêm vào bài đăng)
const chatImages = (c) => [
  ...new Set(
    (c.messages || []).flatMap((m) => [...(m.images || []), ...Object.values(m.posts || {}).flatMap((p) => (p.imgs || []).map((x) => x.name))]),
  ),
];
function dropImages(list) {
  const names = list.flatMap(chatImages);
  if (names.length) deleteAiImages(names).catch(() => {});
}
// Trạng thái tạm (đang đăng / đang tải ảnh) không lưu
const persistable = (k, v) => (k === "busy" || k === "uploading" ? undefined : v);
function saveChats() {
  chats.sort((a, b) => b.updated - a.updated);
  if (chats.length > MAX_CHATS) dropImages(chats.slice(MAX_CHATS));
  chats = chats.slice(0, MAX_CHATS);
  try {
    localStorage.setItem(STORE, JSON.stringify(chats, persistable));
  } catch {
    // đầy bộ nhớ: bỏ bớt cuộc cũ
    const keep = Math.max(5, Math.floor(chats.length / 2));
    dropImages(chats.slice(keep));
    chats = chats.slice(0, keep);
    localStorage.setItem(STORE, JSON.stringify(chats, persistable));
  }
}
const active = () => chats.find((c) => c.id === activeId) || null;

// ---------- Bài đăng Facebook trong câu trả lời ----------
/** Tách câu trả lời thành đoạn markdown + khối ```facebook (open: khối chưa đóng, đang stream) */
function splitPosts(src) {
  const parts = [];
  let buf = [];
  let post = null;
  const flush = () => {
    if (buf.length) parts.push({ type: "md", text: buf.join("\n") });
    buf = [];
  };
  for (const line of String(src || "").split("\n")) {
    if (!post && /^\s*```\s*(facebook|fb)\b/i.test(line)) {
      flush();
      post = [];
      continue;
    }
    if (post && /^\s*```\s*$/.test(line)) {
      parts.push({ type: "post", text: post.join("\n") });
      post = null;
      continue;
    }
    (post || buf).push(line);
  }
  if (post) parts.push({ type: "post", text: post.join("\n"), open: true });
  flush();
  return parts;
}
const cleanPost = (s) => String(s || "").replace(/\*\*/g, "").trim(); // Facebook không hiện chữ đậm
const postParts = (m) => splitPosts(m.content).filter((p) => p.type === "post");
const postText = (m, pi) => m.posts?.[pi]?.text ?? cleanPost(postParts(m)[pi]?.text);

// Ảnh mặc định của bài đăng: ảnh gửi kèm của câu hỏi gần nhất (trước câu trả lời) có ảnh
function defaultPostImgs(msgs, idx) {
  for (let i = idx - 1; i >= 0; i--) if (msgs[i].role === "user" && msgs[i].images?.length) return msgs[i].images.map((name) => ({ name, on: true }));
  return [];
}
function postState(m, idx, pi) {
  m.posts = m.posts || {};
  const st = (m.posts[pi] = m.posts[pi] || {});
  if (!st.imgs) st.imgs = defaultPostImgs(active()?.messages || [], idx);
  return st;
}

function postHtml(m, idx, pi, part) {
  const live = m.pending || part.open; // đang viết: chỉ hiện chữ
  const st = postState(m, idx, pi);
  const text = st.text ?? cleanPost(part.text);
  const on = st.imgs.filter((x) => x.on).length;
  const imgs = st.imgs
    .map(
      (x, k) => `<button type="button" class="ai-pimg ${x.on ? "" : "off"}" data-pimg="${k}" title="${x.on ? "Đang đăng kèm ảnh này. Bấm để bỏ" : "Bấm để đăng kèm ảnh này"}">
        <img src="${e(aiImageUrl(x.name))}" alt="" loading="lazy" /><i class="fa-solid ${x.on ? "fa-circle-check" : "fa-circle"}"></i></button>`,
    )
    .join("");
  const add = live
    ? ""
    : `<button type="button" class="ai-padd" data-padd ${st.uploading ? "disabled" : ""} title="Chọn thêm ảnh để đăng kèm (AI không xem ảnh này)">${
        st.uploading ? `<i class="fa-solid fa-spinner fa-spin"></i><span>Đang tải...</span>` : `<i class="fa-solid fa-plus"></i><span>Thêm ảnh</span>`
      }</button>`;
  const posted = st.posted
    ? `<span class="ai-posted"><i class="fa-solid fa-circle-check"></i> Đã đăng lên ${e(st.posted.page || "Fanpage")} lúc ${e(fmtTime(st.posted.at))}${
        st.posted.url ? ` · <a href="${e(st.posted.url)}" data-ext>Xem bài</a>` : ""
      }</span>`
    : "";
  const actions = live
    ? ""
    : `<div class="ai-post-actions">${posted}<span class="qt-spacer"></span>
        <button type="button" class="qp-btn qp-btn-sm qp-btn-soft" data-pcopy><i class="fa-regular fa-copy"></i> Sao chép bài</button>
        <button type="button" class="qp-btn qp-btn-sm qp-btn-primary ai-fb-go" data-pfb ${st.busy ? "disabled" : ""}>${
          st.busy ? `<i class="fa-solid fa-spinner fa-spin"></i> Đang đăng...` : `<i class="fa-brands fa-facebook"></i> ${st.posted ? "Đăng lại" : "Đăng lên Fanpage"}`
        }</button></div>`;
  const sub = st.imgs.length ? `· đăng kèm ${on}/${st.imgs.length} ảnh` : "· chưa có ảnh";
  return `<div class="ai-post" data-pi="${pi}">
    <div class="ai-post-head"><i class="fa-brands fa-facebook"></i> Bài đăng Facebook <span>${sub}</span>${live ? "" : `<small>sửa chữ trực tiếp ở đây</small>`}</div>
    ${live ? `<div class="ai-post-text">${e(text)}</div>` : `<textarea class="ai-post-edit" data-pedit rows="10" spellcheck="false">${e(text)}</textarea>`}
    ${imgs || add ? `<div class="ai-post-imgs">${imgs}${add}</div>` : ""}
    ${actions}
  </div>`;
}

function bodyHtml(m, idx) {
  let pi = 0;
  return splitPosts(m.content)
    .map((p) => (p.type === "post" ? postHtml(m, idx, pi++, p) : p.text.trim() ? `<div class="ai-md">${md(p.text)}</div>` : ""))
    .join("");
}

// ---------- Vẽ ----------
function renderSide() {
  const box = $("ai-chats");
  if (!box) return;
  if (!chats.length) {
    box.innerHTML = `<div class="ai-chats-empty">Chưa có cuộc trò chuyện nào.</div>`;
    return;
  }
  box.innerHTML = chats
    .map(
      (c) => `<div class="ai-chat-item ${c.id === activeId ? "active" : ""}" data-id="${e(c.id)}">
        <i class="fa-regular fa-message"></i>
        <span>${e(c.title || "Cuộc trò chuyện")}</span>
        <button type="button" class="ai-chat-del" data-del="${e(c.id)}" title="Xóa"><i class="fa-solid fa-xmark"></i></button>
      </div>`,
    )
    .join("");
}

function toolChips(tools) {
  if (!tools?.length) return "";
  return `<div class="ai-tools">${tools
    .map((t) => `<span class="ai-tool ${t.done ? "done" : ""}"><i class="fa-solid ${t.done ? "fa-check" : "fa-spinner fa-spin"}"></i> ${e(t.label)}</span>`)
    .join("")}</div>`;
}

function msgHtml(m, idx) {
  if (m.role === "user") {
    const imgs = m.images?.length
      ? `<div class="ai-uimgs">${m.images.map((n) => `<img src="${e(aiImageUrl(n))}" data-zoom alt="Ảnh gửi kèm" loading="lazy" />`).join("")}</div>`
      : "";
    return `<div class="ai-msg user" data-idx="${idx}"><div class="ai-ucol">${imgs}<div class="ai-bubble">${e(m.content).replace(/\n/g, "<br/>")}</div></div></div>`;
  }
  const notes = (m.notes || [])
    .map((n) => {
      const sw = /chuyển sang/.test(n);
      return `<div class="ai-note ${sw ? "switch" : ""}"><i class="fa-solid ${sw ? "fa-shuffle" : "fa-circle-info"}"></i> ${e(n)}</div>`;
    })
    .join("");
  const err = m.error ? `<div class="ai-err"><i class="fa-solid fa-triangle-exclamation"></i> ${e(m.error)}</div>` : "";
  const body = m.content ? bodyHtml(m, idx) : m.pending && !m.tools?.length ? `<div class="ai-typing"><span></span><span></span><span></span></div>` : "";
  const meta =
    !m.pending && m.usage
      ? `<div class="ai-meta">${m.provider ? e(PROV_NAMES[m.provider]) + " " : ""}${e(modelName(m.model))} · ${fmtTok(m.usage.input)} vào / ${fmtTok(m.usage.output)} ra${m.cost ? " · ~" + fmtUsd(m.cost) : ""}${
          m.content ? ` · <button type="button" class="ai-copy" data-copy>Sao chép</button>` : ""
        }</div>`
      : "";
  return `<div class="ai-msg bot" data-idx="${idx}"><div class="ai-avatar"><i class="fa-solid fa-wand-magic-sparkles"></i></div><div class="ai-bubble">${toolChips(m.tools)}${body}${notes}${err}${meta}</div></div>`;
}
const fmtTok = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n || 0)) + " token";

// Ô sửa bài đăng cao theo nội dung (trang đang ẩn thì đo được 0 -> để nguyên, vẽ lại khi mở trang)
function fitTa(t) {
  t.style.height = "auto";
  if (t.scrollHeight) t.style.height = t.scrollHeight + 2 + "px";
}
const fitPosts = () => document.querySelectorAll("#ai-log .ai-post-edit").forEach(fitTa);

function renderLog(scroll = true) {
  const log = $("ai-log");
  if (!log) return;
  const c = active();
  $("ai-title").textContent = c?.title || "Trợ lý AI";
  if (!c || !c.messages.length) {
    log.innerHTML = `<div class="ai-welcome">
      <div class="ai-welcome-icon"><i class="fa-solid fa-wand-magic-sparkles"></i></div>
      <h3>Hỏi gì về cửa hàng cũng được</h3>
      <p>Trợ lý đọc số liệu bán hàng, kho, công nợ, bảo hành, nhập hàng để trả lời và gợi ý việc nên làm.</p>
      <p class="ai-welcome-fb"><i class="fa-brands fa-facebook"></i> Gửi kèm ảnh <i class="fa-regular fa-image"></i> rồi nhờ viết bài đăng Facebook: AI viết theo mẫu của cửa hàng, bạn sửa lại rồi đăng thẳng lên Fanpage.</p>
      ${staleServer ? `<p class="ai-warn"><i class="fa-solid fa-rotate"></i> ${STALE_MSG}</p>` : ""}
      ${conf && !anyKey() ? `<p class="ai-warn"><i class="fa-solid fa-key"></i> Chưa nhập API key. <button type="button" class="qp-btn qp-btn-sm qp-btn-primary" data-open-settings>Nhập key</button></p>` : ""}
    </div>`;
    renderQuick(true);
    return;
  }
  renderQuick(false);
  log.innerHTML = c.messages.map((m, i) => msgHtml(m, i)).join("");
  fitPosts();
  if (scroll) log.scrollTop = log.scrollHeight;
}

/** Vẽ lại 1 tin nhắn (nếu cuộc trò chuyện đó vẫn đang mở) */
function rerenderMsg(chatId, idx) {
  if (chatId !== activeId) return;
  const el = $("ai-log")?.querySelector(`.ai-msg[data-idx="${idx}"]`);
  const m = active()?.messages[idx];
  if (!el || !m) return;
  el.outerHTML = msgHtml(m, idx);
  $("ai-log").querySelectorAll(`.ai-msg[data-idx="${idx}"] .ai-post-edit`).forEach(fitTa);
}

function renderQuick(show) {
  const q = $("ai-quick");
  if (!q) return;
  q.innerHTML = show ? QUICK.map((x, i) => `<button type="button" data-quick="${i}" class="${x.fill ? "fb" : ""}"><i class="${x.icon}"></i> ${e(x.text)}</button>`).join("") : "";
}

function renderBadges() {
  if (!conf) return;
  const pc = conf[conf.primary];
  $("ai-model-badge").textContent = `${PROV_NAMES[conf.primary]} · ${modelName(pc.model) || "chưa chọn model"}`;
  const mb = $("ai-mask-badge");
  mb.innerHTML = conf.mask_customers ? `<i class="fa-solid fa-user-shield"></i> Ẩn tên khách` : "";
  // % số dư còn lại của từng bên (★ = bên chính)
  $("ai-bal-badges").innerHTML = PROVS
    .filter((p) => conf[p].has_key || conf[p].env_key)
    .map((p) => {
      const x = conf[p];
      const pct = x.remaining_pct;
      const cls = pct == null ? "" : pct < 15 ? "low" : pct < 40 ? "mid" : "ok";
      const tip = pct == null ? "Chưa nhập số dư trong Cài đặt AI" : `Còn ~${fmtUsd(x.remaining_usd)} / ${fmtUsd(x.balance_usd)} (đã dùng ${fmtUsd(x.spent_usd)})`;
      return `<span class="ai-balchip ${cls}" title="${e(tip)}">${PROV_NAMES[p]}${p === conf.primary ? " ★" : ""} ${pct == null ? "—" : pct + "%"}</span>`;
    })
    .join("");
}

// Cập nhật riêng tin nhắn cuối khi đang stream (không vẽ lại cả trang)
let raf = 0;
function patchLast() {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    const log = $("ai-log");
    const c = active();
    if (!log || !c) return;
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    const last = log.lastElementChild;
    const i = c.messages.length - 1;
    const html = msgHtml(c.messages[i], i);
    if (last && last.classList.contains("bot")) last.outerHTML = html;
    else log.insertAdjacentHTML("beforeend", html);
    log.lastElementChild?.querySelectorAll(".ai-post-edit").forEach(fitTa);
    if (nearBottom) log.scrollTop = log.scrollHeight;
  });
}

// ---------- Ảnh gửi kèm ----------
let attach = []; // { key, url (xem trước), name (trên máy chủ), status: up|ok|err, err, job }
let attKey = 0;

/** Thu nhỏ (cạnh dài tối đa 2048px) + đổi sang JPEG. Bỏ luôn thông tin trong ảnh (GPS...) */
async function toJpeg(file, max = 2048, quality = 0.9) {
  let bmp;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error("Không đọc được ảnh này (định dạng không hỗ trợ).");
  }
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * s));
  const h = Math.max(1, Math.round(bmp.height * s));
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const g = cv.getContext("2d");
  g.fillStyle = "#fff"; // ảnh PNG nền trong suốt -> nền trắng
  g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = "high";
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  return new Promise((ok, bad) => cv.toBlob((b) => (b ? ok(b) : bad(new Error("Không chuyển được ảnh."))), "image/jpeg", quality));
}
const isImage = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name || "");
/** Thu nhỏ + tải 1 ảnh lên máy chủ -> tên ảnh */
const uploadOne = async (file) => (await uploadAiImages([await toJpeg(file)]))[0];

function renderAttach() {
  const box = $("ai-attach-list");
  if (!box) return;
  box.innerHTML =
    attach
      .map(
        (a) => `<div class="ai-att ${a.status}" title="${e(a.err || "")}">
          <img src="${a.url}" alt="" data-zoom />
          ${a.status === "up" ? `<span class="ai-att-st"><i class="fa-solid fa-spinner fa-spin"></i></span>` : ""}
          ${a.status === "err" ? `<span class="ai-att-st err"><i class="fa-solid fa-triangle-exclamation"></i></span>` : ""}
          <button type="button" class="ai-att-x" data-att-x="${a.key}" title="Bỏ ảnh này"><i class="fa-solid fa-xmark"></i></button>
        </div>`,
      )
      .join("") +
    (attach.length
      ? `<span class="ai-att-note">${attach.length}/${MAX_IMGS} ảnh · AI xem ảnh và đăng kèm bài Facebook${
          attach.some((a) => a.status === "err") ? ` · <b>ảnh lỗi (dấu !) sẽ bị bỏ qua</b>` : ""
        }</span>`
      : "");
}

function addFiles(files) {
  const list = [...(files || [])].filter(isImage);
  if (!list.length) return;
  const room = MAX_IMGS - attach.length;
  if (room <= 0) return showCustomAlert(`Mỗi câu hỏi gửi kèm tối đa ${MAX_IMGS} ảnh.`, "warning");
  if (list.length > room) showCustomAlert(`Chỉ thêm ${room} ảnh đầu (tối đa ${MAX_IMGS} ảnh).`, "warning");
  for (const f of list.slice(0, room)) {
    const a = { key: ++attKey, url: URL.createObjectURL(f), name: null, status: "up", err: "" };
    a.job = uploadOne(f)
      .then((name) => {
        a.name = name;
        a.status = "ok";
      })
      .catch((err) => {
        a.status = "err";
        a.err = err.message;
      })
      .finally(renderAttach);
    attach.push(a);
  }
  renderAttach();
}

function removeAttach(key) {
  const a = attach.find((x) => x.key === key);
  if (!a) return;
  attach = attach.filter((x) => x !== a);
  URL.revokeObjectURL(a.url);
  a.job.then(() => a.name && deleteAiImages([a.name]).catch(() => {})); // xóa luôn trên máy chủ
  renderAttach();
}

function clearAttach() {
  attach.forEach((a) => URL.revokeObjectURL(a.url));
  attach = [];
  renderAttach();
}

// ---------- Gửi ----------
function setBusy(on) {
  $("ai-send").hidden = on;
  $("ai-stop").hidden = !on;
}

async function send(text) {
  text = String(text || "").trim();
  if (busy || waiting) return;
  if (!text && !attach.length) return;
  // Chờ ảnh tải lên xong
  if (attach.some((a) => a.status === "up")) {
    waiting = true;
    $("ai-send").disabled = true;
    try {
      await Promise.all(attach.map((a) => a.job));
    } finally {
      waiting = false;
      $("ai-send").disabled = false;
    }
  }
  const names = attach.filter((a) => a.status === "ok").map((a) => a.name);
  if (!text && !names.length) return showCustomAlert("Ảnh tải lên bị lỗi, hãy chọn lại ảnh.", "error");
  if (!text) text = "Viết bài đăng Facebook cho sản phẩm trong ảnh.";
  clearAttach();

  let c = active();
  if (!c) {
    c = { id: `c${Date.now().toString(36)}`, title: text.slice(0, 60), messages: [], updated: Date.now() };
    chats.unshift(c);
    activeId = c.id;
  }
  c.messages.push({ role: "user", content: text, ...(names.length ? { images: names } : {}) });
  const bot = { role: "assistant", content: "", tools: [], notes: [], pending: true };
  c.messages.push(bot);
  c.updated = Date.now();
  saveChats();
  renderSide();
  renderLog();
  $("ai-input").value = "";
  autoGrow();

  // Gửi lịch sử dạng chữ + tên ảnh gửi kèm (bỏ câu trả lời lỗi / rỗng)
  const history = [];
  for (const m of c.messages.slice(0, -1)) {
    if (m.role === "assistant" && !m.content) {
      if (history.length && history[history.length - 1].role === "user") history.pop();
      continue;
    }
    history.push({ role: m.role, content: m.content, ...(m.images?.length ? { images: m.images } : {}) });
  }

  busy = new AbortController();
  setBusy(true);
  try {
    await streamChat(
      history,
      (ev) => {
        if (ev.t === "text") bot.content += ev.d;
        else if (ev.t === "tool") {
          bot.tools.forEach((t) => (t.done = true));
          bot.tools.push({ label: ev.label });
        } else if (ev.t === "note" || ev.t === "switch") bot.notes.push(ev.d);
        else if (ev.t === "reset") {
          // Bên trước lỗi giữa chừng: bỏ phần trả lời dở, bên kia trả lời lại từ đầu
          bot.content = "";
          bot.tools = [];
        } else if (ev.t === "error") bot.error = ev.msg;
        else if (ev.t === "done") {
          bot.usage = ev.usage;
          bot.model = ev.model;
          bot.provider = ev.provider;
          bot.cost = ev.cost;
          if (conf?.[ev.provider] && ev.remaining_pct != null) {
            conf[ev.provider].remaining_pct = ev.remaining_pct;
            renderBadges();
          }
        }
        if (ev.t === "text" && bot.tools.length) bot.tools.forEach((t) => (t.done = true));
        patchLast();
      },
      busy.signal,
    );
  } catch (err) {
    if (err.name === "AbortError") bot.notes.push("Đã dừng.");
    else bot.error = err.message;
  } finally {
    busy = null;
    bot.pending = false;
    bot.tools.forEach((t) => (t.done = true));
    if (!bot.content && !bot.error && !bot.notes.length) bot.error = "Không nhận được trả lời.";
    c.updated = Date.now();
    saveChats();
    setBusy(false);
    // Bỏ lượt vẽ tin cuối đang chờ (patchLast): nếu chạy sau renderLog sẽ vẽ đè thẻ bài đăng chưa chỉnh chiều cao
    cancelAnimationFrame(raf);
    raf = 0;
    renderLog(false);
    const log = $("ai-log");
    if (log) log.scrollTop = log.scrollHeight;
    $("ai-input")?.focus();
  }
}

function autoGrow() {
  const t = $("ai-input");
  if (!t) return;
  t.style.height = "auto";
  t.style.height = Math.min(t.scrollHeight, 180) + "px";
}

// ---------- Bài đăng: sao chép / thêm ảnh / đăng Fanpage ----------
let postTarget = null; // { chatId, idx, pi } khi bấm "Thêm ảnh"
let saveTimer = 0;
const saveSoon = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveChats, 400);
};

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      await copyNative(text);
      return true;
    } catch {
      return false;
    }
  }
}

async function addPostImages(files) {
  const t = postTarget;
  postTarget = null;
  const c = chats.find((x) => x.id === t?.chatId);
  const m = c?.messages[t.idx];
  const st = m?.posts?.[t.pi];
  if (!st) return;
  const list = [...(files || [])].filter(isImage);
  if (!list.length) return;
  const room = MAX_IMGS - st.imgs.filter((x) => x.on).length;
  if (room <= 0) return showCustomAlert(`Facebook: mỗi bài tối đa ${MAX_IMGS} ảnh. Bấm vào ảnh để bỏ bớt trước.`, "warning");
  st.uploading = true;
  rerenderMsg(t.chatId, t.idx);
  let failed = 0;
  for (const f of list.slice(0, room)) {
    try {
      st.imgs.push({ name: await uploadOne(f), on: true });
    } catch {
      failed++;
    }
  }
  st.uploading = false;
  c.updated = Date.now();
  saveChats();
  rerenderMsg(t.chatId, t.idx);
  if (failed) showCustomAlert(`${failed} ảnh không tải lên được (định dạng không hỗ trợ hoặc mất kết nối).`, "error");
  else if (list.length > room) showCustomAlert(`Chỉ thêm ${room} ảnh (tối đa ${MAX_IMGS} ảnh mỗi bài).`, "warning");
}

async function loadFb() {
  try {
    fbConf = await getFb();
  } catch {
    fbConf = null;
  }
  const dot = $("ai-fb-dot");
  if (dot) dot.hidden = !fbConf?.connected;
  const b = $("ai-fb-btn");
  if (b) b.title = fbConf?.connected ? `Đang kết nối Fanpage: ${fbConf.page_name}. Bấm để đổi trang / sửa mẫu bài đăng` : "Kết nối Fanpage để đăng bài, sửa mẫu bài đăng Facebook";
  return fbConf;
}

async function publish(chatId, idx, pi) {
  const c = chats.find((x) => x.id === chatId);
  const m = c?.messages[idx];
  const st = m?.posts?.[pi];
  if (!st || st.busy) return;
  const text = postText(m, pi);
  if (!text) return showCustomAlert("Bài đăng đang trống.", "warning");
  const names = st.imgs.filter((x) => x.on).map((x) => x.name);
  if (names.length > MAX_IMGS) return showCustomAlert(`Facebook: mỗi bài tối đa ${MAX_IMGS} ảnh. Bấm vào ảnh để bỏ bớt.`, "warning");
  const f = await loadFb();
  if (!f) return showCustomAlert(STALE_MSG, "error");
  if (!f.connected) {
    showCustomAlert("Chưa kết nối Fanpage. Nhập thông tin kết nối rồi bấm Đăng lại.", "warning");
    return openFb();
  }
  const ok = await showConfirm({
    title: st.posted ? "Đăng lại bài này?" : "Đăng lên Fanpage?",
    message: `${st.posted ? `Bài này đã đăng lúc ${fmtTime(st.posted.at)}, đăng thêm sẽ thành 2 bài. ` : ""}Đăng lên trang "${f.page_name}" ${
      names.length ? `kèm ${names.length} ảnh` : "không kèm ảnh"
    }. Bài hiện công khai ngay.`,
    confirmText: st.posted ? "Đăng lại" : "Đăng bài",
    type: st.posted ? "warning" : "info",
  });
  if (!ok) return;
  st.busy = true;
  rerenderMsg(chatId, idx);
  try {
    const r = await postFb(text, names);
    st.posted = { id: r.id, url: r.url, page: r.page_name || f.page_name, at: Date.now() };
    showCustomAlert(`Đã đăng lên Fanpage ${st.posted.page}`, "success", "Đăng bài thành công");
  } catch (err) {
    showCustomAlert(err.message, "error", "Không đăng được");
  } finally {
    st.busy = false;
    c.updated = Date.now();
    saveChats();
    rerenderMsg(chatId, idx);
  }
}

// ---------- Hộp Fanpage + mẫu bài đăng ----------
function setFbMsg(id, text, ok) {
  const el = $(id);
  el.textContent = text;
  el.className = `ai-set-msg ${text ? (ok ? "ok" : "bad") : ""}`;
}

function fillFb(keepTemplate = false) {
  const f = fbConf || {};
  const st = $("ai-fb-state");
  st.textContent = f.connected ? "Đã kết nối" : "Chưa kết nối";
  st.className = `ai-fb-state ${f.connected ? "on" : ""}`;
  $("ai-fb-conn").hidden = !f.connected;
  $("ai-fb-page").textContent = f.page_name || "";
  $("ai-fb-conn-sub").textContent = f.connected
    ? `ID ${f.page_id}${f.connected_at ? ` · kết nối lúc ${fmtTime(Date.parse(f.connected_at))}` : ""}${f.long_lived ? "" : " · mã ngắn hạn, chỉ dùng được vài giờ"}`
    : "";
  $("ai-fb-appid").value = f.app_id || "";
  $("ai-fb-secret").value = "";
  $("ai-fb-secret-hint").textContent = f.has_secret ? "Đã lưu. Để trống nếu không đổi." : "";
  $("ai-fb-token").value = "";
  $("ai-fb-choose").hidden = true;
  $("ai-fb-connect").innerHTML = f.connected ? `<i class="fa-solid fa-rotate"></i> Kết nối lại / đổi trang` : `<i class="fa-solid fa-link"></i> Kết nối`;
  if (!keepTemplate) {
    tplDraft = { main: f.template || "", extras: (f.extra_templates || []).map((t) => ({ ...t })), use: f.use || "main", cur: "main" };
    renderTpl();
  }
}

// Bản nháp các mẫu trong hộp: đổi qua lại không mất chữ đang sửa, bấm Lưu mới ghi
let tplDraft = { main: "", extras: [], use: "main", cur: "main" };
const curExtra = () => tplDraft.extras.find((t) => t.id === tplDraft.cur);

function keepTpl() {
  const x = curExtra();
  if (x) {
    x.text = $("ai-fb-template").value;
    x.name = $("ai-fb-tpl-name").value.trim();
  } else tplDraft.main = $("ai-fb-template").value;
  tplDraft.use = $("ai-fb-tpl-use").value || "main";
}

function renderTpl() {
  const x = curExtra();
  const options = [{ id: "main", name: "Mẫu chính" }, ...tplDraft.extras];
  const html = (list, sel) =>
    list.map((t) => `<option value="${e(t.id)}" ${t.id === sel ? "selected" : ""}>${e(t.name || "(chưa đặt tên)")}</option>`).join("");
  $("ai-fb-tpl-list").innerHTML = html(options, tplDraft.cur);
  $("ai-fb-tpl-use").innerHTML = html([...options, { id: "auto", name: "AI tự chọn mẫu hợp nhất với bài" }, { id: "random", name: "Đổi ngẫu nhiên giữa các mẫu (mỗi cuộc trò chuyện mới)" }], tplDraft.use);
  $("ai-fb-template").value = x ? x.text : tplDraft.main;
  $("ai-fb-tpl-name").value = x ? x.name : "";
  $("ai-fb-tpl-name-wrap").hidden = !x;
  $("ai-fb-tpl-del").hidden = !x;
  $("ai-fb-tpl-reset").hidden = !!x;
}

async function openFb() {
  await loadFb();
  if (!fbConf) return showCustomAlert(STALE_MSG, "error");
  fillFb();
  setFbMsg("ai-fb-msg", "");
  setFbMsg("ai-fb-tpl-msg", "");
  $("ai-fb").classList.add("show");
  setTimeout(() => (!fbConf.connected ? $(fbConf.app_id ? "ai-fb-token" : "ai-fb-appid").focus() : null), 60);
}
const closeFb = () => $("ai-fb")?.classList.remove("show");

function afterConnected(r) {
  fbConf = { ...fbConf, ...r };
  loadFb(); // cập nhật chấm xanh ở nút Fanpage
  fillFb(true);
  setFbMsg("ai-fb-msg", r.warning || `Đã kết nối Fanpage "${r.page_name}" ✓`, !r.warning);
}

async function doConnect() {
  const btn = $("ai-fb-connect");
  btn.disabled = true;
  setFbMsg("ai-fb-msg", "Đang kết nối Facebook...", true);
  try {
    const r = await connectFb({ app_id: $("ai-fb-appid").value.trim(), app_secret: $("ai-fb-secret").value.trim(), token: $("ai-fb-token").value.trim() });
    if (r.choose) {
      $("ai-fb-pages").innerHTML = r.choose.map((p) => `<option value="${e(p.id)}">${e(p.name)}</option>`).join("");
      $("ai-fb-choose").hidden = false;
      setFbMsg("ai-fb-msg", `Tìm thấy ${r.choose.length} Fanpage, chọn trang để đăng bài.`, true);
      return;
    }
    afterConnected(r);
  } catch (err) {
    setFbMsg("ai-fb-msg", err.message, false);
  } finally {
    btn.disabled = false;
  }
}

function bindFbEvents() {
  const modal = $("ai-fb");
  modal.addEventListener("click", (ev) => {
    if (ev.target === modal || ev.target.closest("[data-fb-close]")) closeFb();
  });
  modal.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") closeFb();
    if (ev.key === "Enter" && ev.target.tagName === "INPUT") doConnect();
  });
  $("ai-fb-connect").addEventListener("click", doConnect);
  $("ai-fb-pick").addEventListener("click", async () => {
    try {
      afterConnected(await selectFbPage($("ai-fb-pages").value));
    } catch (err) {
      setFbMsg("ai-fb-msg", err.message, false);
    }
  });
  $("ai-fb-disconnect").addEventListener("click", async () => {
    const ok = await showConfirm({
      title: "Ngắt kết nối Fanpage?",
      message: "Phần mềm xóa mã Fanpage đã lưu, không đăng bài được nữa cho tới khi kết nối lại.",
      confirmText: "Ngắt kết nối",
      type: "danger",
    });
    if (!ok) return;
    try {
      fbConf = { ...fbConf, ...(await disconnectFb()) };
      loadFb();
      fillFb(true);
      setFbMsg("ai-fb-msg", "Đã ngắt kết nối.", true);
    } catch (err) {
      setFbMsg("ai-fb-msg", err.message, false);
    }
  });
  $("ai-fb-tpl-save").addEventListener("click", async () => {
    try {
      keepTpl();
      // Danh sách mẫu trước (có kiểm tra tên / nội dung), mẫu chính sau
      await saveFbTemplates(tplDraft.extras, tplDraft.use);
      fbConf = { ...fbConf, ...(await saveFbTemplate(tplDraft.main)) };
      tplDraft.main = fbConf.template;
      renderTpl();
      setFbMsg("ai-fb-tpl-msg", "Đã lưu. Từ câu hỏi sau AI viết theo lựa chọn này.", true);
    } catch (err) {
      setFbMsg("ai-fb-tpl-msg", err.message, false);
    }
  });
  $("ai-fb-tpl-list").addEventListener("change", (ev) => {
    const next = ev.target.value;
    keepTpl();
    tplDraft.cur = next;
    renderTpl();
  });
  $("ai-fb-tpl-add").addEventListener("click", () => {
    keepTpl();
    if (tplDraft.extras.length >= 20) return setFbMsg("ai-fb-tpl-msg", "Tối đa 20 mẫu thêm.", false);
    const id = "m" + Date.now().toString(36);
    tplDraft.extras.push({ id, name: `Mẫu ${tplDraft.extras.length + 2}`, text: "" });
    tplDraft.cur = id;
    renderTpl();
    setFbMsg("ai-fb-tpl-msg", "Dán bài mẫu mới vào ô trên rồi bấm Lưu mẫu.", true);
    $("ai-fb-template").focus();
  });
  $("ai-fb-tpl-del").addEventListener("click", async () => {
    const x = curExtra();
    if (!x) return;
    const ok = await showConfirm({ title: "Xóa mẫu này?", message: `Xóa "${x.name}". Bấm Lưu mẫu để áp dụng.`, confirmText: "Xóa", type: "danger" });
    if (!ok) return;
    keepTpl();
    tplDraft.extras = tplDraft.extras.filter((t) => t.id !== x.id);
    if (tplDraft.use === x.id) tplDraft.use = "main";
    tplDraft.cur = "main";
    renderTpl();
    setFbMsg("ai-fb-tpl-msg", "Đã xóa. Bấm Lưu mẫu để áp dụng.", true);
  });
  $("ai-fb-tpl-reset").addEventListener("click", () => {
    $("ai-fb-template").value = fbConf?.default_template || "";
    setFbMsg("ai-fb-tpl-msg", "Đã đưa về mẫu gốc. Bấm Lưu mẫu để áp dụng.", true);
  });
}

// ---------- Cài đặt ----------
async function loadConf() {
  try {
    conf = await getAiConfig();
    // Server cũ (chưa khởi động lại sau khi cập nhật) trả cấu hình kiểu cũ, không có mục claude/openai
    staleServer = !conf?.claude || !conf?.openai || !conf?.gemini;
    if (staleServer) conf = null;
  } catch {
    conf = null;
  }
  renderBadges();
}

const box = (p) => document.querySelector(`#ai-settings [data-prov="${p}"]`);
const fld = (p, f) => box(p).querySelector(`[data-f="${f}"]`);
let draftPrimary = "claude";

function setPrimaryUi(p) {
  draftPrimary = p;
  document.querySelectorAll("#ai-primary [data-primary]").forEach((b) => b.classList.toggle("active", b.dataset.primary === p));
  for (const x of PROVS) {
    box(x).classList.toggle("main", x === p);
    box(x).querySelector(".ai-prov-main").hidden = x !== p;
  }
}

function balHtml(pc) {
  if (pc.remaining_pct == null)
    return `<span class="muted">Nhập số dư để theo dõi % còn lại${pc.spent_usd ? ` · đã dùng ${fmtUsd(pc.spent_usd)}` : ""}</span>`;
  const pct = pc.remaining_pct;
  const cls = pct < 15 ? "low" : pct < 40 ? "mid" : "ok";
  return `<div class="ai-bar ${cls}"><div style="width:${Math.min(pct, 100)}%"></div></div>
    <span>Còn <b>${pct}%</b> (~${fmtUsd(pc.remaining_usd)} / ${fmtUsd(pc.balance_usd)}) · đã dùng ${fmtUsd(pc.spent_usd)}</span>`;
}

function setModels(prov, list, current) {
  const sel = fld(prov, "model");
  const ids = [...new Set([current, ...list].filter(Boolean))];
  sel.innerHTML = ids.length
    ? ids.map((id) => `<option value="${e(id)}">${e(id)}</option>`).join("")
    : `<option value="">— Lưu key rồi bấm "tải danh sách" —</option>`;
  sel.value = current || ids[0] || "";
}

function setMsgIn(p, text, ok) {
  const el = box(p).querySelector("[data-msg]");
  el.textContent = text;
  el.className = `ai-set-msg ${text ? (ok ? "ok" : "bad") : ""}`;
}

// Đổ dữ liệu vào hộp cài đặt (keepModels: giữ danh sách model OpenAI đang hiện)
function fillSettings(keepModels = false) {
  if (!conf) return;
  const kept = {};
  for (const x of ["openai", "gemini"]) kept[x] = keepModels ? [...fld(x, "model").options].map((o) => o.value).filter(Boolean) : [];
  setPrimaryUi(conf.primary);
  $("ai-failover").checked = conf.failover;
  $("ai-mask").checked = conf.mask_customers;
  for (const p of PROVS) {
    const pc = conf[p];
    fld(p, "api_key").value = "";
    box(p).querySelector("[data-hint]").textContent = pc.has_key
      ? `Đã có key (${pc.key_hint}). Để trống nếu không đổi.`
      : pc.env_key
        ? "Đang dùng key có sẵn trên máy chủ (biến môi trường)."
        : "Chưa có key.";
    fld(p, "balance_usd").value = pc.balance_usd || "";
    box(p).querySelector("[data-bal]").innerHTML = balHtml(pc);
  }
  fld("claude", "model").value = conf.claude.model;
  fld("claude", "effort").value = conf.claude.effort;
  for (const x of ["openai", "gemini"]) {
    setModels(x, kept[x], conf[x].model);
    fld(x, "effort").value = conf[x].effort || "";
    fld(x, "price_in").value = conf[x].price_in || "";
    fld(x, "price_out").value = conf[x].price_out || "";
  }
}

async function openSettings() {
  if (!conf) await loadConf();
  if (!conf) return showCustomAlert(staleServer ? STALE_MSG : "Không đọc được cài đặt AI. Hãy khởi động lại server.", "error");
  fillSettings();
  setMsgIn("claude", "");
  setMsgIn("openai", "");
  setMsgIn("gemini", "");
  $("ai-settings").classList.add("show");
  const pc = conf[conf.primary];
  setTimeout(() => (!pc.has_key && !pc.env_key ? fld(conf.primary, "api_key").focus() : null), 60);
  if (conf.openai.has_key) loadModels("openai", true);
  if (conf.gemini.has_key) loadModels("gemini", true);
}
const closeSettings = () => $("ai-settings")?.classList.remove("show");

function collect(extra = {}) {
  const body = { primary: draftPrimary, failover: $("ai-failover").checked, mask_customers: $("ai-mask").checked };
  for (const p of PROVS) {
    const x = { model: fld(p, "model").value, balance_usd: Number(fld(p, "balance_usd").value) || 0 };
    const key = fld(p, "api_key").value.trim();
    if (key) x.api_key = key;
    x.effort = fld(p, "effort").value;
    if (p !== "claude") {
      x.price_in = Number(fld(p, "price_in").value) || 0;
      x.price_out = Number(fld(p, "price_out").value) || 0;
    }
    body[p] = { ...x, ...(extra[p] || {}) };
  }
  return body;
}

async function saveSettings(extra) {
  conf = await saveAiConfig(collect(extra));
  renderBadges();
  fillSettings(true);
  return conf;
}

async function loadModels(prov, silent) {
  const btn = box(prov).querySelector("[data-load-models]");
  btn.disabled = true;
  try {
    const { models } = await (prov === "gemini" ? getGeminiModels() : getOpenAiModels());
    setModels(prov, models, fld(prov, "model").value || conf[prov].model);
    if (!silent) setMsgIn(prov, `Đã tải ${models.length} model. Chọn model rồi bấm Lưu.`, true);
  } catch (err) {
    if (!silent) setMsgIn(prov, err.message, false);
  } finally {
    btn.disabled = false;
  }
}

// ---------- Sự kiện ----------
const zoom = (src) => {
  $("ai-lightbox-img").src = src;
  $("ai-lightbox").hidden = false;
};

function bindEvents() {
  $("ai-new").addEventListener("click", () => {
    if (busy) return;
    activeId = null;
    renderSide();
    renderLog();
    $("ai-input").focus();
  });
  $("ai-chats").addEventListener("click", async (ev) => {
    const del = ev.target.closest("[data-del]");
    if (del) {
      ev.stopPropagation();
      const ok = await showConfirm({ title: "Xóa cuộc trò chuyện?", message: "Không khôi phục được (ảnh gửi kèm cũng bị xóa khỏi máy chủ).", confirmText: "Xóa", type: "danger" });
      if (!ok) return;
      dropImages(chats.filter((c) => c.id === del.dataset.del));
      chats = chats.filter((c) => c.id !== del.dataset.del);
      if (activeId === del.dataset.del) activeId = null;
      saveChats();
      renderSide();
      renderLog();
      return;
    }
    const item = ev.target.closest("[data-id]");
    if (item && !busy) {
      activeId = item.dataset.id;
      renderSide();
      renderLog();
    }
  });
  $("ai-quick").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-quick]");
    if (!b) return;
    const q = QUICK[Number(b.dataset.quick)];
    if (!q.fill) return send(q.text);
    // Viết bài Facebook: điền sẵn câu mở đầu để gõ tiếp cấu hình / giá, có thể kèm ảnh
    const input = $("ai-input");
    input.value = q.fill;
    autoGrow();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });

  const log = $("ai-log");
  // Ảnh không còn trên máy chủ: hiện ô xám thay vì ảnh vỡ
  log.addEventListener("error", (ev) => ev.target.tagName === "IMG" && ev.target.classList.add("gone"), true);
  log.addEventListener("click", async (ev) => {
    if (ev.target.closest("[data-open-settings]")) return openSettings();
    const z = ev.target.closest("[data-zoom]");
    if (z) return zoom(z.src);
    const msgEl = ev.target.closest(".ai-msg");
    const idx = Number(msgEl?.dataset.idx);
    const c = active();
    const m = c?.messages[idx];
    if (!m) return;
    const cp = ev.target.closest("[data-copy]");
    if (cp) {
      if (m.content && (await copyText(m.content))) {
        cp.textContent = "Đã chép";
        setTimeout(() => (cp.textContent = "Sao chép"), 1200);
      }
      return;
    }
    const pi = Number(ev.target.closest(".ai-post")?.dataset.pi);
    const st = m.posts?.[pi];
    if (!st) return;
    const img = ev.target.closest("[data-pimg]");
    if (img) {
      const x = st.imgs[Number(img.dataset.pimg)];
      if (!x) return;
      if (!x.on && st.imgs.filter((y) => y.on).length >= MAX_IMGS) return showCustomAlert(`Facebook: mỗi bài tối đa ${MAX_IMGS} ảnh.`, "warning");
      x.on = !x.on;
      saveChats();
      return rerenderMsg(c.id, idx);
    }
    if (ev.target.closest("[data-padd]")) {
      postTarget = { chatId: c.id, idx, pi };
      return $("ai-post-file").click();
    }
    const pc = ev.target.closest("[data-pcopy]");
    if (pc) {
      if (await copyText(postText(m, pi))) {
        pc.innerHTML = `<i class="fa-solid fa-check"></i> Đã chép`;
        setTimeout(() => (pc.innerHTML = `<i class="fa-regular fa-copy"></i> Sao chép bài`), 1400);
      }
      return;
    }
    if (ev.target.closest("[data-pfb]")) return publish(c.id, idx, pi);
  });
  // Sửa chữ bài đăng: lưu lại (bản đã sửa được dùng khi sao chép / đăng)
  log.addEventListener("input", (ev) => {
    const t = ev.target.closest?.("[data-pedit]");
    if (!t) return;
    const m = active()?.messages[Number(t.closest(".ai-msg")?.dataset.idx)];
    const st = m?.posts?.[Number(t.closest(".ai-post")?.dataset.pi)];
    if (!st) return;
    st.text = t.value;
    fitTa(t);
    saveSoon();
  });
  $("ai-post-file").addEventListener("change", (ev) => {
    addPostImages(ev.target.files);
    ev.target.value = "";
  });
  // Đổi cỡ cửa sổ: chữ xuống dòng khác đi -> chỉnh lại chiều cao ô sửa bài
  let rz = 0;
  window.addEventListener("resize", () => {
    cancelAnimationFrame(rz);
    rz = requestAnimationFrame(fitPosts);
  });

  const input = $("ai-input");
  input.addEventListener("input", autoGrow);
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      send(input.value);
    }
  });
  // Dán ảnh (Ctrl+V) vào ô nhập
  input.addEventListener("paste", (ev) => {
    const files = [...(ev.clipboardData?.files || [])].filter(isImage);
    if (!files.length) return;
    if (!ev.clipboardData.getData("text/plain")) ev.preventDefault();
    addFiles(files);
  });
  $("ai-send").addEventListener("click", () => send(input.value));
  $("ai-stop").addEventListener("click", () => busy?.abort());

  // Ảnh gửi kèm: nút chọn ảnh, kéo thả vào khung chat
  $("ai-attach").addEventListener("click", () => $("ai-file").click());
  $("ai-file").addEventListener("change", (ev) => {
    addFiles(ev.target.files);
    ev.target.value = "";
  });
  $("ai-attach-list").addEventListener("click", (ev) => {
    const x = ev.target.closest("[data-att-x]");
    if (x) return removeAttach(Number(x.dataset.attX));
    const z = ev.target.closest("[data-zoom]");
    if (z) zoom(z.src);
  });
  const main = document.querySelector(".ai-main");
  const hasFiles = (ev) => [...(ev.dataTransfer?.types || [])].includes("Files");
  main.addEventListener("dragover", (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    main.classList.add("drop");
  });
  main.addEventListener("dragleave", (ev) => {
    if (!main.contains(ev.relatedTarget)) main.classList.remove("drop");
  });
  main.addEventListener("drop", (ev) => {
    main.classList.remove("drop");
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    addFiles(ev.dataTransfer.files);
  });

  // Xem ảnh lớn
  $("ai-lightbox").addEventListener("click", () => ($("ai-lightbox").hidden = true));
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !$("ai-lightbox").hidden) $("ai-lightbox").hidden = true;
  });

  // Fanpage
  $("ai-fb-btn").addEventListener("click", openFb);
  bindFbEvents();

  // Cài đặt
  $("ai-settings-btn").addEventListener("click", openSettings);
  const modal = $("ai-settings");
  modal.addEventListener("click", async (ev) => {
    if (ev.target === modal || ev.target.closest("[data-ai-close]")) return closeSettings();
    const pb = ev.target.closest("[data-primary]");
    if (pb) return setPrimaryUi(pb.dataset.primary);
    const prov = ev.target.closest("[data-prov]")?.dataset.prov;
    if (ev.target.closest("[data-load-models]") && prov) {
      ev.preventDefault();
      // Đang gõ key mới thì lưu trước rồi mới tải danh sách
      if (fld(prov, "api_key").value.trim()) {
        try {
          await saveSettings();
        } catch (err) {
          return setMsgIn(prov, err.message, false);
        }
      }
      return loadModels(prov, false);
    }
    const tb = ev.target.closest("[data-test]");
    if (tb && prov) {
      tb.disabled = true;
      setMsgIn(prov, "Đang thử kết nối...", true);
      try {
        await saveSettings();
        const r = await testAi(prov);
        setMsgIn(prov, `Kết nối tốt ✓ (${modelName(r.model)} trả lời: "${r.reply}")${r.note ? ` · ${r.note}` : ""}`, true);
        renderLog(false);
      } catch (err) {
        setMsgIn(prov, err.message, false);
      } finally {
        tb.disabled = false;
      }
      return;
    }
    if (ev.target.closest("[data-clear-key]") && prov) {
      if (!conf?.[prov]?.has_key) return setMsgIn(prov, "Chưa có key để xóa.", false);
      const ok = await showConfirm({
        title: `Xóa API key ${PROV_NAMES[prov]}?`,
        message: "Bên này sẽ ngừng hoạt động cho tới khi nhập key mới.",
        confirmText: "Xóa key",
        type: "danger",
      });
      if (!ok) return;
      try {
        await saveSettings({ [prov]: { api_key: "" } });
        setMsgIn(prov, "Đã xóa key.", true);
        renderLog(false);
      } catch (err) {
        setMsgIn(prov, err.message, false);
      }
    }
  });
  modal.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") closeSettings();
    if (ev.key === "Enter" && ev.target.tagName === "INPUT") $("ai-save").click();
  });
  $("ai-save").addEventListener("click", async () => {
    try {
      await saveSettings();
      showCustomAlert("Đã lưu cài đặt AI", "success");
      closeSettings();
      renderLog(false);
    } catch (err) {
      setMsgIn(draftPrimary, err.message, false);
    }
  });
}

// ---------- Khởi tạo ----------
export async function loadAiHTML() {
  const box = $("page-ai");
  if (!box) return;
  try {
    box.innerHTML = await (await fetch("./components/ai.html")).text();
  } catch (err) {
    console.error(err);
    return;
  }
  loadChats();
  activeId = chats[0]?.id || null;
  bindEvents();
  renderSide();
  renderLog();
}

export async function refreshAiPage() {
  await loadConf();
  loadFb();
  if (!busy) renderLog(false);
  setTimeout(() => {
    fitPosts();
    $("ai-input")?.focus();
  }, 50);
}
