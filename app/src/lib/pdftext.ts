// HORD-86 (Keith's call, 14 Dec): a PDF's own text, read in the browser. Nothing is uploaded or kept but the text,
// and no model reads it. A scan with no text layer has nothing to give here; OCR waits.
// pdf.js loads only when a PDF is opened, so it costs the rest of the app nothing.

export type PdfText = { title: string; author: string; pages: number; text: string };

type Item = { str: string; hasEOL?: boolean; transform: number[]; height: number };

/** Lines into paragraphs: a gap wider than the usual line spacing, or a page break, starts a new one. */
export function paragraphs(pages: Item[][]): string {
  const out: string[] = [];
  for (const items of pages) {
    const lines: { y: number; h: number; text: string }[] = [];
    let cur: { y: number; h: number; text: string } | null = null;
    for (const it of items) {
      const y = it.transform[5];
      if (!cur || (Math.abs(y - cur.y) > Math.max(2, it.height * 0.5) && !it.str.match(/^\s*$/))) {
        if (cur) lines.push(cur);
        cur = { y, h: it.height || 10, text: "" };
      }
      cur.text += it.str;
      if (it.hasEOL) { lines.push(cur); cur = null; }
    }
    if (cur) lines.push(cur);
    const real = lines.map((l) => ({ ...l, text: l.text.replace(/\s+/g, " ").trim() })).filter((l) => l.text);
    const gaps = real.slice(1).map((l, i) => Math.abs(real[i].y - l.y)).filter((g) => g > 0).sort((a, b) => a - b);
    const usual = gaps[Math.floor((gaps.length - 1) / 4)] ?? 12; // the usual line spacing: wider gaps are paragraph breaks
    let para = "";
    real.forEach((l, i) => {
      const gap = i ? Math.abs(real[i - 1].y - l.y) : 0;
      if (i && gap > usual * 1.45) { out.push(para); para = ""; }
      para = !para ? l.text : para.endsWith("-") && /^[a-z]/.test(l.text) ? para.slice(0, -1) + l.text : `${para} ${l.text}`;
    });
    if (para) out.push(para);
  }
  return out.map((p) => p.trim()).filter(Boolean).join("\n\n");
}

export async function readPdf(file: File, progress?: (done: number, of: number) => void): Promise<PdfText> {
  const pdfjs = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer())}).promise;
  try {
    const meta = await doc.getMetadata().catch(() => null);
    const info = (meta?.info ?? {}) as { Title?: string; Author?: string };
    const pages: Item[][] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      pages.push(content.items.filter((x) => "str" in x) as unknown as Item[]);
      progress?.(n, doc.numPages);
    }
    const fromName = file.name.replace(/\.pdf$/i, "").replace(/[_]+/g, " ").trim();
    const title = (info.Title ?? "").trim();
    return {
      title: title && !/^(untitled|microsoft word|document\d*)/i.test(title) ? title : fromName,
      author: (info.Author ?? "").trim(), pages: doc.numPages, text: paragraphs(pages),
    };
  } finally { doc.destroy(); }
}
