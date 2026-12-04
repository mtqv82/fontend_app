// In một đoạn HTML qua iframe ẩn (khổ A5 mặc định)
export function printHtml(title, bodyHtml, { size = "A5 portrait", css = "" } = {}) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(frame);
  const doc = frame.contentWindow.document;
  doc.open();
  doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title>
    <style>
      @page { size: ${size}; margin: 8mm; }
      * { box-sizing: border-box; }
      body { font-family: Arial, sans-serif; color: #111; font-size: 13px; line-height: 1.45; margin: 0;
        print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      table { width: 100%; border-collapse: collapse; }
      th, td { border: 1px solid #333; padding: 5px 6px; }
      th { background: #eef2f7; }
      img { max-width: 100%; height: auto; }
      ${css}
    </style></head><body>${bodyHtml}</body></html>`);
  doc.close();
  const go = () => {
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 1500);
  };
  // Chờ ảnh (logo) tải xong rồi mới in
  const imgs = [...doc.images].filter((i) => !i.complete);
  if (!imgs.length) setTimeout(go, 50);
  else {
    let left = imgs.length;
    const done = () => --left <= 0 && go();
    imgs.forEach((i) => i.addEventListener("load", done) || i.addEventListener("error", done));
    setTimeout(() => left > 0 && ((left = 0), go()), 1500);
  }
}
