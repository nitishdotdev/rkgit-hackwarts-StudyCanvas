// ============================================================
//  StudyCanvas – pdf-export.js
//  A small PDF writer with no dependencies. Each board page becomes
//  one JPEG image (DCTDecode), sized to the board. This replaces the
//  jsPDF script that was previously loaded from a CDN without an
//  integrity hash.
// ============================================================
(function () {
  'use strict';

  const enc = new TextEncoder();

  // Titles can contain any Unicode text, so encode them as UTF-16BE hex.
  function pdfText(text) {
    let hex = 'FEFF';
    for (const ch of String(text)) {
      const cp = ch.codePointAt(0);
      if (cp > 0xFFFF) {
        const v = cp - 0x10000;
        hex += (0xD800 + (v >> 10)).toString(16).padStart(4, '0');
        hex += (0xDC00 + (v & 0x3FF)).toString(16).padStart(4, '0');
      } else {
        hex += cp.toString(16).padStart(4, '0');
      }
    }
    return '<' + hex.toUpperCase() + '>';
  }

  // data:image/jpeg;base64,... → Uint8Array
  function dataURLToBytes(dataURL) {
    const comma = dataURL.indexOf(',');
    const bin = atob(dataURL.slice(comma + 1));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // images: [{ jpeg: Uint8Array, width: px, height: px }]  (one per page)
  // width/height: page size in CSS pixels, used as PDF points.
  function build({ title, width, height, images }) {
    const n = images.length;
    const total = 3 + 3 * n;                       // catalog, pages, info, then 3 objects per page
    const pageNum = i => 4 + 3 * i;
    const contentNum = i => 5 + 3 * i;
    const imageNum = i => 6 + 3 * i;

    const chunks = [];
    const offsets = new Array(total + 1).fill(0);
    let length = 0;

    const pushBytes = b => { chunks.push(b); length += b.length; };
    const pushText = s => pushBytes(enc.encode(s));
    const begin = num => { offsets[num] = length; pushText(`${num} 0 obj\n`); };
    const end = () => pushText('\nendobj\n');

    // Header with a binary comment so transfer tools treat the file as binary.
    pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34, 0x0A,
                              0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));   // %PDF-1.4 %âãÏÓ

    begin(1);
    pushText('<< /Type /Catalog /Pages 2 0 R >>');
    end();

    begin(2);
    const kids = images.map((_, i) => `${pageNum(i)} 0 R`).join(' ');
    pushText(`<< /Type /Pages /Kids [ ${kids} ] /Count ${n} >>`);
    end();

    begin(3);
    pushText(`<< /Title ${pdfText(title)} /Producer (StudyCanvas) /Creator (StudyCanvas) >>`);
    end();

    images.forEach((img, i) => {
      begin(pageNum(i));
      pushText(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] ` +
               `/Resources << /XObject << /Im${i} ${imageNum(i)} 0 R >> >> ` +
               `/Contents ${contentNum(i)} 0 R >>`);
      end();

      const content = `q ${width} 0 0 ${height} 0 0 cm /Im${i} Do Q`;
      begin(contentNum(i));
      pushText(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      end();

      begin(imageNum(i));
      pushText(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} ` +
               `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode ` +
               `/Length ${img.jpeg.length} >>\nstream\n`);
      pushBytes(img.jpeg);
      pushText('\nendstream');
      end();
    });

    const xrefOffset = length;
    let xref = `xref\n0 ${total + 1}\n0000000000 65535 f \n`;
    for (let num = 1; num <= total; num++) {
      xref += String(offsets[num]).padStart(10, '0') + ' 00000 n \n';
    }
    pushText(xref);
    pushText(`trailer\n<< /Size ${total + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

    const out = new Uint8Array(length);
    let at = 0;
    for (const c of chunks) { out.set(c, at); at += c.length; }
    return out;
  }

  // Safe file name from a board title.
  function fileName(title) {
    const clean = String(title || '')
      .replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    return (clean || 'StudyCanvas board') + '.pdf';
  }

  function download(bytes, name) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  window.StudyCanvasPDF = { build, dataURLToBytes, fileName, download };
})();
