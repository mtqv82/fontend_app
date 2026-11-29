export function renderWarranties(data) {
  const tb = document.getElementById("warranty-table-body");
  if (!tb) return;

  if (data.length === 0) {
    tb.innerHTML = `<tr><td colspan="7" style="text-align:center;">Không tìm thấy phiếu nào.</td></tr>`;
    return;
  }

  const fd = (d) => (d ? new Date(d).toLocaleDateString("vi-VN") : "---");

  const bdg = (s) => {
    let c = "ws-new";
    if (s === "Đang xử lý" || s === "Đang sửa chữa") c = "ws-processing";
    else if (s === "Đang gửi hãng") c = "ws-vendor";
    else if (s === "Đã trả khách" || s === "Đã xong") c = "ws-done";
    return `<span class="w-status-badge ${c}">${s}</span>`;
  };

  tb.innerHTML = data
    .map(
      (w) => `
    <tr>
        <td><span class="w-code">${w.ticket_code}</span></td>
        <td><span class="w-text-main">${w.customer_name}</span><span class="w-text-sub">${w.customer_phone}</span></td>
        <td><span class="w-text-main">${w.product_name}</span><span class="w-text-sn">S/N: ${w.serial_number || "---"}</span></td>
        <td><span class="w-error-msg">${w.issue_description}</span><span class="w-text-sub">${w.note || "..."}</span></td>
        <td><span class="w-text-main">Nhận: ${fd(w.receive_date)}</span><span class="w-text-sub">Hẹn: ${fd(w.return_date)}</span></td>
        <td style="text-align: center;">${bdg(w.status)}</td>
        <td style="text-align: center;">
            <button type="button" class="w-btn-edit btn-edit-warranty" data-id="${w.id}">
                <i class="fa-solid fa-pen"></i>
            </button>
        </td>
    </tr>
  `,
    )
    .join("");
}
