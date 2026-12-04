import { fetchInvoices, updateInvoiceField } from "./../api.js";
import { escapeHtml } from "../utils/utils.js";
import { renderInvoiceTable } from "./pos-history-ui.js";
import { exportInvoicesToCsv } from "./pos-history-export.js";
import { showCustomAlert } from "../alert.js";
let currentInvoiceRows = [];

export function initPosHistory() {
  const tabHistory = document.getElementById("tab-pos-history");
  const filterBtn = document.querySelector(
    "#pos-history-view button.btn-light",
  );
  const searchInput = document.querySelector(
    '#pos-history-view input[type="text"]',
  );
  const dateInputs = document.querySelectorAll(
    '#pos-history-view input[type="date"]',
  );
  const exportBtn = document.querySelector(
    "#pos-history-view .btn-green, #pos-history-view button[class*='excel']",
  );

  const fromDateInput = dateInputs[0] || null;
  const toDateInput = dateInputs[1] || null;

  const loadHistory = async () => {
    const tbody = document.querySelector("#pos-history-view tbody");
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="16" style="text-align:center; padding: 24px; color:#64748b;">Đang tải danh sách hóa đơn...</td></tr>`;
    }

    const filters = {
      fromDate: fromDateInput?.value || "",
      toDate: toDateInput?.value || "",
      keyword: searchInput?.value.trim() || "",
    };

    currentInvoiceRows = await fetchInvoices(filters);
    renderInvoiceTable(currentInvoiceRows);
  };

  if (tabHistory) tabHistory.addEventListener("click", loadHistory);
  if (filterBtn) filterBtn.addEventListener("click", loadHistory);

  if (searchInput) {
    let debounceTimer;
    searchInput.addEventListener("input", () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(loadHistory, 250);
    });
  }

  if (exportBtn) {
    exportBtn.addEventListener("click", () =>
      exportInvoicesToCsv(currentInvoiceRows),
    );
  }

  window.addEventListener("refreshInvoiceHistory", loadHistory);

  // KẾT THÚC PHẦN LOAD DATA - BẮT ĐẦU PHẦN EDIT INLINE
  const historyContainer = document.querySelector("#pos-history-view");
  if (historyContainer) {
    historyContainer.addEventListener("dblclick", (e) => {
      const cell = e.target.closest(".editable-cell");
      if (!cell) return;

      // Nếu ô này đang được sửa rồi thì thôi không tạo thêm input nữa
      if (cell.querySelector(".edit-input-inline")) return;

      const currentVal = cell.dataset.val || "";
      const displayEl = cell.querySelector(".cell-content");

      // Ẩn text cũ đi
      if (displayEl) displayEl.style.display = "none";

      // Tạo ô input mới chèn thẳng vào trong td
      const input = document.createElement("input");
      input.type = "text";
      input.value = currentVal;
      input.className = "edit-input-inline";
      input.style.cssText =
        "width: 100%; min-width: 100px; padding: 6px 8px; border: 2px solid #3b82f6; border-radius: 4px; font-size: 13px; outline: none; color: #0f172a; box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.2); background: #fff;";

      cell.appendChild(input);

      // Focus và bôi đen toàn bộ chữ để tiện gõ đè
      input.focus();
      input.select();

      // Hàm xử lý lưu
      // Hàm xử lý lưu
      const saveEdit = async () => {
        // Tránh lưu 2 lần (do sự kiện blur và enter đá nhau)
        if (!input.parentNode) return;

        const newVal = input.value.trim();

        // Hủy ô input
        input.remove();

        // Hiện lại text
        if (displayEl) {
          displayEl.style.display = "block";

          if (newVal !== currentVal) {
            try {
              cell.dataset.val = newVal;

              // Tùy biến text hiển thị nếu rỗng
              let displayHtml = escapeHtml(newVal);
              if (newVal === "") {
                if (cell.dataset.field === "invoice_note")
                  displayHtml =
                    "<em style='color:#cbd5e1;'>Thêm ghi chú...</em>";
                else displayHtml = "<em style='color:#cbd5e1;'>---</em>";
              }

              displayEl.innerHTML = displayHtml;
              displayEl.title = newVal;

              // 1. GỌI API LƯU VÀO DATABASE
              const result = await updateInvoiceField(
                cell.dataset.id,
                cell.dataset.field,
                newVal,
              );

              if (!result || !result.success) {
                throw new Error(result?.error || "Lỗi không xác định");
              }
              showCustomAlert("Cập nhật thông tin thành công!", "success");
              // 2. KÍCH HOẠT TÍNH TOÁN LẠI (TẢI LẠI BẢNG)
              // Chỉ tải lại bảng nếu trường vừa sửa liên quan đến Toán học (Tiền, Số lượng)
              const mathFields = ["qty", "price", "discount", "cost_price"];
              if (mathFields.includes(cell.dataset.field)) {
                console.log(
                  "Đã cập nhật dữ liệu liên quan đến tiền, đang tải lại bảng...",
                );
                window.dispatchEvent(new Event("refreshInvoiceHistory"));
              }
            } catch (error) {
              alert("Lỗi khi lưu dữ liệu: " + error.message);
              // Rollback lại UI nếu Backend báo lỗi
              cell.dataset.val = currentVal;
              displayEl.innerHTML =
                escapeHtml(currentVal) || "<em style='color:#cbd5e1;'>---</em>";
            }
          }
        }
      };

      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") saveEdit();
        if (ev.key === "Escape") {
          input.remove();
          if (displayEl) displayEl.style.display = "block";
        }
      });

      input.addEventListener("blur", saveEdit);
    });
  }
}
