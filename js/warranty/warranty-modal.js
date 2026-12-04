import { escapeHtml } from "../utils/utils.js";

export function openWrModal(data = null) {
  const modal = document.getElementById("wr-main-modal");
  if (!modal) return;

  modal.style.setProperty("display", "flex", "important");

  const suggestBox = document.getElementById("wr-cus-suggest");
  if (suggestBox) suggestBox.style.setProperty("display", "none", "important");

  const form = document.getElementById("wr-form");
  if (form) form.reset();

  const fmtD = (d) => {
    if (!d) return "";
    try {
      const parsed = new Date(d);
      return isNaN(parsed) ? "" : parsed.toISOString().split("T")[0];
    } catch (e) {
      return "";
    }
  };

  const title = document.getElementById("wr-title");

  if (data) {
    if (title)
      title.innerHTML = `<i class="fa-solid fa-shield-halved"></i> Cập nhật phiếu: ${escapeHtml(data.ticket_code)}`;
    document.getElementById("wr-id").value = data.id;
    document.getElementById("wr-cus-name").value = data.customer_name || "";
    document.getElementById("wr-cus-phone").value = data.customer_phone || "";
    document.getElementById("wr-product").value = data.product_name || "";
    document.getElementById("wr-serial").value = data.serial_number || "";
    document.getElementById("wr-receive-date").value = fmtD(data.receive_date);
    document.getElementById("wr-return-date").value = fmtD(data.return_date);
    document.getElementById("wr-issue").value = data.issue_description || "";
    document.getElementById("wr-note").value = data.note || "";
    document.getElementById("wr-status").value = data.status || "Mới tiếp nhận";
  } else {
    if (title)
      title.innerHTML = `<i class="fa-solid fa-shield-halved"></i> Phiếu Tiếp Nhận Bảo Hành`;
    document.getElementById("wr-id").value = "";

    const today = new Date().toISOString().split("T")[0];
    document.getElementById("wr-receive-date").value = today;
  }
}

export function showCustomerSuggest(val, allWarranties) {
  const suggestBox = document.getElementById("wr-cus-suggest");
  if (!suggestBox) return;

  const keyword = (val || "").toLowerCase().trim();
  const uniqueCustomers = [];
  const seen = new Set();

  allWarranties.forEach((w) => {
    if (w.customer_name && w.customer_phone) {
      const key = w.customer_phone.trim();
      if (!seen.has(key)) {
        if (
          !keyword ||
          w.customer_name.toLowerCase().includes(keyword) ||
          w.customer_phone.includes(keyword)
        ) {
          seen.add(key);
          uniqueCustomers.push({
            name: w.customer_name,
            phone: w.customer_phone,
          });
        }
      }
    }
  });

  if (uniqueCustomers.length > 0) {
    suggestBox.innerHTML = uniqueCustomers
      .map(
        (c) => `
      <div class="wr-suggest-item" data-name="${escapeHtml(c.name)}" data-phone="${escapeHtml(c.phone)}">
          <strong style="color: #e11d48;"><i class="fa-regular fa-user" style="margin-right:4px;"></i> ${escapeHtml(c.name)}</strong>
          <span style="color: #64748b; font-size: 12px;"><i class="fa-solid fa-phone" style="font-size: 10px; margin-right:4px;"></i> ${escapeHtml(c.phone)}</span>
      </div>
    `,
      )
      .join("");
    suggestBox.style.setProperty("display", "block", "important");
  } else {
    suggestBox.style.setProperty("display", "none", "important");
  }
}
