// KIỂM TRA TƯƠNG THÍCH CẤU HÌNH PC
// Kho không có cột thông số -> đọc từ TÊN sản phẩm (VD "Main Giga H610 M-K D4", "i5 12400F", "Ram 4 8gb/2666 cũ",
// "Nguồn X650 cũ", "VGA MSI GTX 1660 super"). Không nhận diện được thì chỉ nhắc, không chặn.

export const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/g, "d");

// ---------------- Ô linh kiện trong báo giá ----------------
export const SLOTS = [
  { key: "cpu", label: "CPU", cats: ["CPU"], icon: "fa-microchip" },
  { key: "main", label: "Mainboard", cats: ["Mainboard"], icon: "fa-chess-board" },
  { key: "ram", label: "RAM", cats: ["RAM"], icon: "fa-memory", multi: true },
  { key: "vga", label: "Card màn hình (VGA)", cats: ["VGA"], icon: "fa-gamepad" },
  { key: "ssd", label: "SSD", cats: ["SSD"], icon: "fa-hard-drive", multi: true },
  { key: "hdd", label: "HDD", cats: ["HDD"], icon: "fa-database", multi: true },
  { key: "psu", label: "Nguồn (PSU)", cats: ["Nguồn"], icon: "fa-plug" },
  { key: "case", label: "Vỏ case", cats: ["Vỏ Case"], icon: "fa-server" },
  { key: "cooler", label: "Tản nhiệt CPU", cats: ["Tản khí", "Fan CPU"], icon: "fa-fan" },
  { key: "fan", label: "Fan / LED", cats: ["Fan led"], icon: "fa-wind", multi: true },
  { key: "monitor", label: "Màn hình", cats: ["Màn hình", "Giá treo màn hình"], icon: "fa-tv", multi: true },
  { key: "gear", label: "Phím, chuột, tai nghe, loa", cats: ["Bàn phím", "Chuột", "Lót chuột", "Tai nghe", "Loa"], icon: "fa-keyboard", multi: true },
  { key: "other", label: "Món khác (laptop, máy bộ, bàn ghế...)", cats: null, icon: "fa-box", multi: true },
];
export const slotOf = (key) => SLOTS.find((s) => s.key === key);

// Loại trong kho có thể ghi khác hoa / thường, có / không dấu ("Ram", "RAM ", "Màn Hình", nhập từ Excel)
// -> quy về tên chuẩn bên trên. Trang Kho cũng lọc kiểu này, nên Kho thấy món nào thì Báo giá cũng thấy món đó.
const catKey = (c) => norm(c).replace(/\s+/g, " ").trim();
const KNOWN_CATS = new Map(
  [...SLOTS.flatMap((s) => s.cats || []), "Case đồng bộ", "Laptop"].map((c) => [catKey(c), c]),
);
KNOWN_CATS.set("case", "Vỏ Case"); // loại mặc định "Case" là vỏ case
export const canonCategory = (cat) => KNOWN_CATS.get(catKey(cat)) || String(cat ?? "").trim();
/** Món thuộc ô này không (ô "Món khác" nhận mọi món) */
export const slotHasCategory = (slot, cat) => !slot?.cats || slot.cats.includes(canonCategory(cat));
export function slotForCategory(cat) {
  return (SLOTS.find((s) => s.cats && slotHasCategory(s, cat)) || slotOf("other")).key;
}

// ---------------- Socket / chipset ----------------
export const SOCKET_NAME = {
  LGA1155: "LGA1155 (đời 2–3)",
  LGA1150: "LGA1150 (đời 4–5)",
  LGA1151: "LGA1151 (đời 6–7)",
  "LGA1151v2": "LGA1151 v2 (đời 8–9)",
  LGA1200: "LGA1200 (đời 10–11)",
  LGA1700: "LGA1700 (đời 12–14)",
  LGA1851: "LGA1851 (Core Ultra 200)",
  LGA2011: "LGA2011 (X79)",
  "LGA2011-3": "LGA2011-3 (X99)",
  AM4: "AM4",
  AM5: "AM5",
};
const SOCKET_RAM = {
  LGA1155: 3, LGA1150: 3, LGA2011: 3,
  LGA1151: 4, "LGA1151v2": 4, LGA1200: 4, "LGA2011-3": 4, AM4: 4,
  LGA1700: null, // có cả bản DDR4 và DDR5
  LGA1851: 5, AM5: 5,
};
const CHIPSETS = {
  LGA1155: ["h61", "h67", "p67", "z68", "b65", "q65", "q67", "b75", "h77", "z75", "z77", "q75", "q77"],
  LGA1150: ["h81", "b85", "h87", "z87", "q85", "q87", "h97", "z97"],
  LGA1151: ["h110", "b150", "h170", "z170", "q150", "q170", "b250", "h270", "z270", "q250", "q270"],
  "LGA1151v2": ["h310", "b360", "b365", "h370", "z370", "z390", "q370"],
  LGA1200: ["h410", "b460", "h470", "z490", "q470", "h510", "b560", "h570", "z590", "q570"],
  LGA1700: ["h610", "b660", "h670", "z690", "q670", "b760", "h770", "z790"],
  LGA1851: ["h810", "b860", "z890"],
  LGA2011: ["x79", "c602"],
  "LGA2011-3": ["x99", "c612"],
  AM4: ["a320", "b350", "x370", "b450", "x470", "a520", "b550", "x570"],
  AM5: ["a620", "b650", "x670", "b840", "b850", "x870"],
};
const TWO_SLOT_CHIPSETS = ["h61", "h81", "h110", "h310", "h410", "h510", "h610", "a320", "a520"];

function parseCpu(n) {
  let m;
  if ((m = n.match(/ultra\s*([3579])\s*(2\d{2})([a-z]*)/))) {
    return { kind: "cpu", brand: "intel", socket: "LGA1851", gen: 15, igpu: !m[3].includes("f"), tdp: 125, k: m[3].includes("k") };
  }
  if ((m = n.match(/(?:^|[^a-z0-9])i([3579])[\s-]*(\d{4,5})([a-z]{0,2})(?![a-z0-9])/))) {
    const num = m[2];
    const gen = num.length === 5 ? Number(num.slice(0, 2)) : Number(num[0]);
    const suf = m[3];
    const tier = Number(m[1]);
    const socket =
      gen <= 3 ? "LGA1155" : gen <= 5 ? "LGA1150" : gen <= 7 ? "LGA1151" : gen <= 9 ? "LGA1151v2" : gen <= 11 ? "LGA1200" : "LGA1700";
    let tdp = { 3: 65, 5: gen >= 12 ? 120 : gen >= 10 ? 100 : 75, 7: gen >= 12 ? 170 : gen >= 10 ? 140 : 90, 9: 220 }[tier];
    if (suf.includes("k")) tdp += 40;
    if (suf.includes("t")) tdp = 45;
    return { kind: "cpu", brand: "intel", tier, gen, socket, igpu: !suf.includes("f"), tdp, k: suf.includes("k") };
  }
  if ((m = n.match(/e5[\s-]*(\d{4})\s*(?:v\s*(\d))?/))) {
    const v = Number(m[2]) || 1;
    return { kind: "cpu", brand: "intel", xeon: true, socket: v >= 3 ? "LGA2011-3" : "LGA2011", igpu: false, tdp: /269\d/.test(m[1]) ? 145 : 120 };
  }
  if ((m = n.match(/e3[\s-]*(\d{4})\s*(?:v\s*(\d))?/))) {
    const v = Number(m[2]) || 1;
    return { kind: "cpu", brand: "intel", xeon: true, socket: v <= 2 ? "LGA1155" : v <= 4 ? "LGA1150" : "LGA1151", igpu: m[1][3] === "5", tdp: 80 };
  }
  if ((m = n.match(/(?:^|[^a-z0-9])g\s*(\d{4})(?![0-9])/))) {
    const g = Number(m[1]);
    const socket = g < 3000 ? "LGA1155" : g < 3800 ? "LGA1150" : g < 4900 ? "LGA1151" : g < 5900 ? "LGA1151v2" : g < 7000 ? "LGA1200" : "LGA1700";
    return { kind: "cpu", brand: "intel", socket, igpu: true, tdp: 55 };
  }
  if ((m = n.match(/(?:ryzen|(?:^|[^a-z0-9])r)\s*([3579])\s*(\d{4})([a-z0-9]*)/))) {
    const series = Number(m[2][0]);
    const suf = m[3];
    const tier = Number(m[1]);
    let tdp = { 3: 65, 5: 88, 7: 120, 9: 170 }[tier];
    if (suf.includes("x")) tdp += 20;
    return {
      kind: "cpu", brand: "amd", series, tier,
      socket: series >= 7 ? "AM5" : "AM4",
      igpu: suf.includes("g") || (series >= 7 && !suf.includes("f")),
      tdp,
    };
  }
  if ((m = n.match(/athlon\s*(\d{3,4})/))) return { kind: "cpu", brand: "amd", series: 3, socket: "AM4", igpu: true, tdp: 35 };
  return { kind: "cpu", unknown: true };
}

function parseMain(n) {
  for (const [socket, list] of Object.entries(CHIPSETS)) {
    for (const c of list) {
      if (new RegExp(`(?:^|[^a-z0-9])${c}(?![0-9])`).test(n)) {
        const dm = n.match(/(?:^|[^a-z0-9])d(?:dr)?\s*([345])(?![0-9])/);
        const ram = dm ? Number(dm[1]) : SOCKET_RAM[socket];
        const km = n.match(/(\d)\s*khe/);
        const slots = km ? Number(km[1]) : socket.startsWith("LGA2011") ? 4 : TWO_SLOT_CHIPSETS.includes(c) ? 2 : null;
        return { kind: "main", chipset: c.toUpperCase(), socket, ram, ramGuessed: !dm, slots, m2: !["LGA1155", "LGA1150", "LGA2011"].includes(socket) };
      }
    }
  }
  return { kind: "main", unknown: true };
}

function parseRam(n) {
  const tm = n.match(/d[dr]r\s*([345])/) || n.match(/(?:^|[^a-z0-9])ram\s*([345])(?![0-9])/);
  const sm = n.match(/(\d{1,3})\s*g(?:b)?(?![a-z])/);
  const bm = n.match(/\/\s*(\d{4})/) || n.match(/(\d{4})\s*mhz/) || n.match(/bus\s*(\d{4})/);
  return {
    kind: "ram",
    type: tm ? Number(tm[1]) : null,
    laptop: /(?:^|[^a-z])(lap|laptop|sodimm|so-dimm)(?![a-z])/.test(n),
    ecc: /(?:^|[^a-z])ecc(?![a-z])/.test(n),
    size: sm ? Number(sm[1]) : null,
    bus: bm ? Number(bm[1]) : null,
  };
}

const VGA_W = {
  "710": 20, "730": 38, "1030": 30, "750": 55, "750ti": 60, "950": 90, "960": 120, "970": 145, "980": 165,
  "1050": 75, "1050ti": 75, "1060": 120, "1070": 150, "1070ti": 180, "1080": 180, "1080ti": 250,
  "1630": 75, "1650": 75, "1650super": 100, "1660": 120, "1660super": 125, "1660ti": 120,
  "2060": 160, "2060super": 175, "2070": 175, "2070super": 215, "2080": 215, "2080super": 250, "2080ti": 250,
  "3050": 130, "3060": 170, "3060ti": 200, "3070": 220, "3070ti": 290, "3080": 320, "3090": 350,
  "4060": 115, "4060ti": 160, "4070": 200, "4070super": 220, "4070ti": 285, "4080": 320, "4090": 450,
  "5060": 145, "5060ti": 180, "5070": 250, "5070ti": 300, "5080": 360, "5090": 575,
  rx550: 50, rx560: 75, rx570: 150, rx580: 185, rx590: 225, rx5500: 130, rx5500xt: 130, rx5600: 150, rx5600xt: 150,
  rx5700: 180, rx5700xt: 225, rx6500xt: 107, rx6600: 132, rx6600xt: 160, rx6650xt: 180, rx6700xt: 230,
  rx6750xt: 250, rx6800: 250, rx6800xt: 300, rx7600: 165, rx7600xt: 190, rx7700xt: 245, rx7800xt: 263,
  rx9060xt: 160, rx9070: 220, rx9070xt: 304,
};
function parseVga(n) {
  const m = n.match(/(?:^|[^a-z0-9])(gtx|rtx|gt|rx)\s*(\d{3,4})\s*(ti|super|sup|xt|s)?(?![a-z])/);
  if (!m) return { kind: "vga", watt: 150, unknown: true };
  const variant = !m[3] ? "" : m[3] === "ti" ? "ti" : m[3] === "xt" ? "xt" : "super";
  const keyName = (m[1] === "rx" ? "rx" : "") + m[2] + variant;
  const w = VGA_W[keyName] ?? VGA_W[(m[1] === "rx" ? "rx" : "") + m[2]];
  return { kind: "vga", model: `${m[1].toUpperCase()} ${m[2]}${variant ? " " + variant : ""}`, watt: w || 150, unknown: !w };
}

function parsePsu(n) {
  if (/(?:^|[^a-z])nut(?![a-z])/.test(n)) return { kind: "psu", notPsu: true };
  let m = n.match(/(\d{3,4})\s*w(?![a-z])/);
  let w = m ? Number(m[1]) : null;
  if (!w) {
    for (const x of n.match(/\d{3,4}/g) || []) {
      const v = Number(x);
      if (v >= 250 && v <= 1650) {
        w = v;
        break;
      }
    }
  }
  return { kind: "psu", watt: w, used: /(?:^|[^a-z])cu(?![a-z])/.test(n) };
}

function parseSsd(n) {
  return { kind: "ssd", nvme: /nvme|m\.?2|pcie/.test(n) };
}

/** Nhận diện thông số 1 món theo danh mục + tên */
export function detectSpec(item) {
  const n = norm(item.name);
  switch (canonCategory(item.category)) {
    case "CPU": return parseCpu(n);
    case "Mainboard": return parseMain(n);
    case "RAM": return parseRam(n);
    case "VGA": return parseVga(n);
    case "Nguồn": return parsePsu(n);
    case "SSD": return parseSsd(n);
    case "HDD": return { kind: "hdd" };
    case "Tản khí":
    case "Fan CPU": return { kind: "cooler" };
    case "Vỏ Case": return { kind: "case" };
    case "Case đồng bộ": return { kind: "prebuilt" };
    case "Laptop": return { kind: "laptop" };
    default: return { kind: "other" };
  }
}

/** Chữ ngắn hiển thị dưới tên món */
export function specLabel(s) {
  if (!s) return "";
  switch (s.kind) {
    case "cpu":
      if (s.unknown) return "chưa nhận diện được đời CPU";
      return [SOCKET_NAME[s.socket], s.igpu ? "có card onboard" : "KHÔNG có card onboard", `~${s.tdp}W`].join(" · ");
    case "main":
      if (s.unknown) return "chưa nhận diện được chipset";
      return [s.chipset, SOCKET_NAME[s.socket], s.ram ? `DDR${s.ram}${s.ramGuessed && s.socket !== "LGA1700" ? "" : ""}` : "DDR4/DDR5?", s.slots ? `${s.slots} khe RAM` : ""]
        .filter(Boolean)
        .join(" · ");
    case "ram":
      return [s.type ? `DDR${s.type}` : "chưa rõ DDR", s.size ? `${s.size}GB` : "", s.bus ? `bus ${s.bus}` : "", s.laptop ? "RAM laptop" : "", s.ecc ? "ECC (server)" : ""]
        .filter(Boolean)
        .join(" · ");
    case "vga":
      return s.unknown ? `chưa rõ model · tính ~${s.watt}W` : `${s.model} · ~${s.watt}W`;
    case "psu":
      if (s.notPsu) return "không phải bộ nguồn";
      return s.watt ? `${s.watt}W${s.used ? " · hàng cũ" : ""}` : "chưa rõ công suất";
    case "ssd":
      return s.nvme ? "M.2 NVMe" : "SATA";
    default:
      return "";
  }
}

const roundUp50 = (w) => Math.ceil(w / 50) * 50;

/**
 * Kiểm tra cả cấu hình.
 * items: [{ name, category, qty, stock, price, product_id }]
 * -> { checks: [{level: "err"|"warn"|"ok"|"info", text}], power: {est, rec, psu}, socket, isBuild }
 */
export function checkBuild(items) {
  const list = items.map((it) => ({ ...it, spec: detectSpec(it) }));
  const by = (kind) => list.filter((x) => x.spec.kind === kind);
  const cpu = by("cpu")[0];
  const main = by("main")[0];
  const rams = by("ram");
  const vgas = by("vga");
  const psu = by("psu").find((x) => !x.spec.notPsu);
  const ssds = by("ssd");
  const checks = [];
  // tag: "compat" = hai món không chạy chung (dùng để lọc danh sách chọn) | "need" = thiếu món | "power" | "stock"
  const err = (text, tag = "compat") => checks.push({ level: "err", text, tag });
  const warn = (text, tag = "compat") => checks.push({ level: "warn", text, tag });
  const ok = (text) => checks.push({ level: "ok", text });
  const info = (text) => checks.push({ level: "info", text });

  const isBuild = !!(cpu || main);

  // --- CPU <-> Main
  if (cpu && main) {
    const c = cpu.spec;
    const b = main.spec;
    if (c.unknown || b.unknown) {
      warn(`Chưa đọc được ${c.unknown ? "đời CPU" : "chipset main"} từ tên — tự kiểm tra lại socket CPU và main.`);
    } else if (c.socket !== b.socket) {
      if (c.socket === "LGA1151v2" && b.socket === "LGA1151")
        err(`CPU đời 8–9 KHÔNG chạy trên main ${b.chipset} (đời 100/200), dù cùng chân 1151. Cần main H310/B360/B365/Z390.`);
      else if (c.socket === "LGA1151" && b.socket === "LGA1151v2")
        err(`CPU đời 6–7 KHÔNG chạy trên main ${b.chipset} (đời 300), dù cùng chân 1151. Cần main H110/B250…`);
      else err(`CPU (${SOCKET_NAME[c.socket]}) không cắm được vào main ${b.chipset} (${SOCKET_NAME[b.socket]}).`);
    } else {
      ok(`CPU và main cùng socket ${SOCKET_NAME[c.socket]}.`);
      if (c.brand === "intel" && c.gen === 11 && ["H410", "B460"].includes(b.chipset))
        err(`Main ${b.chipset} không hỗ trợ CPU đời 11. Cần main H510/B560/Z590.`);
      if (c.brand === "intel" && c.gen >= 13 && ["H610", "B660", "H670", "Z690"].includes(b.chipset))
        warn(`Main ${b.chipset} chạy CPU đời ${c.gen} cần BIOS mới — kiểm tra/nạp BIOS trước khi giao.`);
      if (c.brand === "amd" && b.socket === "AM4") {
        const gen300 = ["A320", "B350", "X370"].includes(b.chipset);
        const gen500 = ["A520", "B550"].includes(b.chipset);
        if (gen500 && c.series <= 2) err(`Main ${b.chipset} không hỗ trợ Ryzen ${c.series}000.`);
        if (c.series === 5 && (gen300 || ["B450", "X470"].includes(b.chipset)))
          warn(`Ryzen 5000 trên main ${b.chipset} cần BIOS mới — kiểm tra trước khi giao.`);
      }
      if (c.k && /^[HB]/.test(b.chipset) && c.brand === "intel") info(`CPU dòng K trên main ${b.chipset}: chạy tốt nhưng không ép xung được.`);
    }
  }

  // --- RAM
  if (rams.length) {
    const types = [...new Set(rams.map((r) => r.spec.type).filter(Boolean))];
    if (types.length > 1) err(`Đang trộn ${types.map((t) => "DDR" + t).join(" + ")} — các thanh RAM phải cùng loại.`);
    const lap = rams.filter((r) => r.spec.laptop);
    if (lap.length && isBuild) err(`"${lap[0].name}" là RAM laptop, không cắm được vào main PC.`);
    const ecc = rams.filter((r) => r.spec.ecc);
    if (main && !main.spec.unknown) {
      const b = main.spec;
      if (ecc.length && !b.socket.startsWith("LGA2011"))
        err(`RAM ECC (server) chỉ chạy trên main X79/X99, không chạy trên main ${b.chipset}.`);
      const t = types[0];
      if (t && b.ram && t !== b.ram) err(`Main ${b.chipset} dùng DDR${b.ram}, RAM đang chọn là DDR${t}.`);
      else if (t && !b.ram && t < 4) err(`Main ${b.chipset} dùng DDR4 hoặc DDR5, không dùng được RAM DDR${t}.`);
      else if (t && !b.ram) warn(`Main ${b.chipset} có cả bản DDR4 và DDR5 — xem lại main là bản D4 hay D5 (RAM đang chọn DDR${t}).`);
      else if (t && b.ram === t && !lap.length) ok(`RAM DDR${t} khớp với main.`);
      const sticks = rams.reduce((s, r) => s + (Number(r.qty) || 1), 0);
      if (b.slots && sticks > b.slots) err(`Main ${b.chipset} chỉ có ${b.slots} khe RAM, đang chọn ${sticks} thanh.`);
    } else if (cpu && !cpu.spec.unknown && types[0]) {
      const need = SOCKET_RAM[cpu.spec.socket];
      if (need && need !== types[0]) err(`CPU ${SOCKET_NAME[cpu.spec.socket]} dùng DDR${need}, RAM đang chọn là DDR${types[0]}.`);
      else if (!need && types[0] < 4) err(`CPU ${SOCKET_NAME[cpu.spec.socket]} dùng DDR4/DDR5, không dùng được RAM DDR${types[0]}.`);
      if (ecc.length && !cpu.spec.xeon) err(`RAM ECC (server) chỉ chạy với CPU Xeon trên main X79/X99, không chạy với "${cpu.name}".`);
    }
    const total = rams.reduce((s, r) => s + (r.spec.size || 0) * (Number(r.qty) || 1), 0);
    const nSticks = rams.reduce((s, r) => s + (Number(r.qty) || 1), 0);
    if (total && isBuild) info(`Tổng RAM: ${total}GB / ${nSticks} thanh${nSticks === 1 ? " (2 thanh sẽ chạy kênh đôi, nhanh hơn)" : ""}.`);
  } else if (isBuild) {
    warn("Chưa chọn RAM.", "need");
  }

  // --- Card đồ họa
  if (cpu && !cpu.spec.unknown && !vgas.length && isBuild) {
    if (!cpu.spec.igpu) err(`CPU "${cpu.name}" không có card onboard — bắt buộc thêm VGA mới lên hình.`, "need");
    else if (main?.spec.socket?.startsWith("LGA2011")) err("Main X79/X99 không có cổng xuất hình — cần thêm VGA.", "need");
  }

  // --- Nguồn
  const drives = list.filter((x) => ["ssd", "hdd"].includes(x.spec.kind)).reduce((s, x) => s + (Number(x.qty) || 1), 0);
  const fans = list.filter((x) => canonCategory(x.category) === "Fan led").reduce((s, x) => s + (Number(x.qty) || 1), 0);
  const vgaW = vgas.reduce((s, v) => s + v.spec.watt * (Number(v.qty) || 1), 0);
  let power = null;
  if (isBuild) {
    const est = 60 + (cpu?.spec.tdp || 90) + vgaW + drives * 8 + fans * 4;
    const rec = Math.max(roundUp50(est * 1.3), 350);
    power = { est, rec, psu: psu?.spec.watt || null };
    if (!psu) warn(`Chưa chọn nguồn — cấu hình này nên dùng nguồn từ ${rec}W.`, "need");
    else if (!psu.spec.watt) warn(`Chưa đọc được công suất nguồn "${psu.name}" — cấu hình cần khoảng ${rec}W.`, "power");
    else if (psu.spec.watt < est) err(`Nguồn ${psu.spec.watt}W không đủ: máy ăn khoảng ${est}W khi tải nặng (nên ≥ ${rec}W).`, "power");
    else if (psu.spec.watt < rec) warn(`Nguồn ${psu.spec.watt}W hơi sát: máy ăn ~${est}W, nên dùng ≥ ${rec}W${psu.spec.used ? " (nguồn cũ càng nên dư)" : ""}.`, "power");
    else ok(`Nguồn ${psu.spec.watt}W đủ dư (máy ăn ~${est}W).`);
    if (vgaW >= 150 && psu?.spec.watt && psu.spec.watt < 450) warn("VGA cần nguồn phụ 6/8 pin — kiểm tra nguồn có đủ dây cấp cho VGA.", "power");
  }

  // --- Ổ cứng
  if (isBuild && !drives) warn("Chưa chọn ổ cứng (SSD/HDD).", "need");
  const nvme = ssds.filter((s) => s.spec.nvme);
  if (nvme.length && main && !main.spec.unknown && !main.spec.m2)
    warn(`Main ${main.spec.chipset} không có khe M.2 — SSD NVMe cần card chuyển PCIe và có thể không khởi động được từ ổ này.`);
  else if (nvme.length && main?.spec.chipset === "H110") info("Main H110: nhiều bản không có khe M.2, kiểm tra lại trước khi lắp SSD NVMe.");

  // --- Còn thiếu
  if (isBuild) {
    const need = [
      ["cpu", "CPU"], ["main", "Mainboard"], ["case", "Vỏ case"], ["cooler", "Tản nhiệt CPU"],
    ].filter(([k]) => !list.some((x) => x.spec.kind === k));
    if (need.length) info(`Còn thiếu: ${need.map((x) => x[1]).join(", ")}.`);
  }

  // --- Kho & giá
  for (const it of items) {
    if (!it.product_id) continue;
    const st = Number(it.stock);
    if (st <= 0) warn(`"${it.name}" đang hết hàng trong kho.`, "stock");
    else if ((Number(it.qty) || 1) > st) warn(`"${it.name}" chỉ còn ${st} trong kho (báo giá ${it.qty}).`, "stock");
    if (!Number(it.price)) warn(`"${it.name}" chưa có giá bán.`, "stock");
  }

  const order = { err: 0, warn: 1, info: 2, ok: 3 };
  checks.sort((a, b) => order[a.level] - order[b.level]);
  return { checks, power, isBuild, socket: cpu?.spec.socket || main?.spec.socket || null };
}

/**
 * Món ứng viên đặt vào cấu hình hiện tại thì sao?
 * -> null (hợp) | { hard: true, text } (không chạy chung) | { hard: false, text } (chạy được nhưng cần lưu ý: nguồn yếu, cần BIOS...)
 */
export function incompatReason(candidate, items, replaceSlot) {
  if (candidate.category === "Nguồn" && detectSpec(candidate).notPsu) return { hard: false, text: "Phụ kiện, không phải bộ nguồn." };
  const base = replaceSlot ? items.filter((x) => x.slot !== replaceSlot) : items;
  const keyOf = (c) => c.level + "|" + c.text;
  const relevant = (c) => (c.tag === "compat" || c.tag === "power") && (c.level === "err" || c.level === "warn");
  const before = new Set(checkBuild(base).checks.filter(relevant).map(keyOf));
  const fresh = checkBuild([...base, { ...candidate, qty: 1, product_id: null }]).checks.filter((c) => relevant(c) && !before.has(keyOf(c)));
  // Lỗi nguồn chỉ tính khi đang chọn chính bộ nguồn (chọn VGA mạnh hơn thì nhắc mềm)
  const hard = fresh.find((c) => c.level === "err" && c.tag === "compat");
  if (hard) return { hard: true, text: hard.text };
  const soft = fresh.find((c) => c.level === "err") || fresh.find((c) => c.level === "warn");
  return soft ? { hard: false, text: soft.text } : null;
}
