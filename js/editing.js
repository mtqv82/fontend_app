// "QUẦY X ĐANG SỬA ĐƠN NÀY" (backend/services/presence.js): mở form sửa thì gọi watchEditing(loại, id) -> nhận hàm dừng,
// đóng form thì gọi hàm đó. Máy khác đang mở cùng đơn -> hiện dải nhắc trên cùng màn hình.
// Chỉ nhắc, không khóa: lưu sau mà đơn đã bị sửa thì máy chủ hỏi trước khi ghi đè (api/config.js + stale-guard.js).
import { getSocket } from "./api/socket.js";
import { escapeHtml as e } from "./utils/utils.js";

const watching = new Map(); // key -> { type, id, label, others: [] }
const NAMES = { quotations: "báo giá", repairs: "phiếu sửa", services: "dịch vụ", cashbook: "phiếu thu / chi", warranties: "phiếu bảo hành", customers: "khách", products: "sản phẩm", purchases: "phiếu nhập" };
let sock = null;
let bound = false;

function banner() {
  let el = document.getElementById("qv-editing");
  if (!el) {
    el = document.createElement("div");
    el.id = "qv-editing";
    el.className = "qv-editing";
    el.hidden = true;
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  return el;
}

function render() {
  const el = banner();
  const lines = [...watching.values()]
    .filter((w) => w.others.length)
    .map((w) => {
      const who = [...new Set(w.others.map((x) => x.name || "Máy khác"))].map(e).join(", ");
      return `<b>${who}</b> cũng đang mở ${e(NAMES[w.type] || "đơn")} <b>${e(w.label || `#${w.id}`)}</b>`;
    });
  if (!lines.length) {
    el.hidden = true;
    return;
  }
  el.innerHTML = `<i class="fa-solid fa-user-pen"></i><span>${lines.join("<br>")}<small>Lưu sau sẽ được hỏi trước khi ghi đè.</small></span>`;
  el.hidden = false;
}

function bind(s) {
  if (bound) return;
  bound = true;
  s.on("edit:presence", (p) => {
    const w = watching.get(p?.key);
    if (!w) return;
    w.others = (p.editors || []).filter((x) => x.sid !== s.id);
    render();
  });
  // Mất kết nối rồi nối lại: báo lại các đơn đang mở
  s.on("connect", () => watching.forEach((w) => s.emit("edit:start", { type: w.type, id: w.id })));
}

/**
 * Báo "đang sửa" đơn type/id (repairs, services, quotations, cashbook, warranties...). label: mã đơn để hiện ra.
 * @returns {() => void} gọi khi đóng form
 */
export function watchEditing(type, id, label = "") {
  if (id === null || id === undefined || id === "") return () => {};
  const key = `${type}:${id}`;
  if (!watching.has(key)) {
    watching.set(key, { type, id, label, others: [] });
    getSocket()
      .then((s) => {
        sock = s;
        bind(s);
        if (watching.has(key)) s.emit("edit:start", { type, id });
      })
      .catch(() => {});
  }
  return () => {
    if (!watching.delete(key)) return;
    sock?.emit("edit:stop", { type, id });
    render();
  };
}
