// Tab "Thẻ kho": lịch sử nhập - xuất - tồn từng sản phẩm
import { fetchStockMovements } from "../api/purchases.js";
import { escapeHtml } from "../utils/utils.js";
import { MOVEMENT_LABELS, attachProductSuggest, fmtDateTime } from "./shared.js";
import { openPurchaseDetail } from "./history.js";

const $ = (id) => document.getElementById(id);
let selected = null; // sản phẩm đang xem

export function initStockCard() {
  $("sc-type").innerHTML += Object.entries(MOVEMENT_LABELS)
    .map(([k, v]) => `<option value="${k}">${v}</option>`)
    .join("");

  const search = $("sc-search");
  attachProductSuggest(search, $("sc-suggest"), (p) => {
    selected = p;
    search.value = `${p.name} (${p.sku})`;
    loadStockCard();
  });
  search.addEventListener("input", () => {
    if (!search.value.trim() && selected) {
      selected = null;
      loadStockCard();
    }
  });
  ["sc-type", "sc-from", "sc-to"].forEach((id) => $(id).addEventListener("change", loadStockCard));

  $("sc-tbody").addEventListener("click", (e) => {
    const a = e.target.closest("[data-po]");
    if (a) openPurchaseDetail(Number(a.dataset.po));
  });
}

/** Mở thẻ kho của 1 sản phẩm (gọi từ nơi khác) */
export function showStockCardFor(product) {
  selected = product;
  $("sc-search").value = `${product.name} (${product.sku})`;
  loadStockCard();
}

export async function loadStockCard() {
  const tbody = $("sc-tbody");
  tbody.innerHTML = `<tr><td colspan="7" class="empty-state">Đang tải...</td></tr>`;
  $("sc-current").textContent = selected ? `Đang xem: ${selected.sku}` : "Toàn bộ kho (300 dòng gần nhất)";
  try {
    const rows = await fetchStockMovements({
      sku: selected?.sku,
      type: $("sc-type").value,
      from: $("sc-from").value,
      to: $("sc-to").value,
    });
    if (selected && rows.length) $("sc-current").textContent = `${selected.sku} · tồn hiện tại: ${rows[0].stock_after}`;
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-state">Chưa có biến động nào.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows
      .map((m) => {
        const plus = m.change_qty > 0;
        const ref =
          m.ref_type === "purchase" && m.ref_code
            ? `<a href="#" data-po="${m.ref_id}">${escapeHtml(m.ref_code)}</a>`
            : escapeHtml(m.ref_code || "");
        return `<tr>
          <td style="white-space:nowrap">${fmtDateTime(m.created_at)}</td>
          <td>${escapeHtml(m.product_name || "(đã xóa)")}<br><small>${escapeHtml(m.product_sku)}</small></td>
          <td><span class="sc-type">${MOVEMENT_LABELS[m.type] || escapeHtml(m.type)}</span></td>
          <td class="po-num ${plus ? "sc-plus" : "sc-minus"}">${plus ? "+" : ""}${m.change_qty}</td>
          <td class="po-num"><b>${m.stock_after}</b></td>
          <td>${ref}</td>
          <td><small>${escapeHtml(m.note || "")}</small></td>
        </tr>`;
      })
      .join("");
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state">${escapeHtml(err.message)}</td></tr>`;
  }
}
