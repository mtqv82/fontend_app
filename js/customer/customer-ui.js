import { escapeHtml, fmtMoney } from "../utils/utils.js";
import { attachCustomerDoubleEdit } from "./customer-edit.js";
import { initCustomerHistoryEventInList } from "./customer-history.js";

const set = (id, v) => {
  const el = document.getElementById(id);
  if (el) el.textContent = v;
};

function relDate(d) {
  if (!d) return "";
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
  if (days <= 0) return "hôm nay";
  if (days === 1) return "hôm qua";
  if (days < 30) return `${days} ngày trước`;
  if (days < 365) return `${Math.floor(days / 30)} tháng trước`;
  return new Date(d).toLocaleDateString("vi-VN");
}

const AVATAR_COLORS = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#14b8a6"];

export function renderCustomerTable(filteredData, allData, refreshCallback) {
  const tbody = document.getElementById("customer-tbody");
  if (!tbody) return;

  // Thống kê trên toàn bộ khách (không tính hồ sơ chung "Khách lẻ")
  const real = allData.filter((c) => c.customer_code !== "KH-LE");
  const dealers = real.filter((c) => c.type === "Khách thợ").length;
  const debtors = allData.filter((c) => Number(c.total_debt) > 0);
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const newThisMonth = real.filter((c) => c.created_at && new Date(c.created_at) >= monthStart).length;
  set("total-customers", real.length);
  set("cx-new-month", newThisMonth ? `+${newThisMonth} khách mới tháng này` : "");
  set("total-dealers", dealers);
  set("total-retail", `${real.length - dealers} khách lẻ`);
  set("cx-total-spent", fmtMoney(allData.reduce((s, c) => s + Number(c.total_spent || 0), 0)) + " ₫");
  set("cx-total-orders", `${allData.reduce((s, c) => s + Number(c.order_count || 0), 0)} đơn hàng`);
  set("cx-total-debt", fmtMoney(debtors.reduce((s, c) => s + Number(c.total_debt), 0)) + " ₫");
  set("cx-debtor-count", debtors.length ? `${debtors.length} khách chưa trả hết` : "Không ai nợ");
  set("showing-customers", `${filteredData.length} / ${allData.length}`);
  const counts = { all: allData.length, "Khách lẻ": allData.filter((c) => c.type === "Khách lẻ").length, "Khách thợ": allData.filter((c) => c.type === "Khách thợ").length, debt: debtors.length };
  document.querySelectorAll(".cx-page [data-count]").forEach((s) => (s.textContent = counts[s.dataset.count] ?? 0));

  if (!filteredData.length) {
    tbody.innerHTML = '<tr><td colspan="7"><div class="qp-empty"><i class="fa-solid fa-user-slash"></i><p>Không tìm thấy khách hàng nào</p></div></td></tr>';
    return;
  }

  tbody.innerHTML = filteredData
    .map((c) => {
      const walkIn = c.customer_code === "KH-LE";
      const dealer = c.type === "Khách thợ";
      const debt = Number(c.total_debt) || 0;
      const color = AVATAR_COLORS[c.id % AVATAR_COLORS.length];
      const initial = escapeHtml((c.name || "?").trim().charAt(0).toUpperCase());
      return `<tr class="${walkIn ? "cx-walkin" : ""} ${debt > 0 ? "has-debt" : ""}">
        <td>
          <div class="cx-who">
            <div class="cx-avatar" style="background:${color}">${walkIn ? '<i class="fa-solid fa-store"></i>' : initial}</div>
            <div>
              <span class="editable-cell cx-name" data-id="${c.id}" data-field="name" title="Nhấp đúp để sửa">${escapeHtml(c.name)}</span>
              <div class="cx-code">${escapeHtml(c.customer_code)}${walkIn ? " · hồ sơ chung cho khách vãng lai" : ""}</div>
            </div>
          </div>
        </td>
        <td>
          <div class="editable-cell cx-phone" data-id="${c.id}" data-field="phone" title="Nhấp đúp để sửa">${
            c.phone ? `<i class="fa-solid fa-phone"></i> ${escapeHtml(c.phone)}` : '<em class="qp-muted">+ SĐT</em>'
          }</div>
          <div class="editable-cell cx-addr" data-id="${c.id}" data-field="address" title="Nhấp đúp để sửa">${
            c.address ? `<i class="fa-solid fa-location-dot"></i> ${escapeHtml(c.address)}` : '<em class="qp-muted">+ địa chỉ</em>'
          }</div>
        </td>
        <td>
          <span class="editable-cell" data-id="${c.id}" data-field="type" title="Nhấp đúp để đổi">
            <span class="cx-type ${dealer ? "dealer" : "retail"}"><i class="fa-solid ${dealer ? "fa-screwdriver-wrench" : "fa-user"}"></i> ${dealer ? "Thợ / Đại lý" : "Khách lẻ"}</span>
          </span>
        </td>
        <td><div class="editable-cell cx-note" data-id="${c.id}" data-field="note" title="Nhấp đúp để sửa">${escapeHtml(c.note) || '<em class="qp-muted">+ ghi chú</em>'}</div></td>
        <td class="num">
          <b>${fmtMoney(c.total_spent)} ₫</b>
          <div class="qp-muted cx-sub">${Number(c.order_count) || 0} đơn${c.last_order_at ? " · " + relDate(c.last_order_at) : ""}</div>
        </td>
        <td class="num">${debt > 0 ? `<span class="qp-pill debt">${fmtMoney(debt)} ₫</span>` : '<span class="cx-nodebt">—</span>'}</td>
        <td class="qp-actions">
          <button class="qp-btn qp-btn-ghost qp-btn-sm btn-history btn-view-cus-history" data-id="${c.id}" data-phone="${escapeHtml(c.phone)}" title="Xem lịch sử mua, trả hàng">
            <i class="fa-solid fa-clock-rotate-left"></i> ${Number(c.order_count) || 0} đơn
          </button>
          ${debt > 0 && !walkIn ? `<button class="qp-icon-btn danger" data-cx-pay="${c.id}" title="Thu nợ"><i class="fa-solid fa-hand-holding-dollar"></i></button>` : ""}
        </td>
      </tr>`;
    })
    .join("");

  attachCustomerDoubleEdit(allData, refreshCallback);
  initCustomerHistoryEventInList();
}
