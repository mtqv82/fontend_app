export function renderInvoiceTable(rows) {
  const tbody = document.querySelector("#pos-history-view tbody");
  if (!tbody) return;

  if (!rows || rows.length === 0) {
    // Giao diện khi trống dữ liệu
    tbody.innerHTML = `
      <tr>
        <td colspan="16" style="text-align:center; padding: 40px; color:#64748b; font-size: 15px;">
          <i class="fa-solid fa-box-open" style="font-size: 32px; display:block; margin-bottom: 12px; color: #cbd5e1;"></i> 
          Chưa có hóa đơn nào phù hợp!
        </td>
      </tr>`;
    return;
  }

  const fmtMoney = (n) => (Number(n) || 0).toLocaleString("vi-VN");
  const fmtDate = (d) => {
    if (!d) return "";
    const dt = new Date(d);
    if (isNaN(dt)) return d;
    const day = String(dt.getDate()).padStart(2, "0");
    const month = String(dt.getMonth() + 1).padStart(2, "0");
    const year = dt.getFullYear();
    return `${day}/${month}/${year}`;
  };

  // LOGIC FIX: Đảm bảo chiết khấu không bị trừ 2 lần cho cùng 1 hóa đơn
  const processedInvoices = new Set();

  tbody.innerHTML = rows
    .map((r) => {
      const qty = Number(r.qty) || 0;
      const price = Number(r.price) || 0;
      const cost = Number(r.cost_price) || 0;
      const lineTotal = price * qty;

      let discount = 0;
      if (!processedInvoices.has(r.invoice_id)) {
        discount = Number(r.discount) || 0;
        processedInvoices.add(r.invoice_id);
      }

      const remaining = Math.max(lineTotal - discount, 0);
      const profit = (price - cost) * qty - discount;

      // UI: Định dạng đẹp cho Tên Sản phẩm & Serial
      const itemDesc = r.serials
        ? `<span style="display:block; font-weight: 600; color: #1e293b; font-size: 13.5px;">${r.product_name}</span>
           <span style="font-size: 12px; color: #2563eb; background: #eff6ff; padding: 2px 6px; border-radius: 4px; margin-top: 4px; display: inline-block;">
             <i class="fa-solid fa-barcode"></i> S/N: ${r.serials}
           </span>`
        : `<span style="font-weight: 600; color: #1e293b; font-size: 13.5px;">${r.product_name}</span>`;

      // UI: Định dạng Badge cho Lãi/Lỗ
      const profitUI =
        profit > 0
          ? `<span style="background: #dcfce7; color: #15803d; padding: 4px 8px; border-radius: 6px; font-weight: bold; font-size: 13px;">+${fmtMoney(profit)}</span>`
          : profit < 0
            ? `<span style="background: #fee2e2; color: #b91c1c; padding: 4px 8px; border-radius: 6px; font-weight: bold; font-size: 13px;">${fmtMoney(profit)}</span>`
            : `<span style="background: #f1f5f9; color: #475569; padding: 4px 8px; border-radius: 6px; font-weight: bold; font-size: 13px;">0</span>`;

      return `
      <tr style="border-bottom: 1px solid #e2e8f0;">
        <td style="padding: 14px 10px; color: #64748b; font-size: 13px;">${fmtDate(r.created_at)}</td>
        <td style="padding: 14px 10px;"><span style="font-weight: bold; color: #4338ca;">${r.customer_name || "Khách lẻ"}</span></td>
        <td style="padding: 14px 10px; color: #475569; font-size: 13px;">${r.customer_phone || "---"}</td>
        <td style="padding: 14px 10px; color: #475569; font-size: 13px;">${r.customer_address || "---"}</td>
        <td style="padding: 14px 10px;"><span style="background: #f8fafc; border: 1px solid #e2e8f0; padding: 3px 8px; border-radius: 4px; font-size: 12px; color: #64748b;">${r.category || "Linh kiện"}</span></td>
        <td style="padding: 14px 10px;">${itemDesc}</td>
        <td style="padding: 14px 10px; text-align:center; font-weight: bold; color: #0f172a;">${qty}</td>
        <td style="padding: 14px 10px; text-align:right; color: #475569;">${fmtMoney(price)}</td>
        <td style="padding: 14px 10px; text-align:right; font-weight: 600; color: #0f172a;">${fmtMoney(lineTotal)}</td>
        <td style="padding: 14px 10px; text-align:right; color: ${discount > 0 ? "#ea580c" : "#94a3b8"}; font-size: 13px;">${discount > 0 ? "-" + fmtMoney(discount) : "0"}</td>
        <td style="padding: 14px 10px; text-align:right; font-weight: bold; color: #be123c; font-size: 14px;">${fmtMoney(remaining)}</td>
        <td style="padding: 14px 10px; text-align:center; font-size: 13px; color: #64748b;">${r.warranty || "---"}</td>
        <td style="padding: 14px 10px; font-size: 13px; color: #64748b;">${r.invoice_note || ""}</td>
        <td style="padding: 14px 10px; text-align:right; color: #94a3b8;">0</td>
        <td style="padding: 14px 10px; text-align:right; color: #94a3b8; font-size: 13px;">${fmtMoney(cost * qty)}</td>
        <td style="padding: 14px 10px; text-align:right;">${profitUI}</td>
      </tr>
    `;
    })
    .join("");
}
