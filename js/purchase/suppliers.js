// Tab "Nhà cung cấp"
import { fetchSuppliers, addSupplier, updateSupplierField, deleteSupplier, paySupplier } from "../api/purchases.js";
import { askPayment } from "./pay-dialog.js";
import { showCustomAlert, showConfirm } from "../alert.js";
import { escapeHtml, fmtMoney, fmtDate } from "../utils/utils.js";

const $ = (id) => document.getElementById(id);
let all = [];

export function initSuppliers() {
  $("sup-add").addEventListener("click", onAdd);
  $("sup-name").addEventListener("keydown", (e) => e.key === "Enter" && onAdd());
  $("sup-search").addEventListener("input", render);

  const tbody = $("sup-tbody");
  tbody.addEventListener("dblclick", (e) => {
    const td = e.target.closest("td[data-field]");
    if (td && !td.querySelector("input")) startEdit(td);
  });
  tbody.addEventListener("click", async (e) => {
    const payBtn = e.target.closest("[data-pay]");
    if (payBtn) return onPay(Number(payBtn.dataset.pay));
    const btn = e.target.closest("[data-del]");
    if (!btn) return;
    const s = all.find((x) => x.id === Number(btn.dataset.del));
    if (!s) return;
    const ok = await showConfirm({ title: "Xóa nhà cung cấp?", message: s.name, confirmText: "Xóa", type: "danger" });
    if (!ok) return;
    try {
      await deleteSupplier(s.id);
      await loadSuppliers();
    } catch (err) {
      showCustomAlert(err.message, "error");
    }
  });
}

export async function loadSuppliers() {
  try {
    all = await fetchSuppliers();
  } catch (err) {
    all = [];
    showCustomAlert(err.message, "error");
  }
  render();
}

function render() {
  const q = $("sup-search").value.trim().toLowerCase();
  const rows = all.filter((s) => !q || `${s.name} ${s.phone || ""} ${s.address || ""}`.toLowerCase().includes(q));
  $("sup-count").textContent = rows.length;
  const tbody = $("sup-tbody");
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="empty-state">Chưa có nhà cung cấp. NCC cũng tự được thêm khi lưu phiếu nhập.</td></tr>`;
    return;
  }
  const cell = (s, f) => `<td class="sup-editable" data-id="${s.id}" data-field="${f}">${escapeHtml(s[f] || "")}</td>`;
  tbody.innerHTML = rows
    .map(
      (s) => `<tr>
        ${cell(s, "name").replace("<td ", '<td style="font-weight:600" ')}
        ${cell(s, "phone")}${cell(s, "address")}${cell(s, "note")}
        <td class="po-num">${s.po_count}</td>
        <td class="po-num">${fmtMoney(s.total_purchased)}</td>
        <td class="po-num ${Number(s.total_debt) > 0 ? "po-debt" : ""}">${fmtMoney(s.total_debt)}</td>
        <td>${s.last_purchase_at ? fmtDate(s.last_purchase_at) : "—"}</td>
        <td>${Number(s.total_debt) > 0 ? `<button class="btn btn-light" data-pay="${s.id}">Trả nợ</button>` : ""}${Number(s.po_count) === 0 ? `<button class="po-remove" data-del="${s.id}" title="Xóa"><i class="fa-solid fa-trash"></i></button>` : ""}</td>
      </tr>`,
    )
    .join("");
}

function startEdit(td) {
  const old = td.textContent;
  td.innerHTML = `<input class="inline-edit-input" style="min-width:140px" value="${escapeHtml(old)}" />`;
  const input = td.querySelector("input");
  input.focus();
  input.select();
  let done = false;
  const finish = async (saveIt) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (!saveIt || v === old) return render();
    try {
      await updateSupplierField(td.dataset.id, td.dataset.field, v);
      await loadSuppliers();
    } catch (err) {
      showCustomAlert(err.message, "error");
      render();
    }
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
}

async function onPay(id) {
  const s = all.find((x) => x.id === id);
  if (!s) return;
  const data = await askPayment(`Trả nợ ${s.name}`, Number(s.total_debt));
  if (!data) return;
  try {
    const res = await paySupplier(id, data);
    showCustomAlert(res.message, "success");
    await loadSuppliers();
  } catch (err) {
    showCustomAlert(err.message, "error", "Không trả được");
  }
}

async function onAdd() {
  const name = $("sup-name").value.trim();
  if (!name) return $("sup-name").focus();
  try {
    await addSupplier({ name, phone: $("sup-phone").value.trim(), address: $("sup-address").value.trim() });
    ["sup-name", "sup-phone", "sup-address"].forEach((id) => ($(id).value = ""));
    await loadSuppliers();
  } catch (err) {
    showCustomAlert(err.message, "error");
  }
}
