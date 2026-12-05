// Markdown gọn cho câu trả lời AI (Trợ lý AI, Tin tức & Phân tích). Escape trước rồi mới dựng thẻ -> an toàn.
// Hỗ trợ: tiêu đề, đoạn, danh sách, bảng, code, **đậm**, *nghiêng*, link [chữ](http...) và link trần http...
// Link mở bằng trình duyệt ngoài (không mở trong cửa sổ phần mềm).
import { escapeHtml as e } from "./utils.js";

const shortUrl = (u) => {
  const s = u.replace(/^https?:\/\/(www\.)?/i, "");
  return s.length > 48 ? s.slice(0, 45) + "…" : s;
};

function inline(s) {
  // Link đổi thành ký hiệu giữ chỗ trước, để **đậm** / *nghiêng* không đụng vào địa chỉ
  const links = [];
  const hold = (html) => `\u0000${links.push(html) - 1}\u0000`;
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, text, url) => hold(`<a href="${url}" data-ext title="${url}">${text}</a>`));
  s = s.replace(/(^|[\s(>])(https?:\/\/[^\s<]*[^\s<.,;:!?)\]])/g, (m, pre, url) => `${pre}${hold(`<a href="${url}" data-ext title="${url}">${shortUrl(url)}</a>`)}`);
  s = s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>");
  return s.replace(/\u0000(\d+)\u0000/g, (m, i) => links[Number(i)]);
}

export function md(src) {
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
      const isNum = (c) => /^[-+]?[\d.,]+\s*(đ|₫|%|tr|triệu|k|\$)?$/i.test(c.replace(/<[^>]+>/g, ""));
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

/** Mở link bằng trình duyệt mặc định (Electron) hoặc tab mới (trình duyệt) */
export function openExternal(url) {
  if (!/^https?:\/\//i.test(String(url || ""))) return;
  try {
    const { shell } = window.require("electron");
    shell.openExternal(url);
    return;
  } catch {}
  window.open(url, "_blank", "noopener");
}

// Bấm link trong nội dung AI (a[data-ext]) -> mở ngoài
if (!window.__qvExtLinks) {
  window.__qvExtLinks = true;
  document.addEventListener("click", (ev) => {
    const a = ev.target.closest?.("a[data-ext]");
    if (!a) return;
    ev.preventDefault();
    openExternal(a.getAttribute("href"));
  });
}
