// PHIẾU XUẤT KHO KIÊM BẢO HÀNH: xem trước -> lưu -> in; in lại từ lịch sử
import { getSettings, fetchInvoiceDetail } from "./api.js";
import { escapeHtml, fmtMoney, moneyToWords } from "./utils/utils.js";
import { showCustomAlert } from "./alert.js";
import { printHtml } from "./utils/print.js";

const B = "border: 1px solid #00529c;";
const footRow = (label, value, style = "") =>
  `<tr><td colspan="4" style="${B} padding: 6px 12px; text-align: right; ${style}">${label}</td>
   <td style="${B} padding: 6px 12px; text-align: right; font-weight: 600; ${style}">${value}</td><td style="${B}"></td></tr>`;

/**
 * @param {object} o
 *  mode: "new" (xem trước, có nút lưu) | "reprint"
 *  invoiceId, createdAt
 *  items: [{name, serial_note, qty, price, warranty}]
 *  totals: {subTotal, discount, vatAmount, finalTotal, paymentMethod, note}
 *  customer: {cusName, cusPhone, cusAddress}
 *  debt: {paid, debt, previousDebt}
 *  onSave: async () => kết quả checkout ({invoiceId, paidAmount, debtAmount, previousDebt, totalDebt}) | ném lỗi
 *  onClose: () => void
 */
export async function openInvoiceModal(o) {
  const { mode = "new", items = [], totals = {}, customer = {}, onSave, onClose } = o;
  let state = { invoiceId: o.invoiceId || null, createdAt: o.createdAt || new Date(), debt: { ...(o.debt || {}) } };

  let container = document.getElementById("invoice-modal-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "invoice-modal-container";
    document.body.appendChild(container);
  }
  try {
    const res = await fetch("./components/invoice.html");
    if (!res.ok) throw new Error();
    container.innerHTML = await res.text();
  } catch {
    showCustomAlert("Không tải được mẫu hóa đơn (invoice.html).", "error");
    return;
  }
  const $ = (id) => document.getElementById(id);
  const modal = $("invoice-modal");
  modal.classList.add("active");

  // Thông tin cửa hàng
  let store = { name: "MÁY TÍNH QUỐC VƯỢNG" };
  try {
    store = { ...store, ...((await getSettings()) || {}) };
  } catch {}
  const setText = (id, v) => $(id) && ($(id).textContent = v || "");
  setText("inv-store-name", store.name);
  setText("inv-store-address", store.address);
  setText("inv-store-sales", store.phoneSales);
  setText("inv-store-warranty", store.phoneWarranty);
  setText("inv-store-fanpage", store.fanpage);
  setText("inv-store-fb", store.facebook);
  setText("inv-store-web", store.website);

  setText("inv-cus-name", customer.cusName || "Khách lẻ");
  setText("inv-cus-phone", customer.cusPhone);
  setText("inv-cus-address", customer.cusAddress);

  $("inv-table-body").innerHTML = items
    .map(
      (it, i) => `<tr>
        <td style="${B} padding: 6px 4px; text-align: center;">${i + 1}</td>
        <td style="${B} padding: 6px;">${escapeHtml(it.name)}${it.serial_note ? `<br><i style="font-size: 11px;">S/N: ${escapeHtml(it.serial_note)}</i>` : ""}</td>
        <td style="${B} padding: 6px; text-align: center;">${Number(it.qty)}</td>
        <td style="${B} padding: 6px; text-align: right;">${fmtMoney(it.price)}</td>
        <td style="${B} padding: 6px; text-align: right;">${fmtMoney(it.price * it.qty)}</td>
        <td style="${B} padding: 6px; text-align: center;">${escapeHtml(it.warranty)}</td>
      </tr>`,
    )
    .join("");

  setText("inv-words", `Bằng chữ: ${moneyToWords(totals.finalTotal)}`);
  setText("inv-note", totals.note ? `Ghi chú: ${totals.note}` : "");

  const terms = String(store.warranty_terms || "")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => `<p style="margin: 2px 0;">${escapeHtml(l)}</p>`)
    .join("");
  $("inv-terms-box").innerHTML = terms
    ? `<p style="margin: 0 0 6px 0; font-weight: bold; text-decoration: underline;">Hình thức bảo hành:</p>${terms}`
    : "";

  // Số HĐ, ngày, phần tổng tiền + công nợ (vẽ lại sau khi lưu)
  const renderDynamic = () => {
    const d = new Date(state.createdAt);
    setText("inv-date-d", String(d.getDate()).padStart(2, "0"));
    setText("inv-date-m", String(d.getMonth() + 1).padStart(2, "0"));
    setText("inv-date-y", String(d.getFullYear()).slice(-2));
    setText("inv-no", state.invoiceId ? String(state.invoiceId) : "(chưa lưu)");

    let f = "";
    if (Number(totals.discount) > 0) f += footRow("Giảm giá / Chiết khấu:", `- ${fmtMoney(totals.discount)}`);
    if (Number(totals.vatAmount) > 0) f += footRow("Thuế VAT (1.5%):", `+ ${fmtMoney(totals.vatAmount)}`);
    f += footRow(
      `Tổng cộng${totals.paymentMethod ? ` (${escapeHtml(totals.paymentMethod)})` : ""}:`,
      fmtMoney(totals.finalTotal),
      "font-weight: bold; color: #dc2626; font-size: 15px; padding: 9px 12px;",
    );
    const debt = Number(state.debt.debt) || 0;
    const prev = Number(state.debt.previousDebt) || 0;
    if (debt > 0) {
      f += footRow("Khách đã trả:", fmtMoney(state.debt.paid ?? Number(totals.finalTotal) - debt));
      f += footRow("Còn nợ đơn này:", fmtMoney(debt), "color: #dc2626;");
    }
    if (prev > 0) {
      f += footRow("Nợ cũ:", fmtMoney(prev));
      f += footRow("TỔNG NỢ HIỆN TẠI:", fmtMoney(prev + debt), "font-weight: bold; color: #dc2626;");
    }
    $("inv-table-foot").innerHTML = f;

    const saved = !!state.invoiceId;
    const status = $("inv-status");
    status.className = "qp-inv-badge " + (saved ? "saved" : "draft");
    status.innerHTML = saved
      ? `<i class="fa-solid fa-circle-check"></i> ${mode === "reprint" ? "In lại" : "Đã lưu"} hóa đơn #${state.invoiceId}`
      : `<i class="fa-solid fa-eye"></i> Xem trước — chưa lưu`;
    $("btn-save-invoice").hidden = saved;
    $("btn-save-print-invoice").hidden = saved;
    $("btn-print-invoice").hidden = !saved;
  };
  renderDynamic();

  const print = () =>
    printHtml(`Hóa đơn ${state.invoiceId || ""}`, $("print-area").innerHTML, {
      css: `body { color: #00529c; } table { font-size: 13px; } th, td { border: 1px solid #00529c !important; padding: 6px; } th { background: #e6f2ff !important; }`,
    });

  const close = () => {
    document.removeEventListener("keydown", onKey);
    modal.classList.remove("active");
    container.innerHTML = "";
    onClose?.(state);
  };
  const save = async (andPrint) => {
    if (typeof onSave !== "function") return;
    const btns = [$("btn-save-invoice"), $("btn-save-print-invoice")];
    btns.forEach((b) => (b.disabled = true));
    const label = $("btn-save-print-invoice").innerHTML;
    $(andPrint ? "btn-save-print-invoice" : "btn-save-invoice").innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang lưu...';
    try {
      const r = await onSave();
      state.invoiceId = r.invoiceId;
      state.createdAt = new Date();
      state.debt = {
        paid: r.paidAmount,
        debt: r.debtAmount,
        previousDebt: r.previousDebt,
      };
      renderDynamic();
      if (andPrint) print();
    } catch (err) {
      showCustomAlert(err.message, "error");
      btns.forEach((b) => (b.disabled = false));
      $("btn-save-print-invoice").innerHTML = label;
      $("btn-save-invoice").innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Lưu đơn';
    }
  };
  const onKey = (e) => {
    if (e.key === "Escape") close();
    else if (e.key === "Enter" && !e.repeat) {
      e.preventDefault();
      if (!state.invoiceId && mode === "new") save(true);
      else print();
    }
  };
  document.addEventListener("keydown", onKey);

  $("btn-close-invoice").addEventListener("click", close);
  $("btn-cancel-invoice").addEventListener("click", close);
  $("btn-print-invoice").addEventListener("click", print);
  $("btn-save-invoice").addEventListener("click", () => save(false));
  $("btn-save-print-invoice").addEventListener("click", () => save(true));
  modal.addEventListener("mousedown", (e) => e.target === modal && state.invoiceId && close());
  return { close };
}

/** In lại hóa đơn đã lưu (từ danh sách hóa đơn / công nợ) */
export async function reprintInvoice(invoiceId) {
  const rows = await fetchInvoiceDetail(invoiceId);
  if (!rows?.length) return showCustomAlert("Không tìm thấy hóa đơn #" + invoiceId, "error");
  const h = rows[0];
  const items = rows
    .filter((r) => r.detail_id && Number(r.qty) > 0)
    .map((r) => ({ name: r.product_name, serial_note: r.serials || "", qty: Number(r.qty), price: Number(r.price), warranty: r.warranty || "" }));
  const debt = Number(h.debt_amount) || 0;
  const walkIn = h.customer_code === "KH-LE";
  return openInvoiceModal({
    mode: "reprint",
    invoiceId: h.id,
    createdAt: h.created_at,
    items,
    totals: {
      subTotal: Number(h.sub_total),
      discount: Number(h.discount),
      vatAmount: Number(h.vat_amount),
      finalTotal: Number(h.final_total),
      paymentMethod: h.payment_method,
      note: h.invoice_note,
    },
    customer: { cusName: h.customer_name, cusPhone: h.customer_phone, cusAddress: h.customer_address },
    debt: {
      paid: Number(h.paid_amount),
      debt,
      previousDebt: walkIn ? 0 : Math.max(Number(h.customer_total_debt) - debt, 0),
    },
  });
}
