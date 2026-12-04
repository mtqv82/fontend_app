import { escapeHtml } from "./utils/utils.js";

export async function loadDashboardHTML() {
  try {
    const res = await fetch("./components/dashboard.html");
    if (!res.ok) throw new Error(res.statusText);

    const html = await res.text();
    const container = document.getElementById("page-dashboard");

    if (container) {
      container.innerHTML = html;
      initDashboardPage();
    }
  } catch (error) {
    console.error(error);
  }
}

export function initDashboardPage() {
  function formatVND(amount) {
    return new Intl.NumberFormat("vi-VN", {
      style: "currency",
      currency: "VND",
    }).format(amount);
  }

  const setTxt = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };

  // 1. Cập nhật 4 chỉ số chốt tháng
  setTxt("month-revenue", formatVND(185500000)); // Doanh thu tháng
  setTxt("month-expense", formatVND(130000000)); // Vốn xuất
  setTxt("month-profit", formatVND(55500000)); // Lãi gộp
  setTxt("month-orders", "142");
  setTxt("month-warranties", "Đã xử lý 38 phiếu bảo hành");

  // 2. Render Top 5 Sản phẩm bán chạy
  const topProducts = [
    { name: "PC Lắp Ráp Core i5 12400F / RTX 3060", qty: 4, revenue: 58000000 },
    { name: "Màn hình LG 24MP60G-B 24 inch", qty: 12, revenue: 27600000 },
    { name: "SSD Samsung 980 500GB M.2 NVMe", qty: 18, revenue: 19800000 },
    { name: "VGA Gigabyte RTX 3060 12GB", qty: 3, revenue: 21500000 },
    { name: "RAM Corsair Vengeance LPX 16GB", qty: 22, revenue: 15400000 },
  ];

  const topProductsHTML = topProducts
    .map(
      (p) => `
    <tr class="hover:bg-slate-50 transition-colors">
      <td class="px-6 py-4">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z"></path></svg>
          </div>
          <span class="font-bold text-slate-700">${escapeHtml(p.name)}</span>
        </div>
      </td>
      <td class="px-6 py-4 text-center">
        <span class="bg-indigo-50 text-indigo-700 px-3 py-1 rounded-full text-xs font-bold">${p.qty} chiếc</span>
      </td>
      <td class="px-6 py-4 text-right font-extrabold text-blue-600">
        ${formatVND(p.revenue)}
      </td>
    </tr>
  `,
    )
    .join("");

  const tbody = document.getElementById("top-products-list");
  if (tbody) tbody.innerHTML = topProductsHTML;

  if (typeof Chart === "undefined") return;

  // 3. Biểu đồ 1: Doanh thu theo từng ngày (Bar Chart 30 ngày)
  const ctxDaily = document.getElementById("dailyRevenueChart");
  if (ctxDaily) {
    // Tạo 30 ngày (Mùng 1 đến 30)
    const days = Array.from({ length: 30 }, (_, i) => `Ngày ${i + 1}`);
    // Fake dữ liệu bán hàng 30 ngày
    const dailyData = Array.from({ length: 30 }, () =>
      Math.floor(Math.random() * 12000000 + 2000000),
    );

    new Chart(ctxDaily.getContext("2d"), {
      type: "bar",
      data: {
        labels: days,
        datasets: [
          {
            label: "Doanh thu ngày",
            data: dailyData,
            backgroundColor: "#3b82f6",
            borderRadius: 4,
            hoverBackgroundColor: "#1d4ed8",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false }, // Giấu chú thích vì chỉ có 1 cột
          tooltip: {
            backgroundColor: "rgba(15, 23, 42, 0.9)",
            callbacks: {
              label: (ctx) => ` Doanh thu: ${formatVND(ctx.parsed.y)}`,
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { maxTicksLimit: 10 }, // Hiển thị thưa ra cho đỡ rối chữ
          },
          y: {
            border: { display: false },
            grid: { color: "#f1f5f9" },
            ticks: { callback: (val) => val / 1000000 + "Tr" },
          },
        },
      },
    });
  }

  // 4. Biểu đồ 2: Cơ cấu doanh thu (Doughnut Chart)
  const ctxCategory = document.getElementById("categoryChart");
  if (ctxCategory) {
    new Chart(ctxCategory.getContext("2d"), {
      type: "doughnut",
      data: {
        labels: ["PC Lắp Ráp", "Linh kiện lẻ", "Dịch vụ sửa chữa", "Laptop"],
        datasets: [
          {
            data: [55, 25, 10, 10], // % tỷ trọng
            backgroundColor: ["#4f46e5", "#0ea5e9", "#f59e0b", "#10b981"],
            borderWidth: 0,
            hoverOffset: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "70%", // Làm mỏng vòng tròn
        plugins: {
          legend: {
            position: "bottom",
            labels: { usePointStyle: true, padding: 20 },
          },
          tooltip: {
            callbacks: {
              label: (ctx) => ` ${ctx.label}: ${ctx.parsed}%`,
            },
          },
        },
      },
    });
  }
}
