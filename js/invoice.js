import { getSettings } from "./api.js";
import { escapeHtml } from "./utils/utils.js";

export async function openInvoiceModal(cart, totals, customer, options = {}) {
    try {
        const {
            isReprint = false,
            orderId = null,
            onSave = null
        } = options;

        let modalContainer = document.getElementById("invoice-modal-container");
        if (!modalContainer) {
            modalContainer = document.createElement("div");
            modalContainer.id = "invoice-modal-container";
            document.body.appendChild(modalContainer);
        }

        try {
            const res = await fetch('./components/invoice.html');
            if (!res.ok) throw new Error("Không tìm thấy file invoice.html");
            modalContainer.innerHTML = await res.text();
        } catch (e) {
            alert("Lỗi: Không tải được giao diện hóa đơn (invoice.html).");
            return;
        }

        const modal = document.getElementById("invoice-modal");
        if (!modal) {
            alert("Lỗi: File invoice.html tải thành công nhưng bên trong KHÔNG có thẻ nào mang id='invoice-modal'!");
            return;
        }

        modal.classList.add("active");
        modal.style.position = "fixed";
        Object.assign(modal.style, {
            top: "0", left: "0", width: "100vw", height: "100vh",
            backgroundColor: "rgba(15, 23, 42, 0.75)",
            backdropFilter: "blur(4px)", display: "flex",
            alignItems: "center", justifyContent: "center", zIndex: "999999"
        });

        let store = { name: "MÁY TÍNH QUỐC VƯỢNG", address: "", phoneSales: "", phoneWarranty: "", fanpage: "", facebook: "", website: "", warrantyTerms: "" };
        try {
            const dbSettings = await getSettings();
            if (dbSettings) {
                store = { ...store, ...dbSettings, warrantyTerms: dbSettings.warranty_terms || "" };
            }
        } catch (e) {
            console.warn("Lỗi lấy cấu hình DB");
        }

        document.getElementById("inv-store-name").textContent = store.name;
        
        const elAddress = document.getElementById("inv-store-address");
        if(elAddress) elAddress.textContent = store.address || "";
        
        const elSales = document.getElementById("inv-store-sales");
        if(elSales) elSales.textContent = store.phoneSales || "";
        
        const elWarranty = document.getElementById("inv-store-warranty");
        if(elWarranty) elWarranty.textContent = store.phoneWarranty || "";
        
        const elFanpage = document.getElementById("inv-store-fanpage");
        if(elFanpage) elFanpage.textContent = store.fanpage || "";
        
        const elFb = document.getElementById("inv-store-fb");
        if(elFb) elFb.textContent = store.facebook || "";
        
        const elWeb = document.getElementById("inv-store-web");
        if(elWeb) elWeb.textContent = store.website || "";

        const invoiceDate = new Date();
        document.getElementById("inv-date-d").textContent = invoiceDate.getDate().toString().padStart(2, "0");
        document.getElementById("inv-date-m").textContent = (invoiceDate.getMonth() + 1).toString().padStart(2, "0");
        document.getElementById("inv-date-y").textContent = String(invoiceDate.getFullYear()).slice(-2);
        
        const elNo = document.getElementById("inv-no");
        if(elNo) elNo.textContent = orderId || String(Date.now()).slice(-7);

        document.getElementById("inv-cus-name").textContent = customer.cusName || "Khách lẻ";
        
        const elCusPhone = document.getElementById("inv-cus-phone");
        if(elCusPhone) elCusPhone.textContent = customer.cusPhone || "";
        
        const elCusAddr = document.getElementById("inv-cus-address");
        if(elCusAddr) elCusAddr.textContent = customer.cusAddress || "";

        document.getElementById("inv-table-body").innerHTML = cart.map((item, index) => `
            <tr>
                <td style="border: 1px solid #00529c; padding: 6px 4px; text-align: center;">${index + 1}</td>
                <td style="border: 1px solid #00529c; padding: 6px;">${escapeHtml(item.name)} ${item.serial_note ? `<br><i style="font-size: 11px;">S/N: ${escapeHtml(item.serial_note)}</i>` : ""}</td>
                <td style="border: 1px solid #00529c; padding: 6px; text-align: center;">${item.qty}</td>
                <td style="border: 1px solid #00529c; padding: 6px; text-align: right;">${item.price.toLocaleString("vi-VN")}</td>
                <td style="border: 1px solid #00529c; padding: 6px; text-align: right;">${(item.price * item.qty).toLocaleString("vi-VN")}</td>
                <td style="border: 1px solid #00529c; padding: 6px; text-align: center;">${escapeHtml(item.warranty)}</td>
            </tr>`).join("");

        let tfootHtml = "";
        if (totals.discount > 0) {
            tfootHtml += `<tr><td colspan="4" style="border: 1px solid #00529c; padding: 8px 12px; text-align: right;">Giảm giá/Chiết khấu:</td><td style="border: 1px solid #00529c; padding: 8px 12px; text-align: right; font-weight: 500;">- ${totals.discount.toLocaleString("vi-VN")}</td><td></td></tr>`;
        }
        if (totals.vatAmount > 0) {
            tfootHtml += `<tr><td colspan="4" style="border: 1px solid #00529c; padding: 8px 12px; text-align: right;">Thuế VAT (1.5%):</td><td style="border: 1px solid #00529c; padding: 8px 12px; text-align: right; font-weight: 500;">+ ${totals.vatAmount.toLocaleString("vi-VN")}</td><td></td></tr>`;
        }

        const methodLabel = totals.paymentMethod ? ` (${totals.paymentMethod})` : "";
        tfootHtml += `<tr style="background-color: rgba(0, 82, 156, 0.02);"><td colspan="4" style="border: 1px solid #00529c; padding: 10px 15px; text-align: right; font-weight: bold;">Tổng cộng${methodLabel}:</td><td style="border: 1px solid #00529c; padding: 10px 12px; text-align: right; font-weight: bold; font-family: 'Segoe UI', cursive; color: #dc2626; font-size: 15px;">${totals.finalTotal.toLocaleString("vi-VN")}</td><td></td></tr>`;

        if (totals.debtAmount > 0) {
            const paid = totals.amountPaid ?? (totals.finalTotal - totals.debtAmount);
            tfootHtml += `<tr><td colspan="4" style="border: 1px solid #00529c; padding: 6px 12px; text-align: right;">Đã thanh toán:</td><td style="border: 1px solid #00529c; padding: 6px 12px; text-align: right; font-weight: 500;">${paid.toLocaleString("vi-VN")}</td><td></td></tr>`;
            tfootHtml += `<tr><td colspan="4" style="border: 1px solid #00529c; padding: 6px 12px; text-align: right; font-weight: bold; color: #dc2626;">Còn nợ lại:</td><td style="border: 1px solid #00529c; padding: 6px 12px; text-align: right; font-weight: bold; color: #dc2626;">${totals.debtAmount.toLocaleString("vi-VN")}</td><td></td></tr>`;
        }

        const tableFoot = document.getElementById("inv-table-foot");
        if(tableFoot) tableFoot.innerHTML = tfootHtml;

        const termsHtml = store.warrantyTerms
            ? store.warrantyTerms.split('\n').map(line => `<p style="margin: 2px 0;">${escapeHtml(line)}</p>`).join('')
            : '<p>- Chưa thiết lập điều khoản.</p>';
            
        const termsBox = document.getElementById("inv-terms-box");
        if(termsBox) termsBox.innerHTML = `<p style="margin: 0 0 6px 0; font-weight: bold; text-decoration: underline;">Hình thức bảo hành:</p>${termsHtml}`;

        const btnSave = document.getElementById("btn-save-invoice");
        if (isReprint && btnSave) {
            btnSave.style.display = 'none';
        }

        const closeModal = () => {
            modal.classList.remove("active");
            modal.style.display = "none";
        };
        
        document.getElementById("btn-close-invoice").addEventListener("click", closeModal);
        document.getElementById("btn-cancel-invoice").addEventListener("click", closeModal);

        document.getElementById("btn-print-invoice").addEventListener("click", () => {
            const printContent = document.getElementById("print-area").innerHTML;
            const printFrame = document.createElement("iframe");
            printFrame.style.display = "none";
            document.body.appendChild(printFrame);
            const doc = printFrame.contentWindow.document;
            doc.open();
            doc.write(`
                <html><head><title>In Hóa Đơn</title>
                <style>
                    @page { size: A5 portrait; margin: 8mm; }
                    body { font-family: Arial, sans-serif; color: #00529c !important; line-height: 1.4; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
                    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 13px; }
                    th, td { border: 1px solid #00529c !important; padding: 6px; }
                    th { background: #e6f2ff !important; }
                    img { max-width: 100%; height: auto; }
                </style></head>
                <body onload="window.print();">${printContent}</body></html>
            `);
            doc.close();
            setTimeout(() => document.body.removeChild(printFrame), 1000);
        });

        if (btnSave && !isReprint && typeof onSave === 'function') {
            btnSave.addEventListener("click", async () => {
                btnSave.disabled = true;
                btnSave.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang xử lý...';
                await onSave(closeModal, btnSave);
            });
        }
    } catch (errModal) {
        alert("Có lỗi lúc mở giao diện phiếu in:\n" + errModal.message);
        console.error(errModal);
    }
}