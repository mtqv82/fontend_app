// LỊCH LỄ VIỆT NAM (dương + âm lịch) cho giao diện theo dịp (js/holiday-theme.js).
// Đổi dương -> âm lịch theo thuật toán của Hồ Ngọc Đức, múi giờ Việt Nam (UTC+7).
const TZ = 7;
const INT = Math.floor;

function jdFromDate(dd, mm, yy) {
  const a = INT((14 - mm) / 12);
  const y = yy + 4800 - a;
  const m = mm + 12 * a - 3;
  return dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - INT(y / 100) + INT(y / 400) - 32045;
}

// Ngày sóc (mùng 1) thứ k
function newMoonDay(k) {
  const T = k / 1236.85;
  const T2 = T * T;
  const T3 = T2 * T;
  const dr = Math.PI / 180;
  let jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
  jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
  const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
  const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
  const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
  let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
  C1 += -0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr) - 0.0004 * Math.sin(dr * 3 * Mpr);
  C1 += 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr)) - 0.0074 * Math.sin(dr * (M - Mpr));
  C1 += 0.0004 * Math.sin(dr * (2 * F + M)) - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
  C1 += 0.001 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
  const deltat = T < -11
    ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3
    : -0.000278 + 0.000265 * T + 0.000262 * T2;
  return INT(jd1 + C1 - deltat + 0.5 + TZ / 24);
}

// Cung hoàng đạo của mặt trời (0..11), để tìm tháng nhuận
function sunLongitude(jdn) {
  const T = (jdn - 2451545.5 - TZ / 24) / 36525;
  const T2 = T * T;
  const dr = Math.PI / 180;
  const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
  let DL = (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
  DL += (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.00029 * Math.sin(dr * 3 * M);
  let L = (L0 + DL) * dr;
  L -= Math.PI * 2 * INT(L / (Math.PI * 2));
  return INT((L / Math.PI) * 6);
}

function lunarMonth11(yy) {
  const k = INT((jdFromDate(31, 12, yy) - 2415021) / 29.530588853);
  const nm = newMoonDay(k);
  return sunLongitude(nm) >= 9 ? newMoonDay(k - 1) : nm;
}

function leapMonthOffset(a11) {
  const k = INT((a11 - 2415021.076998695) / 29.530588853 + 0.5);
  let last;
  let i = 1;
  let arc = sunLongitude(newMoonDay(k + i));
  do {
    last = arc;
    i++;
    arc = sunLongitude(newMoonDay(k + i));
  } while (arc !== last && i < 14);
  return i - 1;
}

/** Date (giờ máy) -> { day, month, leap } âm lịch */
export function toLunar(date) {
  const yy = date.getFullYear();
  const dayNumber = jdFromDate(date.getDate(), date.getMonth() + 1, yy);
  const k = INT((dayNumber - 2415021.076998695) / 29.530588853);
  let monthStart = newMoonDay(k + 1);
  if (monthStart > dayNumber) monthStart = newMoonDay(k);
  let a11 = lunarMonth11(yy);
  let b11 = a11;
  if (a11 >= monthStart) a11 = lunarMonth11(yy - 1);
  else b11 = lunarMonth11(yy + 1);
  const day = dayNumber - monthStart + 1;
  const diff = INT((monthStart - a11) / 29);
  let leap = false;
  let month = diff + 11;
  if (b11 - a11 > 365) {
    const off = leapMonthOffset(a11);
    if (diff >= off) {
      month = diff + 10;
      leap = diff === off;
    }
  }
  if (month > 12) month -= 12;
  return { day, month, leap };
}

// s: ngày dương [tháng, ngày] từ..đến (tính cả 2 đầu). l: ngày âm [tháng, ngày]. Dịp đứng TRƯỚC được ưu tiên.
// style: kiểu màu (css/holiday.css). icons: hình rơi (bỏ trống = không rơi, dùng cho ngày trang nghiêm)
export const HOLIDAYS = [
  { id: "ong-tao", name: "Ông Công Ông Táo", greet: "Tiễn ông Táo về trời", style: "tet", icons: ["🐟", "🏮"], l: [[12, 23], [12, 23]] },
  { id: "tet", name: "Tết Nguyên Đán", greet: "Chúc mừng năm mới – An khang thịnh vượng", style: "tet", icons: ["🌸", "🌼", "🧧"], l: [[12, 24], [1, 10]] },
  { id: "ram-gieng", name: "Rằm tháng Giêng", greet: "Rằm tháng Giêng an lành", style: "tet", icons: ["🏮"], l: [[1, 14], [1, 15]] },
  { id: "han-thuc", name: "Tết Hàn thực", greet: "Tết Hàn thực", style: "spring", icons: ["🌿"], l: [[3, 3], [3, 3]] },
  { id: "gio-to", name: "Giỗ Tổ Hùng Vương", greet: "Giỗ Tổ Hùng Vương 10/3", style: "solemn", icons: [], l: [[3, 8], [3, 10]] },
  { id: "phat-dan", name: "Lễ Phật Đản", greet: "Mừng ngày Phật Đản", style: "autumn", icons: ["🪷"], l: [[4, 15], [4, 15]] },
  { id: "doan-ngo", name: "Tết Đoan Ngọ", greet: "Tết Đoan Ngọ 5/5", style: "spring", icons: ["🍃"], l: [[5, 5], [5, 5]] },
  { id: "vu-lan", name: "Lễ Vu Lan", greet: "Vu Lan báo hiếu", style: "love", icons: ["🌹"], l: [[7, 14], [7, 15]] },
  { id: "trung-thu", name: "Tết Trung thu", greet: "Vui Tết Trung thu", style: "moon", icons: ["🏮", "🥮", "⭐"], l: [[8, 10], [8, 15]] },

  { id: "tet-duong", name: "Tết Dương lịch", greet: "Chúc mừng năm mới", style: "newyear", icons: ["🎉", "✨"], s: [[12, 31], [1, 2]] },
  { id: "thanh-lap-dang", name: "Thành lập Đảng 3/2", greet: "Kỷ niệm ngày 3/2", style: "flag", icons: ["⭐"], s: [[2, 3], [2, 3]] },
  { id: "valentine", name: "Valentine", greet: "Valentine ngọt ngào", style: "love", icons: ["❤️", "🌹"], s: [[2, 14], [2, 14]] },
  { id: "thay-thuoc", name: "Thầy thuốc Việt Nam", greet: "Tri ân thầy thuốc 27/2", style: "spring", icons: ["🌷"], s: [[2, 27], [2, 27]] },
  { id: "phu-nu-qt", name: "Quốc tế Phụ nữ 8/3", greet: "Mừng ngày 8/3", style: "love", icons: ["🌷", "🌹", "💐"], s: [[3, 7], [3, 8]] },
  { id: "doan", name: "Thành lập Đoàn 26/3", greet: "Mừng ngày thành lập Đoàn", style: "flag", icons: ["⭐"], s: [[3, 26], [3, 26]] },
  { id: "giai-phong", name: "30/4 – 1/5", greet: "Mừng Giải phóng miền Nam & Quốc tế Lao động", style: "flag", icons: ["⭐", "🎆"], s: [[4, 28], [5, 2]] },
  { id: "dien-bien", name: "Chiến thắng Điện Biên", greet: "Kỷ niệm Chiến thắng Điện Biên Phủ", style: "flag", icons: ["⭐"], s: [[5, 7], [5, 7]] },
  { id: "sinh-nhat-bac", name: "Sinh nhật Bác 19/5", greet: "Kỷ niệm ngày sinh Chủ tịch Hồ Chí Minh", style: "flag", icons: ["🪷"], s: [[5, 19], [5, 19]] },
  { id: "thieu-nhi", name: "Quốc tế Thiếu nhi 1/6", greet: "Chúc các bé 1/6 vui vẻ", style: "kids", icons: ["🎈", "🍭", "⭐"], s: [[5, 31], [6, 1]] },
  { id: "bao-chi", name: "Báo chí Cách mạng 21/6", greet: "Mừng ngày 21/6", style: "newyear", icons: ["✨"], s: [[6, 21], [6, 21]] },
  { id: "gia-dinh", name: "Gia đình Việt Nam 28/6", greet: "Ngày Gia đình Việt Nam", style: "love", icons: ["💛"], s: [[6, 28], [6, 28]] },
  { id: "thuong-binh", name: "Thương binh Liệt sĩ 27/7", greet: "Uống nước nhớ nguồn – 27/7", style: "solemn", icons: [], s: [[7, 27], [7, 27]] },
  { id: "cm-thang-8", name: "Cách mạng Tháng Tám", greet: "Kỷ niệm Cách mạng Tháng Tám", style: "flag", icons: ["⭐"], s: [[8, 19], [8, 19]] },
  { id: "quoc-khanh", name: "Quốc khánh 2/9", greet: "Mừng Quốc khánh 2/9", style: "flag", icons: ["⭐", "🎆"], s: [[8, 31], [9, 3]] },
  { id: "khai-giang", name: "Khai giảng 5/9", greet: "Chào năm học mới", style: "kids", icons: ["📚", "✏️"], s: [[9, 5], [9, 5]] },
  { id: "thu-do", name: "Giải phóng Thủ đô 10/10", greet: "Kỷ niệm ngày 10/10", style: "flag", icons: ["⭐"], s: [[10, 10], [10, 10]] },
  { id: "doanh-nhan", name: "Doanh nhân Việt Nam 13/10", greet: "Mừng ngày Doanh nhân 13/10", style: "autumn", icons: ["✨"], s: [[10, 13], [10, 13]] },
  { id: "phu-nu-vn", name: "Phụ nữ Việt Nam 20/10", greet: "Mừng ngày 20/10", style: "love", icons: ["🌷", "🌹", "💐"], s: [[10, 19], [10, 20]] },
  { id: "nha-giao", name: "Nhà giáo Việt Nam 20/11", greet: "Tri ân thầy cô 20/11", style: "autumn", icons: ["🌻", "📚"], s: [[11, 19], [11, 20]] },
  { id: "quan-doi", name: "Quân đội Nhân dân 22/12", greet: "Mừng ngày 22/12", style: "army", icons: ["⭐"], s: [[12, 22], [12, 22]] },
  { id: "noel", name: "Giáng sinh", greet: "Giáng sinh an lành", style: "noel", icons: ["❄️", "❄️", "🎄", "🎁"], s: [[12, 15], [12, 26]] },
];

// Khoảng vắt qua năm (vd 24/12 âm -> 10/1 âm) thì "từ" lớn hơn "đến"
function inRange(month, day, [[m1, d1], [m2, d2]]) {
  const v = month * 100 + day;
  const a = m1 * 100 + d1;
  const b = m2 * 100 + d2;
  return a <= b ? v >= a && v <= b : v >= a || v <= b;
}

/** Dịp lễ của ngày này, không có thì null */
export function holidayOf(date) {
  const lunar = toLunar(date);
  return (
    HOLIDAYS.find((h) =>
      h.s ? inRange(date.getMonth() + 1, date.getDate(), h.s) : !lunar.leap && inRange(lunar.month, lunar.day, h.l),
    ) || null
  );
}
