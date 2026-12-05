// File Excel mẫu nhập linh kiện: tạo file mẫu (có hướng dẫn, ví dụ, danh sách đang có)
// và đọc file người dùng đã điền thành danh sách gửi lên máy chủ.
// Không dùng DOM / API nên chạy được cả ngoài trình duyệt. Thư viện Excel: biến toàn cục XLSX (SheetJS, src/vendor).

export const IMPORT_SHEET = "Nhap_Linh_Kien";
const GUIDE_SHEET = "Huong_Dan";
const EXAMPLE_SHEET = "Vi_Du";
const LIST_SHEET = "Danh_Sach";
const INFO_SHEETS = [GUIDE_SHEET, EXAMPLE_SHEET, LIST_SHEET];

const CONDITIONS = ["Mới 100%", "Like New 99%", "Hàng Cũ (2nd)"];
const TEMPLATE_ROWS = 1000; // số dòng để sẵn định dạng chữ cho cột Mã SKU và S/N
const MONEY_FORMAT = "#,##0";

// Thứ tự cột A–L giữ như mẫu cũ, Nhà cung cấp thêm ở cột M: file điền theo mẫu cũ vẫn nhập được.
// Khi đọc file, cột được nhận theo tên tiêu đề (aliases), nên đổi thứ tự cột cũng không sao.
const COLUMNS = [
  {
    key: "sku",
    header: "Mã SKU",
    width: 16,
    text: true,
    aliases: ["ma sku", "sku", "ma", "ma sp", "ma san pham", "ma hang"],
    how: "Mã riêng của sản phẩm. Ghi mã đã có trong kho để nhập thêm hàng cho sản phẩm đó.",
    blank: "Tạo sản phẩm mới, máy tự đặt mã (EX-...).",
    example: "RAM-0001",
  },
  {
    key: "name",
    header: "Tên sản phẩm (*)",
    width: 38,
    required: true,
    aliases: ["ten san pham", "ten", "ten sp", "ten hang", "ten linh kien", "san pham", "linh kien"],
    how: "Tên linh kiện. Bắt buộc.",
    blank: "Bỏ qua cả dòng.",
    example: "RAM Kingston Fury 8GB DDR4 3200",
  },
  {
    key: "serials",
    header: "S/N (cách nhau dấu phẩy)",
    width: 28,
    text: true,
    aliases: ["s/n", "sn", "serial", "serials", "so serial", "serial number", "ma s/n", "imei"],
    how:
      "Số serial. Nhiều số thì cách nhau bằng dấu phẩy, hoặc xuống dòng trong ô (Alt+Enter). " +
      "Có S/N thì tồn kho = số S/N, cột Tồn kho không dùng. S/N đã có trong máy sẽ bị bỏ qua.",
    blank: "Không quản lý serial, tồn kho lấy theo cột Tồn kho.",
    example: "KF8G-0001, KF8G-0002",
  },
  {
    key: "category",
    header: "Loại linh kiện",
    width: 16,
    aliases: ["loai linh kien", "loai", "danh muc", "loai hang", "nhom", "nhom hang"],
    how: "VD: CPU, RAM, Mainboard, SSD, VGA. Các loại đang có xem ở sheet Danh_Sach. Loại mới sẽ tự được thêm.",
    blank: "Sản phẩm mới: Khác. Sản phẩm đã có: giữ nguyên.",
    example: "RAM",
  },
  {
    key: "brand",
    header: "Hãng",
    width: 15,
    aliases: ["hang", "thuong hieu", "hang san xuat", "nha san xuat"],
    how: "Hãng sản xuất. Hãng mới sẽ tự được thêm.",
    blank: "Sản phẩm mới: máy tự đoán từ tên (tên có chữ Kingston thì hãng Kingston). Sản phẩm đã có: giữ nguyên.",
    example: "Kingston",
  },
  {
    key: "condition",
    header: "Tình trạng",
    width: 15,
    aliases: ["tinh trang", "tinh trang hang"],
    how: `Một trong: ${CONDITIONS.join(" · ")}. Gõ tắt được: mới, like, cũ, 2nd.`,
    blank: "Sản phẩm mới: Mới 100%. Sản phẩm đã có: giữ nguyên.",
    example: "Mới 100%",
  },
  {
    key: "stock",
    header: "Tồn kho",
    width: 10,
    aliases: ["ton kho", "so luong", "sl", "so luong ton", "ton", "so luong nhap"],
    how: "Số lượng nhập vào, số nguyên. Sản phẩm đã có thì cộng thêm vào tồn kho cũ. Có S/N thì cột này không dùng.",
    blank: "0.",
    example: 5,
  },
  {
    key: "costPrice",
    header: "Giá vốn",
    width: 14,
    money: true,
    aliases: ["gia von", "gia nhap"],
    how: "Giá nhập, tính bằng đồng, ghi đủ số: 1250000 hoặc 1.250.000 (không ghi 1.25tr, 1tr25).",
    blank: "Sản phẩm mới: 0. Sản phẩm đã có: giữ giá cũ.",
    example: 1250000,
  },
  {
    key: "dealerPrice",
    header: "Giá thợ",
    width: 14,
    money: true,
    aliases: ["gia tho", "gia si", "gia dai ly"],
    how: "Giá bán cho thợ / khách sỉ. Ghi như Giá vốn.",
    blank: "Sản phẩm mới: 0. Sản phẩm đã có: giữ giá cũ.",
    example: 1350000,
  },
  {
    key: "retailPrice",
    header: "Giá lẻ",
    width: 14,
    money: true,
    aliases: ["gia le", "gia ban", "gia ban le"],
    how: "Giá bán cho khách lẻ. Ghi như Giá vốn.",
    blank: "Sản phẩm mới: 0. Sản phẩm đã có: giữ giá cũ.",
    example: 1450000,
  },
  {
    key: "warranty",
    header: "Bảo hành",
    width: 13,
    aliases: ["bao hanh", "thoi gian bao hanh", "thoi han bao hanh", "bh"],
    how: "VD: 36 Tháng, 12T, 1 năm, 7 ngày, Không BH. Chỉ ghi số (VD 12) thì hiểu là 12 Tháng.",
    blank: "Sản phẩm mới: theo tình trạng (Mới 24 tháng, Like New 12 tháng, Cũ 1 tháng). Sản phẩm đã có: giữ nguyên.",
    example: "36 Tháng",
  },
  {
    key: "note",
    header: "Ghi chú",
    width: 24,
    aliases: ["ghi chu", "note"],
    how: "Ghi chú tuỳ ý.",
    blank: "Sản phẩm mới: trống. Sản phẩm đã có: giữ nguyên.",
    example: "Tặng kèm tản nhiệt",
  },
  {
    key: "supplier",
    header: "Nhà cung cấp",
    width: 22,
    aliases: ["nha cung cap", "ncc", "nguon hang"],
    how: "Tên nhà cung cấp. Chưa có trong máy thì tự tạo mới.",
    blank: "Sản phẩm mới: không gán nhà cung cấp. Sản phẩm đã có: giữ nguyên.",
    example: "Công ty ABC",
  },
];

const colLetter = (i) => XLSX.utils.encode_col(i);
const NAME_COL = COLUMNS.findIndex((c) => c.key === "name");

// Tiêu đề cột -> dạng so khớp: bỏ dấu, chữ thường, bỏ phần trong ngoặc và dấu *
const normHeader = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9/]+/g, " ")
    .trim();

const ALIAS_TO_KEY = new Map(COLUMNS.flatMap((c) => c.aliases.map((a) => [a, c.key])));

// ---------------------------------------------------------------------------
// TẠO FILE MẪU
// ---------------------------------------------------------------------------

function headerSheet(rows, { formatTextCols }) {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = COLUMNS.map((c) => ({ wch: c.width }));
  // Ghi chú ở ô tiêu đề: rê chuột vào là thấy cách điền
  const headerRow = rows.findIndex((r) => r[NAME_COL] === COLUMNS[NAME_COL].header);
  COLUMNS.forEach((c, i) => {
    const cell = ws[XLSX.utils.encode_cell({ r: headerRow, c: i })];
    cell.c = [{ a: "Hướng dẫn", t: `${c.how}\nĐể trống: ${c.blank}` }];
    cell.c.hidden = true;
  });
  // Ô định dạng chữ (Text) cho Mã SKU và S/N: Excel không đổi "0012" thành 12,
  // không biến S/N toàn số dài thành 1,23E+15, không hiểu "123,456" là số.
  if (formatTextCols) {
    for (let r = headerRow + 1; r <= headerRow + TEMPLATE_ROWS; r++) {
      COLUMNS.forEach((c, i) => {
        if (!c.text) return;
        const ref = XLSX.utils.encode_cell({ r, c: i });
        if (!ws[ref]) ws[ref] = { t: "z", z: "@" };
      });
    }
    ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: headerRow + TEMPLATE_ROWS, c: COLUMNS.length - 1 } });
  }
  return ws;
}

function importSheet() {
  return headerSheet(
    [
      [
        "Điền từ dòng 3 trở xuống, mỗi dòng 1 sản phẩm. Chỉ cột Tên sản phẩm (*) là bắt buộc. " +
          "Rê chuột vào ô tiêu đề để xem cách điền. Hướng dẫn đầy đủ ở sheet Huong_Dan, dòng mẫu ở sheet Vi_Du.",
      ],
      COLUMNS.map((c) => c.header),
    ],
    { formatTextCols: true },
  );
}

function exampleSheet() {
  // Mỗi dòng: giá trị theo thứ tự COLUMNS + giải thích ở cột cuối
  const examples = [
    [
      ["", "RAM Kingston Fury 8GB DDR4 3200", "KF8G-0001, KF8G-0002", "RAM", "Kingston", "Mới 100%", "", 450000, 500000, 550000, "36 Tháng", "", "Công ty ABC"],
      "Sản phẩm mới có serial: tồn kho = 2 (theo số S/N), máy tự đặt mã SKU.",
    ],
    [
      ["SSD-MAU-01", "SSD Samsung 980 500GB NVMe", "", "SSD", "Samsung", "Mới 100%", 5, 1050000, 1150000, 1250000, "", "", "Công ty ABC"],
      "Sản phẩm mới tự ghi mã SSD-MAU-01, không có serial, tồn kho 5. Bảo hành để trống -> 24 Tháng (hàng mới).",
    ],
    [
      ["", "Mainboard Gigabyte H61M-DS2", "", "Mainboard", "", "cũ", 3, 250000, 300000, 350000, "", "Đủ chặn main", ""],
      "Hàng cũ: tình trạng ghi tắt 'cũ' -> Hàng Cũ (2nd), bảo hành để trống -> 1 Tháng, hãng để trống -> đoán từ tên (Gigabyte).",
    ],
    [
      ["SSD-MAU-01", "SSD Samsung 980 500GB NVMe", "", "", "", "", 2, 1000000, "", "", "", "", ""],
      "Ghi lại mã đã có: cộng thêm 2 vào tồn kho, cập nhật giá vốn mới; các ô trống giữ nguyên.",
    ],
  ];
  const rows = [
    ["Các dòng dưới đây chỉ là ví dụ, sheet này không được nhập. Điền hàng của bạn ở sheet Nhap_Linh_Kien."],
    [...COLUMNS.map((c) => c.header), "Giải thích"],
    ...examples.map(([values, why]) => [...values.map((v) => (v === "" ? null : v)), why]),
  ];
  const ws = headerSheet(rows, { formatTextCols: false });
  ws["!cols"].push({ wch: 90 });
  COLUMNS.forEach((c, i) => {
    if (!c.money) return;
    for (let r = 2; r < rows.length; r++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c: i })];
      if (cell && cell.t === "n") cell.z = MONEY_FORMAT;
    }
  });
  return ws;
}

function guideSheet() {
  const lines = [
    ["HƯỚNG DẪN NHẬP LINH KIỆN BẰNG EXCEL"],
    [],
    ["CÁCH LÀM"],
    ["1. Điền vào sheet Nhap_Linh_Kien, từ dòng 3 trở xuống, mỗi dòng 1 sản phẩm. Không xoá, không sửa dòng tiêu đề (dòng 2)."],
    ["2. Chỉ cột Tên sản phẩm (*) là bắt buộc. Ô để trống sẽ lấy giá trị mặc định (xem từng cột ở dưới)."],
    ["3. Sản phẩm mới: để trống Mã SKU thì máy tự đặt mã (hoặc tự ghi một mã mới chưa có trong kho)."],
    ["4. Nhập thêm hàng cho sản phẩm đã có: ghi đúng Mã SKU của nó (xem ở bảng Kho Linh kiện)."],
    ["    Tồn kho được cộng thêm; ô nào có điền thì cập nhật thông tin, ô để trống giữ nguyên."],
    ["5. Hàng có serial: ghi S/N, tồn kho tự tính theo số S/N. S/N đã có trong máy sẽ bị bỏ qua và được báo lại sau khi nhập."],
    ["6. Giá ghi đủ số tiền (đồng): 1250000 hoặc 1.250.000. Không ghi 1.25tr, 1tr25."],
    ['7. Lưu file (.xlsx). Vào Kho Linh kiện & Laptop, bấm "Nhập Excel", chọn file rồi bấm "Xác nhận Nhập".'],
    ["8. Có dòng ghi sai (VD giá không phải số) thì máy báo số dòng và chưa nhập gì cả. Sửa xong nhập lại file."],
    ["9. Sheet Vi_Du có mấy dòng mẫu. Sheet Danh_Sach có các loại linh kiện, hãng, nhà cung cấp đang có trong máy."],
    ["    Hai sheet này và sheet Huong_Dan chỉ để xem, không được nhập."],
    [],
    ["TỪNG CỘT (trong sheet Nhap_Linh_Kien, rê chuột vào ô tiêu đề cũng xem được)"],
  ];
  COLUMNS.forEach((c, i) => {
    lines.push(
      [],
      [`Cột ${colLetter(i)}: ${c.header}${c.required ? " — BẮT BUỘC" : ""}`],
      [`    Cách điền: ${c.how}`],
      [`    Để trống: ${c.blank}`],
      [`    Ví dụ: ${typeof c.example === "number" && c.money ? c.example.toLocaleString("vi-VN") : c.example}`],
    );
  });
  const ws = XLSX.utils.aoa_to_sheet(lines);
  ws["!cols"] = [{ wch: 130 }];
  return ws;
}

function listSheet({ categories, brands, suppliers }) {
  const names = (list) =>
    [...new Set((list || []).map((x) => String(x?.name ?? "").trim()).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "vi"),
    );
  const cols = [
    ["Loại linh kiện đang có", categories],
    ["Hãng đang có", brands],
    ["Nhà cung cấp đang có", suppliers],
  ].map(([title, list]) => {
    if (list === null) return [title, "(không tải được, kiểm tra kết nối máy chủ)"];
    const values = names(list);
    return [title, ...(values.length ? values : ["(chưa có)"])];
  });
  cols.push(["Tình trạng (chọn 1)", ...CONDITIONS]);
  cols.push(["Bảo hành (ví dụ)", "1 Tháng", "3 Tháng", "6 Tháng", "12 Tháng", "24 Tháng", "36 Tháng", "Không BH"]);
  const height = Math.max(...cols.map((c) => c.length));
  const rows = [
    ["Danh sách lúc tải file mẫu. Ghi đúng tên đã có để khỏi tạo trùng; ghi tên mới thì máy tự thêm."],
    ...Array.from({ length: height }, (_, r) => cols.map((c) => c[r] ?? null)),
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = cols.map(() => ({ wch: 28 }));
  return ws;
}

/**
 * Tạo file mẫu. lists: { categories, brands, suppliers } là mảng {name}, hoặc null nếu không tải được.
 * Sheet nhập đứng đầu (Excel mở ra là thấy ngay chỗ điền).
 */
export function buildProductTemplate(lists = {}) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, importSheet(), IMPORT_SHEET);
  XLSX.utils.book_append_sheet(wb, guideSheet(), GUIDE_SHEET);
  XLSX.utils.book_append_sheet(wb, exampleSheet(), EXAMPLE_SHEET);
  XLSX.utils.book_append_sheet(wb, listSheet(lists), LIST_SHEET);
  return wb;
}

// ---------------------------------------------------------------------------
// ĐỌC FILE ĐÃ ĐIỀN
// ---------------------------------------------------------------------------

const isBlank = (v) => v === undefined || v === null || String(v).trim() === "";
// Ô chữ: số thì đổi sang chữ nguyên dạng (S/N, SKU nhập như số)
const asText = (v) => (isBlank(v) ? "" : String(v).trim());

function generateExcelSKU() {
  const now = new Date();
  const d = String(now.getDate()).padStart(2, "0");
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const y = String(now.getFullYear()).slice(-2);
  const h = String(now.getHours()).padStart(2, "0");
  const min = String(now.getMinutes()).padStart(2, "0");
  // 6 ký tự ngẫu nhiên (~2 tỷ khả năng) — backend vẫn kiểm tra trùng lần nữa
  const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, "0");
  return `EX-${d}${m}${y}-${h}${min}-${randomPart}`;
}

// Sheet để đọc: sheet Nhap_Linh_Kien; không có thì sheet đầu tiên không phải sheet hướng dẫn/ví dụ/danh sách
function pickSheet(workbook) {
  if (workbook.Sheets[IMPORT_SHEET]) return IMPORT_SHEET;
  return workbook.SheetNames.find((n) => !INFO_SHEETS.includes(n)) || null;
}

// Tìm dòng tiêu đề trong 10 dòng đầu (dòng có ô "Tên sản phẩm").
// Không thấy: coi dòng 1 là tiêu đề và đọc cột theo thứ tự mẫu (như file tự làm theo mẫu cũ).
function findColumns(rows) {
  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const keys = (rows[r] || []).map((v) => ALIAS_TO_KEY.get(normHeader(v)));
    if (!keys.includes("name")) continue;
    const map = {};
    const ignored = [];
    keys.forEach((key, i) => {
      if (key && map[key] === undefined) map[key] = i;
      else if (!key && !isBlank(rows[r][i])) ignored.push(String(rows[r][i]).trim());
    });
    return { headerRow: r, map, ignored };
  }
  return { headerRow: 0, map: Object.fromEntries(COLUMNS.map((c, i) => [c.key, i])), ignored: [] };
}

/**
 * Đọc workbook đã điền.
 * @returns {{ sheetName, products, skippedRows: number[], ignoredColumns: string[], error?: string }}
 *   products: mỗi phần tử có `row` (số dòng trong Excel) và các ô GIỮ NGUYÊN (trống = null);
 *   máy chủ tự kiểm tra, lấy mặc định và báo lỗi theo dòng.
 */
export function readProductRows(workbook) {
  const sheetName = pickSheet(workbook);
  const empty = { sheetName, products: [], skippedRows: [], ignoredColumns: [] };
  if (!sheetName) return { ...empty, error: "File không có sheet dữ liệu nào để nhập." };

  const ws = workbook.Sheets[sheetName];
  if (!ws["!ref"]) return { ...empty, error: `Sheet "${sheetName}" trống.` };
  // Đọc từ ô A1 (kể cả khi vùng dữ liệu bắt đầu ở chỗ khác) để số dòng / cột khớp với Excel
  const range = XLSX.utils.decode_range(ws["!ref"]);
  range.s = { r: 0, c: 0 };
  const rows = XLSX.utils.sheet_to_json(ws, {
    header: 1,
    defval: null,
    blankrows: true,
    range: XLSX.utils.encode_range(range),
  });
  const { headerRow, map, ignored } = findColumns(rows);
  const cell = (row, key) => (map[key] === undefined ? null : row[map[key]] ?? null);

  const products = [];
  const skippedRows = [];
  for (let r = headerRow + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (row.every(isBlank)) continue;
    const name = asText(cell(row, "name"));
    if (!name) {
      skippedRows.push(r + 1); // có dữ liệu nhưng thiếu tên
      continue;
    }
    const skuText = asText(cell(row, "sku"));
    const value = (key) => (isBlank(cell(row, key)) ? null : cell(row, key));
    products.push({
      row: r + 1,
      sku: skuText || generateExcelSKU(),
      autoSku: !skuText, // SKU tự sinh -> backend không cho đè sản phẩm có sẵn
      name,
      serial_numbers: asText(cell(row, "serials"))
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      category: value("category"),
      brand: value("brand"),
      supplier: value("supplier"),
      condition: value("condition"),
      stock: value("stock"),
      costPrice: value("costPrice"),
      dealerPrice: value("dealerPrice"),
      retailPrice: value("retailPrice"),
      warranty: value("warranty"),
      note: value("note"),
    });
  }
  return { sheetName, products, skippedRows, ignoredColumns: ignored };
}
