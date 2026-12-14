// TIN TỨC & PHÂN TÍCH: phân tích link (video YouTube / bài viết), bản tin thị trường, so giá shop khác.
// Máy chủ đọc nội dung trên mạng bằng Agent-Reach, AI (key của Trợ lý AI) phân tích, kết quả lưu vào lịch sử (database).
import { getNewsStatus, getNewsHistory, getNewsItem, deleteNewsItem, runNews } from "./api/news.js";
import { fetchProducts } from "./api/products.js";
import { escapeHtml, fmtMoney } from "./utils/utils.js";
import { md } from "./utils/markdown.js";
import { showConfirm, showCustomAlert } from "./alert.js";

const e = escapeHtml;
const $ = (id) => document.getElementById(id);

const KINDS = {
  link: { name: "Phân tích link", icon: "fa-link" },
  brief: { name: "Bản tin thị trường", icon: "fa-newspaper" },
  price: { name: "So giá shop khác", icon: "fa-scale-balanced" },
};
const MODE_NAMES = { summary: "Tóm tắt", outline: "Ý chính theo trình tự", review: "Ưu / nhược điểm", factcheck: "Kiểm chứng", business: "Góc nhìn kinh doanh" };
const SRC_NAMES = { youtube: "YouTube", reddit: "Reddit" };
const PROV = { claude: "Claude", openai: "OpenAI", gemini: "Gemini" };
const MODEL_NAMES = { "claude-opus-5-5": "Opus 5.5", "claude-sonnet-5-5": "Sonnet 5.5", "claude-haiku-5-5": "Haiku 5.5" };
const modelName = (m) => MODEL_NAMES[m] || m || "";
const fmtUsd = (v) => (v >= 1 ? `$${v.toFixed(2)}` : v >= 0.01 ? `$${v.toFixed(3)}` : `$${(v || 0).toFixed(4)}`);
const fmtTok = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n || 0)) + " token";

const DEFAULT_TOPICS = ["RAM", "SSD", "VGA (card đồ họa)", "CPU", "Mainboard", "Nguồn & Case", "Màn hình", "Laptop", "Gaming gear"];
const SHOPS = [
  { name: "GearVN", domain: "gearvn.com" },
  { name: "Phong Vũ", domain: "phongvu.vn" },
  { name: "Hacom", domain: "hacom.vn" },
  { name: "An Phát", domain: "anphatpc.com.vn" },
  { name: "CellphoneS", domain: "cellphones.com.vn" },
  { name: "Hoàng Hà PC", domain: "hoanghapc.vn" },
  { name: "Memoryzone", domain: "memoryzone.com.vn" },
  { name: "Nguyễn Công PC", domain: "nguyencongpc.vn" },
  { name: "Tin Học Ngôi Sao", domain: "tinhocngoisao.com" },
];

// ---------- Lưu lựa chọn trên máy này ----------
const LS = { tab: "qv_news_tab", topics: "qv_news_topics", shops: "qv_news_shops", sources: "qv_news_sources", range: "qv_news_range" };
function load(key, def) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? def;
  } catch {
    return def;
  }
}
const save = (key, v) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {}
};

let tab = "link";
let topics = { custom: [], on: ["RAM", "SSD", "VGA (card đồ họa)", "CPU"] };
let shops = { custom: [], on: ["GearVN", "Phong Vũ", "Hacom", "An Phát"] };
let sources = ["youtube", "reddit"];

let status = null; // { reach, ai } | { stale: true } | { error }
let history = [];
let histError = "";
let histKind = "";
let histSearch = "";
let current = null; // { id, kind, title, input, turns, has_cost, model, provider, cost_usd, created_at }
let busy = null; // AbortController khi đang phân tích
let products = null;
let picked = null;
let sgIndex = -1;

// ---------- Ngày giờ ----------
const toDate = (s) => (s ? new Date(String(s).includes("T") ? s : String(s).replace(" ", "T")) : null);
const pad = (n) => String(n).padStart(2, "0");
function fmtWhen(s) {
  const d = toDate(s);
  if (!d || isNaN(d)) return "";
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function dayLabel(d) {
  const today = new Date();
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (same(d, today)) return "Hôm nay";
  if (same(d, y)) return "Hôm qua";
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

const fold = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
const shopKnown = (name) => SHOPS.find((s) => s.name === name);
const shopForServer = (name) => {
  const k = shopKnown(name);
  return k ? `${k.name} (${k.domain})` : name;
};
const shopShort = (s) => String(s).replace(/\s*\([^)]*\)\s*$/, "");

// ================== VẼ: thanh trên, form ==================
function renderTabs() {
  document.querySelectorAll("#nw-tabs [data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll(".nw-form").forEach((f) => (f.hidden = f.dataset.form !== tab));
}

function renderStatus() {
  const box = $("nw-status");
  if (!box) return;
  const chips = [];
  if (!status) chips.push(`<span class="nw-chip-st"><i class="fa-solid fa-spinner fa-spin"></i> Đang kiểm tra...</span>`);
  else if (status.stale)
    chips.push(`<span class="nw-chip-st bad" title="Tắt hẳn server (cửa sổ đen node) rồi mở lại"><i class="fa-solid fa-rotate"></i> Server đang chạy bản cũ — hãy khởi động lại server</span>`);
  else if (status.error) chips.push(`<span class="nw-chip-st bad"><i class="fa-solid fa-plug-circle-xmark"></i> ${e(status.error)}</span>`);
  else {
    const r = status.reach || {};
    chips.push(
      r.installed
        ? `<span class="nw-chip-st ok" title="${e(r.path || "")}"><i class="fa-solid fa-circle-check"></i> Agent-Reach ${e(r.version || "")}</span>`
        : `<button type="button" class="nw-chip-st bad" data-act="setup"><i class="fa-solid fa-triangle-exclamation"></i> Chưa cài Agent-Reach</button>`,
    );
    const a = status.ai || {};
    chips.push(
      a.ready
        ? `<span class="nw-chip-st ai" title="Dùng cấu hình của Trợ lý AI"><i class="fa-solid fa-wand-magic-sparkles"></i> ${e(PROV[a.provider] || "")} · ${e(modelName(a.model) || "chưa chọn model")}</span>`
        : `<button type="button" class="nw-chip-st bad" data-act="ai-settings"><i class="fa-solid fa-key"></i> Chưa có API key AI</button>`,
    );
  }
  box.innerHTML = chips.join("");
  $("nw-setup").hidden = !(status?.reach && !status.reach.installed);
}

function chipList(all, on, custom, attr) {
  return all
    .map((name) => {
      const isCustom = custom.includes(name);
      return `<button type="button" data-${attr}="${e(name)}" class="${on.includes(name) ? "on" : ""}">${e(name)}${
        isCustom ? `<i class="fa-solid fa-xmark nw-x" data-remove="${e(name)}" title="Bỏ khỏi danh sách"></i>` : ""
      }</button>`;
    })
    .join("");
}
function renderTopics() {
  const box = $("nw-topics");
  if (box) box.innerHTML = chipList([...DEFAULT_TOPICS, ...topics.custom], topics.on, topics.custom, "topic");
}
function renderShops() {
  const box = $("nw-shops");
  if (box) box.innerHTML = chipList([...SHOPS.map((s) => s.name), ...shops.custom], shops.on, shops.custom, "shop");
}
function renderSources() {
  document.querySelectorAll("#nw-sources [data-src]").forEach((b) => b.classList.toggle("on", sources.includes(b.dataset.src)));
}

function setBusyUi() {
  document.querySelectorAll(".nw-go").forEach((b) => (b.disabled = !!busy));
}

// ================== VẼ: kết quả ==================
function welcomeHtml() {
  return `<div class="nw-welcome">
    <h3>Tin tức & Phân tích</h3>
    <p>Máy chủ đọc nội dung trên mạng (web, YouTube, Reddit), AI tóm tắt và phân tích. Mọi kết quả được lưu ở khung Lịch sử phân tích để xem lại, hỏi thêm.</p>
    <div class="nw-feat">
      <div data-goto="link"><b><span class="nw-kicon nw-k-link"><i class="fa-solid fa-link"></i></span> Phân tích link</b>
        <p>Dán link video YouTube hoặc bài viết bất kỳ lĩnh vực nào: tóm tắt, ý chính, ưu nhược điểm, kiểm chứng thông tin.</p>
        <em>Vd: video review RTX 5060, bài báo về giá RAM</em></div>
      <div data-goto="brief"><b><span class="nw-kicon nw-k-brief"><i class="fa-solid fa-newspaper"></i></span> Bản tin thị trường</b>
        <p>Một nút bấm: AI tự tìm tin, video, bàn luận mới nhất về RAM, SSD, VGA... rồi tổng hợp xu hướng giá và gợi ý nhập / xả hàng.</p>
        <em>Nên chạy mỗi tuần 1 lần</em></div>
      <div data-goto="price"><b><span class="nw-kicon nw-k-price"><i class="fa-solid fa-scale-balanced"></i></span> So giá shop khác</b>
        <p>Chọn sản phẩm trong kho, AI tìm giá của đúng mẫu đó ở GearVN, Phong Vũ, Hacom... rồi so với giá của mình.</p>
        <em>Có thể tính cả lãi theo giá vốn</em></div>
    </div>
  </div>`;
}

function reqHtml(kind, input) {
  if (!input) return "";
  if (kind === "link") {
    return `<span class="nw-tag">${e(MODE_NAMES[input.mode] || "Tóm tắt")}</span><a href="${e(input.url)}" data-ext title="Mở link">${e(input.url)}</a>${
      input.question ? `<span>· Hỏi: ${e(input.question)}</span>` : ""
    }`;
  }
  if (kind === "brief") {
    const src = ["web", ...(input.sources || []).map((s) => SRC_NAMES[s]).filter(Boolean)].join(", ");
    return `${(input.topics || []).map((t) => `<span class="nw-tag">${e(t)}</span>`).join("")}<span>· ${input.range === "30" ? 30 : 7} ngày qua · nguồn: ${e(src)}</span>${
      input.note ? `<span>· ${e(input.note)}</span>` : ""
    }`;
  }
  const p = input.product;
  const bits = [`<span class="nw-tag">${e(p?.name || input.product_name || "")}</span>`];
  if (p) bits.push(`<span>giá lẻ ${fmtMoney(p.retail_price)}đ${p.dealer_price ? ` · giá thợ ${fmtMoney(p.dealer_price)}đ` : ""} · tồn ${Number(p.stock) || 0}</span>`);
  if (input.shops?.length) bits.push(`<span>· so với: ${e(input.shops.map(shopShort).join(", "))}</span>`);
  if (input.links?.length) bits.push(`<span>· ${input.links.length} link riêng</span>`);
  if (input.include_cost) bits.push(`<span class="nw-tag">có tính lãi</span>`);
  return bits.join("");
}

function turnHtml(t) {
  if (t.role === "user") return `<div class="nw-q">${e(t.content).replace(/\n/g, "<br/>")}</div>`;
  const tools = t.tools?.length
    ? `<div class="ai-tools">${t.tools
        .map((x) => `<span class="ai-tool ${x.done ? "done" : ""}"><i class="fa-solid ${x.done ? "fa-check" : "fa-spinner fa-spin"}"></i> ${e(x.label)}</span>`)
        .join("")}</div>`
    : "";
  const body = t.content
    ? `<div class="ai-md">${md(t.content)}</div>`
    : t.pending
      ? `<div class="nw-wait"><div class="ai-typing"><span></span><span></span><span></span></div> ${t.tools?.length ? "Đang đọc nội dung trên mạng..." : "Đang bắt đầu..."}</div>`
      : "";
  const notes = (t.notes || [])
    .map((n) => {
      const sw = /chuyển sang/.test(n);
      return `<div class="ai-note ${sw ? "switch" : ""}"><i class="fa-solid ${sw ? "fa-shuffle" : "fa-circle-info"}"></i> ${e(n)}</div>`;
    })
    .join("");
  const err = t.error ? `<div class="ai-err"><i class="fa-solid fa-triangle-exclamation"></i> ${e(t.error)}</div>` : "";
  const meta = t.meta ? `<div class="nw-a-meta">${e(t.meta)}</div>` : "";
  return `<div class="nw-a">${tools}${body}${notes}${err}${meta}</div>`;
}

function renderResult() {
  const box = $("nw-result");
  if (!box) return;
  if (!current) {
    box.innerHTML = welcomeHtml();
    return;
  }
  const k = KINDS[current.kind] || KINDS.link;
  const meta = [k.name, current.created_at ? fmtWhen(current.created_at) : busy ? "đang chạy" : ""];
  if (current.model) meta.push(`${PROV[current.provider] || ""} ${modelName(current.model)}`.trim());
  if (current.cost_usd) meta.push(`~${fmtUsd(current.cost_usd)}`);
  const hasText = current.turns.some((t) => t.role === "assistant" && t.content);
  const title = current.title || (busy ? "Đang phân tích..." : k.name);
  box.innerHTML = `
    <div class="nw-res-head">
      <span class="nw-kicon nw-k-${e(current.kind)}"><i class="fa-solid ${k.icon}"></i></span>
      <div class="nw-res-title"><h3>${e(title)}</h3><div class="nw-res-meta">${e(meta.filter(Boolean).join(" · "))}</div></div>
      <div class="nw-res-actions">
        <button type="button" class="nw-icon" data-act="copy" ${hasText ? "" : "disabled"} title="Sao chép kết quả (dạng chữ)"><i class="fa-regular fa-copy"></i> Sao chép</button>
        ${current.id && !busy ? `<button type="button" class="nw-icon danger" data-act="del" title="Xóa khỏi lịch sử"><i class="fa-solid fa-trash"></i></button>` : ""}
        <button type="button" class="nw-icon" data-act="close" title="Đóng"><i class="fa-solid fa-xmark"></i></button>
      </div>
    </div>
    <div class="nw-req">${reqHtml(current.kind, current.input)}</div>
    <div class="nw-convo" id="nw-convo">${current.turns.map(turnHtml).join("")}</div>
    <div class="nw-follow">
      <textarea id="nw-ask" rows="1" placeholder="${current.id ? "Hỏi thêm về kết quả này... (Enter để gửi, Shift+Enter xuống dòng)" : busy ? "Đang phân tích..." : "Chưa lưu được kết quả nên không hỏi thêm được"}" ${
        current.id && !busy ? "" : "disabled"
      }></textarea>
      <button type="button" class="qp-btn qp-btn-primary" id="nw-ask-send" title="Gửi" ${busy ? "hidden" : ""} ${current.id ? "" : "disabled"}><i class="fa-solid fa-paper-plane"></i></button>
      <button type="button" class="qp-btn qp-btn-danger" id="nw-stop" ${busy ? "" : "hidden"}><i class="fa-solid fa-stop"></i> Dừng</button>
    </div>`;
}

// Đang stream: chỉ vẽ lại lượt trả lời cuối
let raf = 0;
function patchLive() {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    const convo = $("nw-convo");
    if (!convo || !current) return;
    const wrap = document.querySelector(".content-wrapper");
    const nearBottom = wrap ? wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight < 120 : false;
    const last = convo.lastElementChild;
    const html = turnHtml(current.turns[current.turns.length - 1]);
    if (last?.classList.contains("nw-a")) last.outerHTML = html;
    else convo.insertAdjacentHTML("beforeend", html);
    if (nearBottom && wrap) wrap.scrollTop = wrap.scrollHeight;
  });
}

function scrollToResult() {
  $("nw-result")?.scrollIntoView({ block: "start", behavior: "smooth" });
}

// ================== VẼ: lịch sử ==================
function renderHistory() {
  const box = $("nw-list");
  if (!box) return;
  document.querySelectorAll("#nw-filter [data-kind]").forEach((b) => b.classList.toggle("active", b.dataset.kind === histKind));
  if (histError) {
    box.innerHTML = `<div class="nw-empty">${e(histError)}</div>`;
    return;
  }
  const q = fold(histSearch).trim();
  const list = history.filter((h) => (!histKind || h.kind === histKind) && (!q || fold(h.title).includes(q)));
  if (!list.length) {
    box.innerHTML = `<div class="nw-empty">${history.length ? "Không có kết quả phù hợp." : "Chưa có phân tích nào."}</div>`;
    return;
  }
  let lastDay = "";
  box.innerHTML = list
    .map((h) => {
      const d = toDate(h.updated_at || h.created_at);
      const day = d && !isNaN(d) ? dayLabel(d) : "";
      const head = day !== lastDay ? `<div class="nw-day">${e(day)}</div>` : "";
      lastDay = day;
      const k = KINDS[h.kind] || KINDS.link;
      const time = d && !isNaN(d) ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : "";
      return `${head}<div class="nw-item ${current?.id === h.id ? "active" : ""}" data-id="${h.id}">
        <span class="nw-kicon nw-k-${e(h.kind)}"><i class="fa-solid ${k.icon}"></i></span>
        <div class="nw-item-txt"><b>${e(h.title || k.name)}</b><small>${
          h.has_cost ? '<i class="fa-solid fa-coins nw-coin" title="Có tính lãi theo giá vốn"></i>' : ""
        }${e(k.name)} · ${time}${h.cost_usd ? ` · ~${fmtUsd(h.cost_usd)}` : ""}</small></div>
        <button type="button" class="nw-item-del" data-del="${h.id}" title="Xóa"><i class="fa-solid fa-xmark"></i></button>
      </div>`;
    })
    .join("");
}

// ================== DỮ LIỆU ==================
async function loadStatus(fresh = false) {
  try {
    status = await getNewsStatus(fresh);
  } catch (err) {
    status = /\(404\)/.test(err.message) ? { stale: true } : { error: /fetch|network/i.test(err.message) ? "Không kết nối được máy chủ" : err.message };
  }
  renderStatus();
}

async function loadHistory() {
  try {
    history = await getNewsHistory();
    histError = "";
  } catch (err) {
    histError = /\(404\)/.test(err.message) ? "Server đang chạy bản cũ — khởi động lại server để dùng mục này." : `Không tải được lịch sử: ${err.message}`;
  }
  renderHistory();
}

/** Đang phân tích mà rời khỏi kết quả (mở mục khác / đóng): hỏi trước rồi mới dừng. true = được rời đi */
async function leaveRunning() {
  if (!busy) return true;
  const ok = await showConfirm({
    title: "Đang phân tích",
    message: "Dừng phân tích đang chạy? Phần đang làm sẽ không được lưu.",
    confirmText: "Dừng",
    cancelText: "Tiếp tục chờ",
    type: "warning",
  });
  if (ok) busy?.abort();
  return ok;
}

async function closeResult() {
  if (!(await leaveRunning())) return;
  current = null;
  renderResult();
  renderHistory();
}

async function openItem(id) {
  if (!(await leaveRunning())) return;
  try {
    const r = await getNewsItem(id);
    current = {
      id: r.id,
      kind: r.kind,
      title: r.title,
      input: r.input,
      has_cost: r.has_cost,
      model: r.model,
      provider: r.provider,
      cost_usd: r.cost_usd,
      created_at: r.created_at,
      turns: (r.messages || []).slice(1).map((m) => ({ role: m.role, content: m.content })),
    };
    renderResult();
    renderHistory();
    scrollToResult();
  } catch (err) {
    showCustomAlert(err.message, "error", "Không mở được");
  }
}

async function removeItem(id) {
  const ok = await showConfirm({ title: "Xóa kết quả này?", message: "Xóa khỏi lịch sử, không khôi phục được.", confirmText: "Xóa", type: "danger" });
  if (!ok) return;
  try {
    await deleteNewsItem(id);
    if (current?.id === id) {
      current = null;
      renderResult();
    }
    history = history.filter((h) => h.id !== id);
    renderHistory();
  } catch (err) {
    showCustomAlert(err.message, "error", "Không xóa được");
  }
}

// ================== CHẠY ==================
function ready() {
  if (status?.stale) {
    showCustomAlert("Server đang chạy bản cũ chưa có mục này. Tắt hẳn server (cửa sổ đen node) rồi mở lại.", "error", "Cần khởi động lại server");
    return false;
  }
  if (status?.reach && !status.reach.installed) {
    showCustomAlert("Máy chủ chưa cài Agent-Reach. Làm theo hướng dẫn trong khung màu vàng rồi bấm Kiểm tra lại.", "error", "Chưa cài Agent-Reach");
    return false;
  }
  if (status?.ai && !status.ai.ready) {
    showCustomAlert("Chưa có API key AI. Vào Trợ lý AI → API key & cài đặt để nhập key Claude, OpenAI hoặc Gemini.", "error", "Chưa có API key");
    return false;
  }
  return true;
}

async function start(body, input) {
  if (busy || !ready()) return;
  current = { id: null, kind: body.kind, title: "", input, turns: [], has_cost: !!body.include_cost, cost_usd: 0 };
  renderHistory();
  await stream(body);
}

async function ask() {
  const box = $("nw-ask");
  const q = box?.value.trim();
  if (!q || busy || !current?.id) return;
  current.turns.push({ role: "user", content: q });
  await stream({ id: current.id, question: q });
}

async function stream(body) {
  const mine = current;
  const turn = { role: "assistant", content: "", tools: [], notes: [], pending: true };
  mine.turns.push(turn);
  busy = new AbortController();
  setBusyUi();
  renderResult();
  scrollToResult();
  try {
    await runNews(
      body,
      (ev) => {
        if (ev.t === "text") {
          turn.content += ev.d;
          turn.tools.forEach((t) => (t.done = true));
        } else if (ev.t === "tool") {
          turn.tools.forEach((t) => (t.done = true));
          turn.tools.push({ label: ev.label });
        } else if (ev.t === "note" || ev.t === "switch") turn.notes.push(ev.d);
        else if (ev.t === "reset") {
          turn.content = "";
          turn.tools = [];
        } else if (ev.t === "error") turn.error = ev.msg;
        else if (ev.t === "done") {
          if (ev.id) mine.id = ev.id;
          if (ev.title) mine.title = ev.title;
          mine.model = ev.model;
          mine.provider = ev.provider;
          mine.cost_usd = (Number(mine.cost_usd) || 0) + (Number(ev.cost) || 0);
          turn.meta = `${PROV[ev.provider] || ""} ${modelName(ev.model)} · ${fmtTok(ev.usage?.input)} vào / ${fmtTok(ev.usage?.output)} ra${ev.cost ? ` · ~${fmtUsd(ev.cost)}` : ""}`;
        }
        if (current === mine) patchLive();
      },
      busy.signal,
    );
  } catch (err) {
    if (err.name === "AbortError") turn.notes.push("Đã dừng.");
    else turn.error = /Failed to fetch|NetworkError/i.test(err.message) ? "Mất kết nối tới máy chủ." : err.message;
  } finally {
    busy = null;
    turn.pending = false;
    turn.tools.forEach((t) => (t.done = true));
    if (!turn.content && !turn.error && !turn.notes.length) turn.error = "Không nhận được trả lời.";
    if (mine.id && !mine.created_at) mine.created_at = new Date().toISOString();
    setBusyUi();
    if (current === mine) {
      renderResult();
      if (mine.id) setTimeout(() => $("nw-ask")?.focus(), 30);
    } else if (current) renderResult(); // đã mở mục khác trong lúc dừng: bỏ nút Dừng / mở ô hỏi thêm
    if (mine.id) loadHistory();
  }
}

// ---------- Gửi từng form ----------
function submitLink() {
  let url = $("nw-url").value.trim();
  if (url && !/^https?:\/\//i.test(url) && /^[\w-]+(\.[\w-]+)+(\/|$)/.test(url)) url = `https://${url}`; // dán thiếu https://
  if (!/^https?:\/\/\S+$/i.test(url)) {
    showCustomAlert("Dán link bắt đầu bằng http:// hoặc https://", "error", "Thiếu link");
    $("nw-url").focus();
    return;
  }
  $("nw-url").value = url;
  const mode = document.querySelector("#nw-modes .on")?.dataset.mode || "summary";
  const question = $("nw-question").value.trim();
  start({ kind: "link", url, mode, question }, { url, mode, question });
}

function submitBrief() {
  const list = topics.on.filter((t) => DEFAULT_TOPICS.includes(t) || topics.custom.includes(t));
  if (!list.length) {
    showCustomAlert("Chọn ít nhất 1 chủ đề.", "error", "Thiếu chủ đề");
    return;
  }
  const range = $("nw-range").value === "30" ? "30" : "7";
  const note = $("nw-note").value.trim();
  const body = { kind: "brief", topics: list, range, sources: [...sources], note };
  start(body, { topics: list, range, sources: [...sources], note });
}

async function submitPrice() {
  const name = $("nw-product").value.trim();
  if (picked && name !== picked.name) picked = null;
  if (!picked && !name) {
    showCustomAlert("Chọn sản phẩm trong kho hoặc gõ tên sản phẩm cần so giá.", "error", "Thiếu sản phẩm");
    $("nw-product").focus();
    return;
  }
  const shopList = shops.on.filter((s) => shopKnown(s) || shops.custom.includes(s)).map(shopForServer);
  const links = $("nw-links")
    .value.split(/\s*\n\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  const bad = links.find((l) => !/^https?:\/\/\S+$/i.test(l));
  if (bad) {
    showCustomAlert(`Link không hợp lệ: ${bad}`, "error", "Link sai");
    return;
  }
  if (!shopList.length && !links.length) {
    showCustomAlert("Chọn ít nhất 1 shop hoặc dán link sản phẩm.", "error", "Thiếu shop");
    return;
  }
  const includeCost = $("nw-cost").checked;
  const body = { kind: "price", shops: shopList, links, include_cost: includeCost };
  if (picked) body.product_id = Number(picked.id);
  else body.product_name = name;
  const input = {
    product: picked
      ? { name: picked.name, sku: picked.sku, retail_price: Number(picked.retail_price) || 0, dealer_price: Number(picked.dealer_price) || 0, stock: Number(picked.stock) || 0 }
      : null,
    product_name: picked ? "" : name,
    shops: shopList,
    links,
    include_cost: includeCost,
  };
  start(body, input);
}

// ---------- Chọn sản phẩm ----------
async function ensureProducts() {
  if (!products) products = await fetchProducts();
  return products || [];
}
function renderPicked() {
  const box = $("nw-picked");
  if (!box) return;
  if (!picked) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.innerHTML = `<span class="nw-pk-ico"><i class="fa-solid fa-box"></i></span>
    <div class="nw-pk-name"><b>${e(picked.name)}</b><small>${e(picked.sku || "")}${picked.category ? " · " + e(picked.category) : ""}</small></div>
    <div class="nw-pk-prices"><span>Giá lẻ <b>${fmtMoney(picked.retail_price)}đ</b></span><span>Giá thợ <b>${picked.dealer_price ? fmtMoney(picked.dealer_price) + "đ" : "—"}</b></span><span>Tồn <b>${Number(picked.stock) || 0}</b></span></div>
    <button type="button" class="nw-icon" data-act="unpick" title="Bỏ chọn"><i class="fa-solid fa-xmark"></i></button>`;
}
async function suggest() {
  const box = $("nw-suggest");
  const input = $("nw-product");
  const q = fold(input.value).trim();
  if (picked && input.value.trim() !== picked.name) {
    picked = null;
    renderPicked();
  }
  if (!q || picked) {
    box.hidden = true;
    return;
  }
  const toks = q.split(/\s+/);
  const list = (await ensureProducts()).filter((p) => toks.every((t) => fold(`${p.name} ${p.sku} ${p.brand || ""}`).includes(t))).slice(0, 8);
  if (fold(input.value).trim() !== q) return; // đã gõ tiếp
  sgIndex = -1;
  box.innerHTML = list.length
    ? list
        .map(
          (p, i) => `<div class="nw-sg" data-i="${i}" data-id="${e(p.id)}">
            <div class="nw-sg-name"><b>${e(p.name)}</b><small>${e(p.sku || "")}</small></div>
            <div class="nw-sg-price">${fmtMoney(p.retail_price)}đ<small>tồn ${Number(p.stock) || 0}</small></div>
          </div>`,
        )
        .join("")
    : `<div class="nw-sg-empty">Không có trong kho — vẫn so giá được theo tên đã gõ.</div>`;
  box.hidden = false;
}
function pick(id) {
  const p = (products || []).find((x) => String(x.id) === String(id));
  if (!p) return;
  picked = p;
  $("nw-product").value = p.name;
  $("nw-suggest").hidden = true;
  renderPicked();
}
function highlight(step) {
  const items = [...document.querySelectorAll("#nw-suggest .nw-sg")];
  if (!items.length) return;
  sgIndex = (sgIndex + step + items.length) % items.length;
  items.forEach((el, i) => el.classList.toggle("hl", i === sgIndex));
  items[sgIndex].scrollIntoView({ block: "nearest" });
}

// ---------- Sao chép ----------
async function copyResult() {
  if (!current) return;
  const text = [`# ${current.title || KINDS[current.kind]?.name || ""}`, ...current.turns.filter((t) => t.content).map((t) => (t.role === "user" ? `**Hỏi:** ${t.content}` : t.content))].join(
    "\n\n",
  );
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    try {
      window.require("electron").clipboard.writeText(text);
      ok = true;
    } catch {}
  }
  const btn = document.querySelector('#nw-result [data-act="copy"]');
  if (btn) {
    btn.innerHTML = ok ? '<i class="fa-solid fa-check"></i> Đã chép' : '<i class="fa-solid fa-xmark"></i> Không chép được';
    setTimeout(() => btn.isConnected && (btn.innerHTML = '<i class="fa-regular fa-copy"></i> Sao chép'), 1600);
  }
}

// ---------- Thêm chủ đề / shop ----------
function addCustom(kind) {
  const input = $(kind === "topic" ? "nw-topic-add" : "nw-shop-add");
  const name = input.value.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!name) return;
  const st = kind === "topic" ? topics : shops;
  const all = kind === "topic" ? [...DEFAULT_TOPICS, ...topics.custom] : [...SHOPS.map((s) => s.name), ...shops.custom];
  const same = all.find((x) => fold(x) === fold(name));
  if (!same) st.custom.push(name);
  const use = same || name;
  if (!st.on.includes(use)) st.on.push(use);
  input.value = "";
  if (kind === "topic") {
    save(LS.topics, topics);
    renderTopics();
  } else {
    save(LS.shops, shops);
    renderShops();
  }
}
function toggleIn(list, name) {
  const i = list.indexOf(name);
  if (i >= 0) list.splice(i, 1);
  else list.push(name);
}

// ================== SỰ KIỆN ==================
function bindEvents() {
  const page = document.querySelector(".nw-page");

  $("nw-tabs").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-tab]");
    if (!b) return;
    tab = b.dataset.tab;
    save(LS.tab, tab);
    renderTabs();
    focusForm();
  });

  // Gửi form (Enter trong ô nhập cũng gửi)
  document.querySelectorAll(".nw-form").forEach((f) =>
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (busy) return;
      if (f.dataset.form === "link") submitLink();
      else if (f.dataset.form === "brief") submitBrief();
      else submitPrice();
    }),
  );

  page.addEventListener("click", (ev) => {
    const t = ev.target;
    if (!t.closest(".nw-product")) $("nw-suggest").hidden = true; // bấm ra ngoài -> đóng gợi ý sản phẩm
    // Chế độ phân tích link (chọn 1)
    const mode = t.closest("#nw-modes [data-mode]");
    if (mode) {
      document.querySelectorAll("#nw-modes [data-mode]").forEach((b) => b.classList.toggle("on", b === mode));
      return;
    }
    // Bỏ chủ đề / shop tự thêm
    const rm = t.closest("[data-remove]");
    if (rm) {
      const name = rm.dataset.remove;
      if (rm.closest("#nw-topics")) {
        topics.custom = topics.custom.filter((x) => x !== name);
        topics.on = topics.on.filter((x) => x !== name);
        save(LS.topics, topics);
        renderTopics();
      } else {
        shops.custom = shops.custom.filter((x) => x !== name);
        shops.on = shops.on.filter((x) => x !== name);
        save(LS.shops, shops);
        renderShops();
      }
      return;
    }
    const topic = t.closest("#nw-topics [data-topic]");
    if (topic) {
      toggleIn(topics.on, topic.dataset.topic);
      save(LS.topics, topics);
      renderTopics();
      return;
    }
    const shop = t.closest("#nw-shops [data-shop]");
    if (shop) {
      toggleIn(shops.on, shop.dataset.shop);
      save(LS.shops, shops);
      renderShops();
      return;
    }
    const src = t.closest("#nw-sources [data-src]");
    if (src) {
      toggleIn(sources, src.dataset.src);
      save(LS.sources, sources);
      renderSources();
      return;
    }
    if (t.closest("#nw-topic-add-btn")) return addCustom("topic");
    if (t.closest("#nw-shop-add-btn")) return addCustom("shop");

    // Gợi ý sản phẩm
    const sg = t.closest("#nw-suggest .nw-sg");
    if (sg) return pick(sg.dataset.id);

    // Thẻ giới thiệu -> mở đúng chức năng
    const go = t.closest("[data-goto]");
    if (go) {
      tab = go.dataset.goto;
      save(LS.tab, tab);
      renderTabs();
      focusForm();
      return;
    }

    // Lịch sử
    const del = t.closest("[data-del]");
    if (del) return removeItem(Number(del.dataset.del));
    const item = t.closest(".nw-item[data-id]");
    if (item) return openItem(Number(item.dataset.id));
    const kindBtn = t.closest("#nw-filter [data-kind]");
    if (kindBtn) {
      histKind = kindBtn.dataset.kind;
      renderHistory();
      return;
    }
    if (t.closest("#nw-hist-reload")) return loadHistory();

    // Hướng dẫn cài / trạng thái
    const copyCmd = t.closest(".nw-copy-cmd");
    if (copyCmd) {
      const text = copyCmd.parentElement.querySelector("code").textContent;
      navigator.clipboard?.writeText(text).catch(() => {
        try {
          window.require("electron").clipboard.writeText(text);
        } catch {}
      });
      copyCmd.innerHTML = '<i class="fa-solid fa-check"></i>';
      setTimeout(() => (copyCmd.innerHTML = '<i class="fa-regular fa-copy"></i>'), 1400);
      return;
    }
    if (t.closest("#nw-recheck")) {
      status = null;
      renderStatus();
      return loadStatus(true);
    }

    const act = t.closest("[data-act]")?.dataset.act;
    if (act === "setup") return $("nw-setup")?.scrollIntoView({ block: "center", behavior: "smooth" });
    if (act === "ai-settings") {
      document.querySelector('.sidebar .menu-item[data-target="page-ai"]')?.click();
      setTimeout(() => $("ai-settings-btn")?.click(), 400);
      return;
    }
    if (act === "unpick") {
      picked = null;
      $("nw-product").value = "";
      renderPicked();
      $("nw-product").focus();
      return;
    }
    if (act === "copy") return copyResult();
    if (act === "del" && current?.id) return removeItem(current.id);
    if (act === "close") return closeResult();
    if (t.closest("#nw-stop")) return busy?.abort();
    if (t.closest("#nw-ask-send")) return ask();
  });

  // Ô hỏi thêm: Enter gửi, Shift+Enter xuống dòng, tự cao lên
  page.addEventListener("keydown", (ev) => {
    if (ev.target.id === "nw-ask" && ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      ask();
    }
    if (ev.target.id === "nw-product") {
      const open = !$("nw-suggest").hidden;
      if (ev.key === "ArrowDown" && open) {
        ev.preventDefault();
        highlight(1);
      } else if (ev.key === "ArrowUp" && open) {
        ev.preventDefault();
        highlight(-1);
      } else if (ev.key === "Enter" && open && sgIndex >= 0) {
        ev.preventDefault();
        pick(document.querySelectorAll("#nw-suggest .nw-sg")[sgIndex]?.dataset.id);
      } else if (ev.key === "Escape" && open) {
        $("nw-suggest").hidden = true;
      }
    }
    if ((ev.target.id === "nw-topic-add" || ev.target.id === "nw-shop-add") && ev.key === "Enter") {
      ev.preventDefault();
      addCustom(ev.target.id === "nw-topic-add" ? "topic" : "shop");
    }
  });
  page.addEventListener("input", (ev) => {
    if (ev.target.id === "nw-ask") {
      ev.target.style.height = "auto";
      ev.target.style.height = Math.min(ev.target.scrollHeight, 160) + "px";
    }
    if (ev.target.id === "nw-product") suggest();
    if (ev.target.id === "nw-hist-search") {
      histSearch = ev.target.value;
      renderHistory();
    }
  });
  $("nw-product").addEventListener("focus", () => ensureProducts().then(() => !picked && $("nw-product").value && suggest()));
  $("nw-product").addEventListener("blur", () => setTimeout(() => ($("nw-suggest").hidden = true), 150));
  $("nw-range").addEventListener("change", (ev) => save(LS.range, ev.target.value));

}

function focusForm() {
  const id = { link: "nw-url", brief: "nw-note", price: "nw-product" }[tab];
  setTimeout(() => $(id)?.focus(), 30);
}

// ================== KHỞI TẠO ==================
export async function loadNewsHTML() {
  const box = $("page-news");
  if (!box) return;
  try {
    box.innerHTML = await (await fetch("./components/news.html")).text();
  } catch (err) {
    console.error(err);
    return;
  }
  tab = KINDS[load(LS.tab, "link")] ? load(LS.tab, "link") : "link";
  const t = load(LS.topics, null);
  if (t && Array.isArray(t.custom) && Array.isArray(t.on)) topics = t;
  const s = load(LS.shops, null);
  if (s && Array.isArray(s.custom) && Array.isArray(s.on)) shops = s;
  const src = load(LS.sources, null);
  if (Array.isArray(src)) sources = src.filter((x) => SRC_NAMES[x]);
  $("nw-range").value = load(LS.range, "7") === "30" ? "30" : "7";
  bindEvents();
  renderTabs();
  renderTopics();
  renderShops();
  renderSources();
  renderStatus();
  renderResult();
  renderHistory();
}

/** Mở trang (bấm menu / Alt+số / F5): kiểm tra trạng thái, nạp lịch sử, làm mới danh sách sản phẩm */
export async function refreshNewsPage() {
  products = null;
  await Promise.all([loadStatus(), loadHistory()]);
  if (!current) focusForm();
}
