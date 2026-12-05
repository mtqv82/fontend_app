import { importExcelApi, fetchCategories, fetchBrands } from "../api.js";
import { fetchSuppliers } from "../api/purchases.js";
import { escapeHtml } from "../utils/utils.js";
import { showCustomAlert, showConfirm } from "../alert.js";
import { loadAndRenderTable } from "../product.js";
import { initPosPage } from "../pos.js";
import { buildProductTemplate, readProductRows } from "./product-excel-template.js";

const TEMPLATE_FILE = "File_Mau_Nhap_Linh_Kien.xlsx";

export async function loadExcelModal() {
  try {
    const response = await fetch("./components/excel.html");
    const html = await response.text();
    document.getElementById("modal-excel-container").innerHTML = html;
    initExcelImport();
  } catch (error) {
    console.error("Lỗi khi tải Modal Excel:", error);
  }
}

// Danh sách cho sheet Danh_Sach của file mẫu. Lỗi hoặc quá 4 giây -> null, file mẫu vẫn tạo được.
async function loadList(fetcher) {
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 4000));
  try {
    const list = await Promise.race([fetcher(), timeout]);
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

const shortList = (items, max) =>
  items.length > max ? `${items.slice(0, max).join(", ")}... (tổng ${items.length})` : items.join(", ");

const RESULT_STYLES = {
  error: { background: "#fef2f2", color: "#b91c1c", border: "1px solid #fecaca" },
  warning: { background: "#fffbeb", color: "#92400e", border: "1px solid #fde68a" },
};

function initExcelImport() {
  const btnOpenImport = document.getElementById("btn-import-excel");
  const modalImport = document.getElementById("modal-import-excel");
  const btnCloseImport = document.getElementById("btn-close-import");
  const btnCancelImport = document.getElementById("btn-cancel-import");
  const btnConfirm = document.getElementById("btn-confirm-import");
  const btnDownloadTemplate = document.getElementById("btn-download-template");

  const uploadZone = document.getElementById("upload-zone");
  const fileInput = document.getElementById("input-excel-file");
  const uploadText = document.getElementById("upload-text");
  const resultBox = document.getElementById("import-excel-result");

  let selectedFile = null;
  let importing = false;

  if (!btnOpenImport || !modalImport) return;

  // Kết quả / lỗi hiện ngay trong hộp nhập, không tự ẩn (đủ thời gian đọc số dòng bị lỗi)
  const showResult = (type, text = "") => {
    if (!resultBox) return;
    resultBox.textContent = text;
    resultBox.style.display = text ? "block" : "none";
    Object.assign(resultBox.style, RESULT_STYLES[type] || {});
  };

  const setConfirmEnabled = (on) => {
    if (!btnConfirm) return;
    btnConfirm.disabled = !on;
    btnConfirm.style.opacity = on ? "1" : "0.5";
    btnConfirm.style.cursor = on ? "pointer" : "not-allowed";
  };

  // Sau mỗi lần nhập phải chọn lại file: bấm nhập lần nữa không bị cộng kho 2 lần,
  // và sửa file xong chọn lại là đọc bản mới.
  const resetFile = () => {
    selectedFile = null;
    if (fileInput) fileInput.value = "";
    if (uploadText) uploadText.innerHTML = "Nhấp vào đây để chọn file Excel";
    if (uploadZone) uploadZone.style.borderColor = "#cbd5e1";
    setConfirmEnabled(false);
  };

  if (btnDownloadTemplate) {
    btnDownloadTemplate.addEventListener("click", async () => {
      if (btnDownloadTemplate.disabled) return;
      btnDownloadTemplate.disabled = true;
      try {
        const [categories, brands, suppliers] = await Promise.all([
          loadList(fetchCategories),
          loadList(fetchBrands),
          loadList(fetchSuppliers),
        ]);
        XLSX.writeFile(buildProductTemplate({ categories, brands, suppliers }), TEMPLATE_FILE);
      } catch (error) {
        console.error("Lỗi tạo file mẫu:", error);
        showCustomAlert(`Không tạo được file mẫu: ${error.message}`, "error");
      } finally {
        btnDownloadTemplate.disabled = false;
      }
    });
  }

  btnOpenImport.addEventListener("click", () => {
    if (!importing) {
      resetFile();
      showResult();
    }
    modalImport.classList.add("active");
  });

  const closeModal = () => modalImport.classList.remove("active");
  if (btnCloseImport) btnCloseImport.addEventListener("click", closeModal);
  if (btnCancelImport) btnCancelImport.addEventListener("click", closeModal);
  if (uploadZone) uploadZone.addEventListener("click", () => !importing && fileInput.click());

  if (fileInput) {
    fileInput.addEventListener("change", (e) => {
      selectedFile = e.target.files[0];
      if (selectedFile) {
        showResult();
        if (uploadText)
          uploadText.innerHTML = `<span style="color: #10b981; font-weight: bold;"><i class="fa-solid fa-file-circle-check"></i> Đã chọn: ${escapeHtml(selectedFile.name)}</span>`;
        if (uploadZone) uploadZone.style.borderColor = "#10b981";
        setConfirmEnabled(true);
      }
    });
  }

  async function importWorkbook(data) {
    let parsed;
    try {
      parsed = readProductRows(XLSX.read(data, { type: "array" }));
    } catch (error) {
      return showResult("error", `Không đọc được file Excel: ${error.message}`);
    }
    const { sheetName, products, skippedRows, ignoredColumns, error } = parsed;
    if (error) return showResult("error", error);
    if (products.length === 0) {
      return showResult(
        "error",
        `Sheet "${sheetName}" chưa có dòng nào có Tên sản phẩm.` +
          (skippedRows.length ? `\nCác dòng có dữ liệu nhưng thiếu tên: ${shortList(skippedRows, 15)}` : ""),
      );
    }
    if (
      ignoredColumns.length &&
      !(await showConfirm({
        title: "Có cột không nhận ra",
        message: `Các cột sau không có trong mẫu nên sẽ bị bỏ qua: ${ignoredColumns.join(", ")}. Vẫn nhập?`,
        confirmText: "Vẫn nhập",
      }))
    ) {
      return showResult("warning", `Chưa nhập. Đổi tên các cột cho đúng file mẫu: ${ignoredColumns.join(", ")}`);
    }

    if (uploadText) uploadText.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Đang nhập ${products.length} dòng...`;
    const result = await importExcelApi(products);
    // Lỡ đóng hộp trong lúc đang nhập: lỗi / lưu ý thì mở lại cho xem
    const reopen = () => modalImport.classList.add("active");
    if (!result.ok) {
      reopen();
      const lines = result.errors || [];
      return showResult(
        "error",
        [result.error, ...lines.slice(0, 30), lines.length > 30 ? `... và ${lines.length - 30} lỗi khác` : ""]
          .filter(Boolean)
          .join("\n"),
      );
    }

    loadAndRenderTable();
    initPosPage();
    const notes = [];
    if (skippedRows.length) notes.push(`Bỏ qua dòng có dữ liệu nhưng thiếu Tên sản phẩm: ${shortList(skippedRows, 15)}`);
    if (ignoredColumns.length) notes.push(`Bỏ qua cột: ${ignoredColumns.join(", ")}`);
    if (result.skippedSerials.length) {
      notes.push(`Bỏ qua S/N đã có trong máy (không cộng tồn kho): ${shortList(result.skippedSerials, 20)}`);
    }
    if (notes.length) {
      reopen();
      showResult("warning", [result.message, ...notes].join("\n")); // để hộp mở cho đọc hết
    } else {
      closeModal();
      showCustomAlert(result.message, "success");
    }
  }

  if (btnConfirm) {
    btnConfirm.addEventListener("click", () => {
      if (!selectedFile || importing) return;
      importing = true;
      setConfirmEnabled(false);
      const reader = new FileReader();
      const finish = () => {
        importing = false;
        resetFile();
      };
      reader.onload = (event) =>
        importWorkbook(new Uint8Array(event.target.result))
          .catch((error) => showResult("error", error.message || String(error)))
          .finally(finish);
      reader.onerror = () => {
        showResult("error", "Không đọc được file. Đóng file trong Excel rồi chọn lại.");
        finish();
      };
      reader.readAsArrayBuffer(selectedFile);
    });
  }
}
