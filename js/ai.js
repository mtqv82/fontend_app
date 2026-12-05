// TRỢ LÝ AI: chat với Claude để phân tích doanh thu / kho / công nợ (máy chủ tra dữ liệu, AI trả lời)
import { getAiConfig, saveAiConfig, testAi, streamChat, getOpenAiModels } from "./api/ai.js";
import { escapeHtml } from "./utils/utils.js";
import { showCustomAlert, showConfirm } from "./alert.js";

const e = escapeHtml;
const $ = (id) => document.getElementById(id);
const STORE = "qv_ai_chats";
const MAX_CHATS = 40;

const QUICK = [
  { icon: "fa-chart-line", text: "Phân tích doanh thu và lãi gộp tháng này so với tháng trước" },
  { icon: "fa-fire", text: "Top 10 sản phẩm bán chạy 30 ngày qua, món nào lãi tốt nhất?" },
  { icon: "fa-boxes-stacked", text: "Hàng nào tồn lâu không bán được, nên xả hàng nào trước?" },
  { icon: "fa-cart-flatbed", text: "Những món sắp hết và đang bán chạy, nên nhập thêm gì?" },
  { icon: "fa-layer-group", text: "Danh mục nào đem lại lãi tốt nhất, danh mục nào lãi mỏng?" },
  { icon: "fa-hand-holding-dollar", text: "Tình hình công nợ khách hàng và nhà cung cấp hiện tại" },
  { icon: "fa-screwdriver-wrench", text: "Tóm tắt tình hình bảo hành, sản phẩm nào hay lỗi?" },
  { icon: "fa-calendar-week", text: "Doanh thu từng ngày 2 tuần qua, ngày nào bán tốt nhất?" },
];

const MODEL_NAMES = {
  "claude-opus-5-5": "Opus 5.5",
  "claude-sonnet-5-5": "Sonnet 5.5",
  "claude-haiku-5-5": "Haiku 5.5",
};
const PROV_NAMES = { claude: "Claude", openai: "OpenAI" };
const modelName = (m) => MODEL_NAMES[m] || m || "";
const anyKey = () => !!conf && (conf.claude.has_key || conf.claude.env_key || conf.openai.has_key);
const fmtUsd = (v) => (v >= 1 ? `$${v.toFixed(2)}` : v >= 0.01 ? `$${v.toFixed(3)}` : `$${(v || 0).toFixed(4)}`);

let chats = [];
let activeId = null;
let busy = null; // AbortController khi đang trả lời
let conf = null;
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
function saveChats() {
  chats.sort((a, b) => b.updated - a.updated);
  chats = chats.slice(0, MAX_CHATS);
  try {
    localStorage.setItem(STORE, JSON.stringify(chats));
  } catch {
    // đầy bộ nhớ: bỏ bớt cuộc cũ
    chats = chats.slice(0, Math.max(5, Math.floor(chats.length / 2)));
    localStorage.setItem(STORE, JSON.stringify(chats));
  }
}
const active = () => chats.find((c) => c.id === activeId) || null;

// ---------- Markdown gọn (đã escape trước) ----------
function inline(s) {
  return s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>");
}
function md(src) {
  const lines = e(src || "").split("\n");
  const out = [];
  let list = null; // "ul" | "ol"
  let para = [];
  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join("<br/>"))}</p>`);
    para = [];
  };
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^```/.test(line)) {
      flushPara();
      closeList();
      const code = [];
      while (++i < lines.length && !/^```/.test(lines[i])) code.push(lines[i]);
      out.push(`<pre><code>${code.join("\n")}</code></pre>`);
      continue;
    }
    // Bảng: dòng | a | b | + dòng phân cách |---|
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || "")) {
      flushPara();
      closeList();
      const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim()));
      const head = cells(line);
      i++;
      const body = [];
      while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1])) body.push(cells(lines[++i]));
      const isNum = (c) => /^[-+]?[\d.,]+\s*(đ|%|tr|triệu|k)?$/i.test(c.replace(/<[^>]+>/g, ""));
      out.push(
        `<div class="ai-table"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${body
          .map((r) => `<tr>${r.map((c) => `<td class="${isNum(c) ? "num" : ""}">${c}</td>`).join("")}</tr>`)
          .join("")}</tbody></table></div>`,
      );
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      flushPara();
      closeList();
      const lv = Math.min(h[1].length + 2, 6);
      out.push(`<h${lv}>${inline(h[2])}</h${lv}>`);
      continue;
    }
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      flushPara();
      const want = ul ? "ul" : "ol";
      if (list !== want) {
        closeList();
        out.push(`<${want}>`);
        list = want;
      }
      out.push(`<li>${inline((ul || ol)[1])}</li>`);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      flushPara();
      closeList();
      out.push("<hr/>");
      continue;
    }
    if (!line.trim()) {
      flushPara();
      closeList();
      continue;
    }
    closeList();
    para.push(line);
  }
  flushPara();
  closeList();
  return out.join("");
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

function msgHtml(m) {
  if (m.role === "user") return `<div class="ai-msg user"><div class="ai-bubble">${e(m.content).replace(/\n/g, "<br/>")}</div></div>`;
  const notes = (m.notes || [])
    .map((n) => {
      const sw = /chuyển sang/.test(n);
      return `<div class="ai-note ${sw ? "switch" : ""}"><i class="fa-solid ${sw ? "fa-shuffle" : "fa-circle-info"}"></i> ${e(n)}</div>`;
    })
    .join("");
  const err = m.error ? `<div class="ai-err"><i class="fa-solid fa-triangle-exclamation"></i> ${e(m.error)}</div>` : "";
  const body = m.content ? `<div class="ai-md">${md(m.content)}</div>` : m.pending && !m.tools?.length ? `<div class="ai-typing"><span></span><span></span><span></span></div>` : "";
  const meta =
    !m.pending && m.usage
      ? `<div class="ai-meta">${m.provider ? e(PROV_NAMES[m.provider]) + " " : ""}${e(modelName(m.model))} · ${fmtTok(m.usage.input)} vào / ${fmtTok(m.usage.output)} ra${m.cost ? " · ~" + fmtUsd(m.cost) : ""}${
          m.content ? ` · <button type="button" class="ai-copy" data-copy>Sao chép</button>` : ""
        }</div>`
      : "";
  return `<div class="ai-msg bot"><div class="ai-avatar"><i class="fa-solid fa-wand-magic-sparkles"></i></div><div class="ai-bubble">${toolChips(m.tools)}${body}${notes}${err}${meta}</div></div>`;
}
const fmtTok = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n || 0)) + " token";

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
      ${staleServer ? `<p class="ai-warn"><i class="fa-solid fa-rotate"></i> ${STALE_MSG}</p>` : ""}
      ${conf && !anyKey() ? `<p class="ai-warn"><i class="fa-solid fa-key"></i> Chưa nhập API key. <button type="button" class="qp-btn qp-btn-sm qp-btn-primary" data-open-settings>Nhập key</button></p>` : ""}
    </div>`;
    renderQuick(true);
    return;
  }
  renderQuick(false);
  log.innerHTML = c.messages.map(msgHtml).join("");
  if (scroll) log.scrollTop = log.scrollHeight;
}

function renderQuick(show) {
  const q = $("ai-quick");
  if (!q) return;
  q.innerHTML = show ? QUICK.map((x, i) => `<button type="button" data-quick="${i}"><i class="fa-solid ${x.icon}"></i> ${e(x.text)}</button>`).join("") : "";
}

function renderBadges() {
  if (!conf) return;
  const pc = conf[conf.primary];
  $("ai-model-badge").textContent = `${PROV_NAMES[conf.primary]} · ${modelName(pc.model) || "chưa chọn model"}`;
  const mb = $("ai-mask-badge");
  mb.innerHTML = conf.mask_customers ? `<i class="fa-solid fa-user-shield"></i> Ẩn tên khách` : "";
  // % số dư còn lại của từng bên (★ = bên chính)
  $("ai-bal-badges").innerHTML = ["claude", "openai"]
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
    const html = msgHtml(c.messages[c.messages.length - 1]);
    if (last && last.classList.contains("bot")) last.outerHTML = html;
    else log.insertAdjacentHTML("beforeend", html);
    if (nearBottom) log.scrollTop = log.scrollHeight;
  });
}

// ---------- Gửi ----------
function setBusy(on) {
  $("ai-send").hidden = on;
  $("ai-stop").hidden = !on;
}

async function send(text) {
  text = String(text || "").trim();
  if (!text || busy) return;
  let c = active();
  if (!c) {
    c = { id: `c${Date.now().toString(36)}`, title: text.slice(0, 60), messages: [], updated: Date.now() };
    chats.unshift(c);
    activeId = c.id;
  }
  c.messages.push({ role: "user", content: text });
  const bot = { role: "assistant", content: "", tools: [], notes: [], pending: true };
  c.messages.push(bot);
  c.updated = Date.now();
  saveChats();
  renderSide();
  renderLog();
  $("ai-input").value = "";
  autoGrow();

  // Gửi lịch sử dạng chữ (bỏ câu trả lời lỗi / rỗng)
  const history = [];
  for (const m of c.messages.slice(0, -1)) {
    if (m.role === "assistant" && !m.content) {
      if (history.length && history[history.length - 1].role === "user") history.pop();
      continue;
    }
    history.push({ role: m.role, content: m.content });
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

// ---------- Cài đặt ----------
async function loadConf() {
  try {
    conf = await getAiConfig();
    // Server cũ (chưa khởi động lại sau khi cập nhật) trả cấu hình kiểu cũ, không có mục claude/openai
    staleServer = !conf?.claude || !conf?.openai;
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
  for (const x of ["claude", "openai"]) {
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

function setOpenAiModels(list, current) {
  const sel = fld("openai", "model");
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
  const kept = keepModels ? [...fld("openai", "model").options].map((o) => o.value).filter(Boolean) : [];
  setPrimaryUi(conf.primary);
  $("ai-failover").checked = conf.failover;
  $("ai-mask").checked = conf.mask_customers;
  for (const p of ["claude", "openai"]) {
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
  setOpenAiModels(kept, conf.openai.model);
  fld("openai", "effort").value = conf.openai.effort || "";
  fld("openai", "price_in").value = conf.openai.price_in || "";
  fld("openai", "price_out").value = conf.openai.price_out || "";
}

async function openSettings() {
  if (!conf) await loadConf();
  if (!conf) return showCustomAlert(staleServer ? STALE_MSG : "Không đọc được cài đặt AI. Hãy khởi động lại server.", "error");
  fillSettings();
  setMsgIn("claude", "");
  setMsgIn("openai", "");
  $("ai-settings").classList.add("show");
  const pc = conf[conf.primary];
  setTimeout(() => (!pc.has_key && !pc.env_key ? fld(conf.primary, "api_key").focus() : null), 60);
  if (conf.openai.has_key) loadModels(true);
}
const closeSettings = () => $("ai-settings")?.classList.remove("show");

function collect(extra = {}) {
  const body = { primary: draftPrimary, failover: $("ai-failover").checked, mask_customers: $("ai-mask").checked };
  for (const p of ["claude", "openai"]) {
    const x = { model: fld(p, "model").value, balance_usd: Number(fld(p, "balance_usd").value) || 0 };
    const key = fld(p, "api_key").value.trim();
    if (key) x.api_key = key;
    x.effort = fld(p, "effort").value;
    if (p === "openai") {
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

async function loadModels(silent) {
  const btn = box("openai").querySelector("[data-load-models]");
  btn.disabled = true;
  try {
    const { models } = await getOpenAiModels();
    setOpenAiModels(models, fld("openai", "model").value || conf.openai.model);
    if (!silent) setMsgIn("openai", `Đã tải ${models.length} model. Chọn model rồi bấm Lưu.`, true);
  } catch (err) {
    if (!silent) setMsgIn("openai", err.message, false);
  } finally {
    btn.disabled = false;
  }
}

// ---------- Sự kiện ----------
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
      const ok = await showConfirm({ title: "Xóa cuộc trò chuyện?", message: "Không khôi phục được.", confirmText: "Xóa", type: "danger" });
      if (!ok) return;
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
    if (b) send(QUICK[Number(b.dataset.quick)].text);
  });
  $("ai-log").addEventListener("click", async (ev) => {
    if (ev.target.closest("[data-open-settings]")) return openSettings();
    const cp = ev.target.closest("[data-copy]");
    if (cp) {
      const bubbles = [...$("ai-log").querySelectorAll(".ai-msg")];
      const idx = bubbles.indexOf(cp.closest(".ai-msg"));
      const m = active()?.messages[idx];
      if (m?.content) {
        await navigator.clipboard.writeText(m.content).catch(() => {});
        cp.textContent = "Đã chép";
        setTimeout(() => (cp.textContent = "Sao chép"), 1200);
      }
    }
  });
  const input = $("ai-input");
  input.addEventListener("input", autoGrow);
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      send(input.value);
    }
  });
  $("ai-send").addEventListener("click", () => send(input.value));
  $("ai-stop").addEventListener("click", () => busy?.abort());

  // Cài đặt
  $("ai-settings-btn").addEventListener("click", openSettings);
  const modal = $("ai-settings");
  modal.addEventListener("click", async (ev) => {
    if (ev.target === modal || ev.target.closest("[data-ai-close]")) return closeSettings();
    const pb = ev.target.closest("[data-primary]");
    if (pb) return setPrimaryUi(pb.dataset.primary);
    const prov = ev.target.closest("[data-prov]")?.dataset.prov;
    if (ev.target.closest("[data-load-models]")) {
      ev.preventDefault();
      // Đang gõ key mới thì lưu trước rồi mới tải danh sách
      if (fld("openai", "api_key").value.trim()) {
        try {
          await saveSettings();
        } catch (err) {
          return setMsgIn("openai", err.message, false);
        }
      }
      return loadModels(false);
    }
    const tb = ev.target.closest("[data-test]");
    if (tb && prov) {
      tb.disabled = true;
      setMsgIn(prov, "Đang thử kết nối...", true);
      try {
        await saveSettings();
        const r = await testAi(prov);
        setMsgIn(prov, `Kết nối tốt ✓ (${modelName(r.model)} trả lời: "${r.reply}")`, true);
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
  if (!busy) renderLog(false);
  setTimeout(() => $("ai-input")?.focus(), 50);
}
