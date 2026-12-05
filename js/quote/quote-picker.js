// HỘP CHỌN HÀNG cho 1 ô linh kiện: tìm không dấu, lọc còn hàng, đánh dấu món không tương thích
import { escapeHtml, fmtMoney } from "../utils/utils.js";
import { norm, slotOf, slotHasCategory, canonCategory, detectSpec, specLabel, incompatReason } from "./compat.js";

const e = escapeHtml;
let prefs = { inStock: true, hideBad: true, sort: "price" };

/**
 * opts = { slotKey | null (tìm mọi món), products, items (cấu hình hiện tại), priceOf(p), replaceSlot }
 * -> Promise<product | null>
 */
export function openPicker({ slotKey, products, items, priceOf, replaceSlot }) {
  return new Promise((resolve) => {
    const slot = slotKey ? slotOf(slotKey) : null;
    const pool = products.filter((p) => slotHasCategory(slot, p.category));
    const cats = [...new Set(pool.map((p) => canonCategory(p.category)).filter(Boolean))];
    let cat = "";
    let rows = [];
    let focus = 0;

    // Tính sẵn lý do không tương thích (chỉ khi cấu hình có CPU/Main/RAM)
    const reason = new Map();
    for (const p of pool) {
      const r = incompatReason({ name: p.name, category: p.category, slot: slotKey }, items, replaceSlot);
      if (r) reason.set(p.id, r);
    }
    const isBad = (p) => reason.get(p.id)?.hard === true;
    const badCount = pool.filter(isBad).length;
    const okInStock = pool.filter((p) => !isBad(p) && Number(p.stock) > 0).length;

    const m = document.createElement("div");
    m.className = "qp-modal qt-pmodal";
    m.innerHTML = `<div class="qp-modal-box qt-pbox" role="dialog" aria-modal="true">
      <div class="qp-modal-head">
        <span><i class="fa-solid ${slot?.icon || "fa-magnifying-glass"}"></i> ${slot ? `Chọn ${e(slot.label)}` : "Tìm hàng trong kho"}</span>
        <button type="button" class="qp-icon-btn" data-x title="Đóng (Esc)"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="qt-pick-tools">
        <div class="qp-search"><i class="fa-solid fa-magnifying-glass"></i><input type="text" data-q placeholder="Gõ tên, mã... (không cần dấu)" autocomplete="off" /></div>
        <label><input type="checkbox" data-stock ${prefs.inStock ? "checked" : ""}/> Chỉ hàng còn</label>
        ${badCount ? `<label title="Bỏ chọn để xem cả món không chạy được với cấu hình đang chọn"><input type="checkbox" data-hide ${prefs.hideBad ? "checked" : ""}/> Chỉ món tương thích <span class="qt-pick-count">${okInStock} hợp / ${badCount} không hợp</span></label>` : ""}
        <select class="qp-select-sm" data-sort>
          <option value="price">Giá thấp → cao</option>
          <option value="price-desc">Giá cao → thấp</option>
          <option value="name">Tên A → Z</option>
          <option value="stock">Tồn nhiều nhất</option>
        </select>
      </div>
      ${cats.length > 1 ? `<div class="qt-pick-cats"><div class="qp-chips" data-cats><button type="button" class="active" data-cat="">Tất cả</button>${cats.map((c) => `<button type="button" data-cat="${e(c)}">${e(c)}</button>`).join("")}</div></div>` : ""}
      <div class="qt-pick-list" data-list></div>
    </div>`;
    document.body.appendChild(m);
    requestAnimationFrame(() => m.classList.add("show"));

    const $ = (sel) => m.querySelector(sel);
    const qInput = $("[data-q]");
    $("[data-sort]").value = prefs.sort;

    const render = () => {
      const tokens = norm(qInput.value).split(/\s+/).filter(Boolean);
      rows = pool.filter((p) => {
        if (cat && canonCategory(p.category) !== cat) return false;
        if (prefs.inStock && !(Number(p.stock) > 0)) return false;
        if (prefs.hideBad && isBad(p)) return false;
        if (!tokens.length) return true;
        const hay = norm(`${p.name} ${p.sku} ${p.brand || ""} ${p.category || ""}`);
        return tokens.every((t) => hay.includes(t));
      });
      const s = prefs.sort;
      rows.sort((a, b) => {
        // Món hợp lên trước
        // Hợp -> cần lưu ý -> không hợp
        const rank = (p) => (isBad(p) ? 2 : reason.has(p.id) ? 1 : 0);
        const bad = rank(a) - rank(b);
        if (bad) return bad;
        if (s === "name") return a.name.localeCompare(b.name, "vi");
        if (s === "stock") return Number(b.stock) - Number(a.stock);
        const pa = priceOf(a) || Infinity;
        const pb = priceOf(b) || Infinity;
        return s === "price-desc" ? (pb === Infinity ? -1 : pa === Infinity ? 1 : pb - pa) : pa - pb;
      });
      focus = Math.min(focus, Math.max(rows.length - 1, 0));
      const list = $("[data-list]");
      if (!rows.length) {
        list.innerHTML = `<div class="qt-pick-empty"><i class="fa-solid fa-box-open" style="font-size:28px"></i><br/>${prefs.hideBad && badCount ? "Trong kho không có món nào tương thích với cấu hình đang chọn.<br/><small>Bỏ chọn “Chỉ món tương thích” để xem tất cả.</small>" : `Không có hàng phù hợp${prefs.inStock ? " (đang ẩn hàng hết)" : ""}.`}</div>`;
        return;
      }
      list.innerHTML = rows
        .slice(0, 250)
        .map((p, i) => {
          const price = priceOf(p);
          const why = reason.get(p.id);
          const bad = why?.hard;
          const spec = specLabel(detectSpec(p));
          const st = Number(p.stock) || 0;
          return `<div class="qt-pick-row ${bad ? "bad" : ""} ${i === focus ? "focus" : ""}" data-i="${i}">
            <div>
              <b>${e(p.name)}</b>
              <div class="sub"><span>${e(p.sku)}</span>${!slot?.cats || cats.length > 1 ? `<span>${e(p.category || "")}</span>` : ""}${spec ? `<span class="qt-spec">${e(spec)}</span>` : ""}${p.item_condition ? `<span>${e(p.item_condition)}</span>` : ""}${p.warranty ? `<span>BH ${e(p.warranty)}</span>` : ""}</div>
              ${why ? `<div class="why ${bad ? "" : "soft"}"><i class="fa-solid ${bad ? "fa-circle-xmark" : "fa-triangle-exclamation"}"></i> ${e(why.text)}</div>` : ""}
            </div>
            <div class="stk ${st <= 0 ? "out" : ""}">${st <= 0 ? "Hết hàng" : `Tồn ${st}`}</div>
            <div class="prc">${price ? fmtMoney(price) : "<span style='color:#d97706'>Chưa có giá</span>"}${Number(p.dealer_price) && Number(p.retail_price) ? `<small>Lẻ ${fmtMoney(p.retail_price)} · Thợ ${fmtMoney(p.dealer_price)}</small>` : ""}</div>
          </div>`;
        })
        .join("");
    };

    const close = (val) => {
      document.removeEventListener("keydown", onKey, true);
      m.classList.remove("show");
      setTimeout(() => m.remove(), 150);
      resolve(val);
    };
    const moveFocus = (d) => {
      if (!rows.length) return;
      focus = Math.max(0, Math.min(rows.length - 1, focus + d));
      m.querySelectorAll(".qt-pick-row").forEach((r) => r.classList.toggle("focus", Number(r.dataset.i) === focus));
      m.querySelector(`.qt-pick-row[data-i="${focus}"]`)?.scrollIntoView({ block: "nearest" });
    };
    const onKey = (ev) => {
      if (ev.key === "Escape") {
        ev.stopPropagation();
        close(null);
      } else if (ev.key === "ArrowDown") {
        ev.preventDefault();
        moveFocus(1);
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        moveFocus(-1);
      } else if (ev.key === "Enter" && rows[focus]) {
        ev.preventDefault();
        close(rows[focus]);
      }
    };
    document.addEventListener("keydown", onKey, true);

    m.addEventListener("click", (ev) => {
      if (ev.target === m || ev.target.closest("[data-x]")) return close(null);
      const row = ev.target.closest(".qt-pick-row");
      if (row) return close(rows[Number(row.dataset.i)]);
      const c = ev.target.closest("[data-cat]");
      if (c) {
        cat = c.dataset.cat;
        m.querySelectorAll("[data-cat]").forEach((b) => b.classList.toggle("active", b === c));
        focus = 0;
        render();
      }
    });
    qInput.addEventListener("input", () => {
      focus = 0;
      render();
    });
    $("[data-stock]").addEventListener("change", (ev) => {
      prefs.inStock = ev.target.checked;
      render();
    });
    $("[data-hide]")?.addEventListener("change", (ev) => {
      prefs.hideBad = ev.target.checked;
      render();
    });
    $("[data-sort]").addEventListener("change", (ev) => {
      prefs.sort = ev.target.value;
      render();
    });

    render();
    setTimeout(() => qInput.focus(), 60);
  });
}
