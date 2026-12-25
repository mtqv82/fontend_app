import { initAppLock } from "./app-lock.js";
import { initCostGuard } from "./cost-guard.js";
import { initMenuNavigation, reopenSavedPage } from "./ui.js";
import {
  loadAndRenderTable,
  loadCategoriesAndTabs,
  initFilters,
  loadDeleteModal,
  loadInventoryHTML,
} from "./product.js";
import { loadAddProductModal } from "./form/product-add.js";
import { loadExcelModal } from "./excel/product-excel.js";
import { loadCustomerHTML, initCustomerFilters } from "./customer.js";
import { loadCustomerModal } from "./form/customer-add.js";
import { initPosPage } from "./pos.js";
import { initWarrantyPage } from "./warranty.js";
import { loadWarrantyModal } from "./form/warranty-add.js";
import { loadSettingsHTML } from "./settings.js";
import { loadPosCategories } from "./categories.js";
import { updateServerHeaderInfo } from "./manager.js";
import { loadDashboardHTML } from "./dashboard.js";
import { showCustomAlert } from "./alert.js";
import { loadPurchaseHTML } from "./purchase.js";
import { loadQuoteHTML } from "./quote.js";
import { loadAiHTML } from "./ai.js";
import { loadNewsHTML } from "./news.js";
import { loadVideoHTML } from "./video.js";
import { loadStockCountHTML } from "./stock-count.js";
import { loadServicesHTML } from "./services.js";
import { loadCashbookHTML } from "./cashbook.js";
import { initBackup } from "./backup.js";
import { initTelegramSettings } from "./telegram-settings.js";
import { initDevicesSettings } from "./devices-settings.js";
import { initNotifications } from "./notifications.js";
import { initHolidayTheme, initHolidaySetting } from "./holiday-theme.js";
import { initAppBackground, initBackgroundSetting } from "./app-background.js";

// Máy chủ từ chối vì thiếu/sai mã kết nối -> nhắc 1 lần
let authWarned = false;
window.addEventListener("qv-auth-required", () => {
  if (authWarned) return;
  authWarned = true;
  showCustomAlert(
    "Máy chủ yêu cầu mã kết nối. Vào Cài đặt & Mẫu in → Kết nối Máy chủ để nhập mã.",
    "error",
    "Chưa xác thực",
  );
});

document.addEventListener("DOMContentLoaded", async () => {
  initAppLock(); // khóa màn hình trước tiên
  initHolidayTheme(); // màu + lời chúc theo dịp lễ
  initAppBackground(); // ảnh nền tự chọn
  initCostGuard(); // giá vốn làm mờ, bấm vào thì hỏi mật khẩu
  initMenuNavigation();
  updateServerHeaderInfo();
  setInterval(updateServerHeaderInfo, 30000);
  initNotifications(); // chuông thông báo trên cùng bên phải

  // Bước 1: khung các trang + phần tự chứa (không phụ thuộc nhau) -> tải song song
  await Promise.all([
    loadInventoryHTML(),
    loadCustomerHTML(),
    loadWarrantyModal(),
    loadDashboardHTML(),
    loadSettingsHTML(),
    loadPurchaseHTML(),
    loadQuoteHTML(),
    loadAiHTML(),
    loadNewsHTML(),
    loadVideoHTML(),
    loadStockCountHTML(),
    loadServicesHTML(),
    loadCashbookHTML(),
  ]);
  initBackup(); // thẻ Sao lưu trong Cài đặt + báo lỗi sao lưu lúc mở phần mềm
  initTelegramSettings(); // thẻ Telegram (báo lỗi) trong Cài đặt
  initDevicesSettings(); // thẻ Thiết bị: duyệt / chặn máy, máy nào chưa cập nhật
  initHolidaySetting(); // thẻ Giao diện dịp lễ
  initBackgroundSetting(); // ảnh nền tự chọn

  // Bước 2: các modal gắn sự kiện vào nút nằm trong khung trang ở bước 1
  await Promise.all([
    loadAddProductModal(),
    loadExcelModal(),
    loadDeleteModal(),
    loadCustomerModal(),
  ]);
  initCustomerFilters();

  // Bước 3: trang Bán hàng & Bảo hành (cần các modal ở bước 1-2)
  await Promise.all([loadPosHTML(), loadWarrantyHTML()]);
  reopenSavedPage(); // tải lại (F5) khi đang ở trang khác Tổng quan -> nạp số liệu trang đó

  // Bước 4: nạp dữ liệu danh mục / kho / bộ lọc POS
  await Promise.all([
    (async () => {
      await loadCategoriesAndTabs();
      initFilters();
      await loadAndRenderTable();
    })(),
    loadPosCategories(),
  ]);
});

async function loadPosHTML() {
  try {
    const res = await fetch("./components/pos.html");
    const html = await res.text();
    const container = document.getElementById("page-pos");

    if (container) {
      container.innerHTML = html;
      initPosPage();
    }
  } catch (error) {
    console.error(error);
  }
}

async function loadWarrantyHTML() {
  try {
    const res = await fetch("./components/warranty.html");
    if (!res.ok) throw new Error(res.statusText);

    const html = await res.text();
    const container = document.getElementById("page-warranties");

    if (container) {
      container.innerHTML = html;
      initWarrantyPage();
    }
  } catch (error) {
    console.error(error);
  }
}
