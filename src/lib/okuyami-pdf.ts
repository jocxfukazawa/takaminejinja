/**
 * 広報かみごおりの PDF から、お悔やみ欄（氏名・年齢・住所）を読み取る（ブラウザで動かす。年賀状の宛名のページから使う）。
 *
 * 「おくやみ」と「届出分」の見出しを探し、その下の表（氏名・年齢・住所の3列）の行を、
 * 「※同意を得ている人のみ掲載…」の注まで読む。表の右の端は、見出しの行（氏名・年齢・住所）の位置で決める
 * （同じ高さにある右側の記事を混ぜないため）。
 * PDF に字の情報がない字（変体仮名など）は、読み取れずに抜けることがある。
 */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type Obituary = { name: string; age: number; area: string };
export type ObituaryPage = { page: number; period: string; list: Obituary[] };

type Item = { s: string; x: number; y: number };

export async function readObituaries(data: ArrayBuffer): Promise<ObituaryPage | null> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data), cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, isEvalSupported: false }).promise;
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const items: Item[] = content.items
        .filter((t): t is (typeof content.items)[number] & { str: string; transform: number[] } => 'str' in t && !!t.str.trim())
        .map((t) => ({ s: t.str, x: t.transform[4], y: t.transform[5] }));
      const all = items.map((t) => t.s).join('');
      if (!/お\s*く\s*や\s*み/.test(all) || !/届出分/.test(all)) continue;
      const head = items.find((t) => /届出分/.test(t.s));
      if (!head) continue;
      const kuyami = items.filter((t) => /[おくやみ]/.test(t.s) && Math.abs(t.y - head.y) < 12);
      const x0 = Math.min(head.x, ...kuyami.map((t) => t.x)) - 50;
      const hdr = items.filter((t) => /^(氏|名|住|所|年齢|（年齢）|氏\s*名|住\s*所)$/.test(t.s.trim()) && t.y < head.y && t.y > head.y - 40 && t.x > x0);
      const x1 = hdr.length ? Math.max(...hdr.map((t) => t.x)) + 40 : x0 + 230;
      const end = items.find((t) => /同意を得/.test(t.s) && t.y < head.y && t.x > x0 - 30 && t.x < x1);
      const area = items.filter((t) => t.x >= x0 && t.x < x1 && t.y < head.y - 2 && t.y > (end ? end.y + 2 : head.y - 400));
      area.sort((a, b) => b.y - a.y || a.x - b.x);
      const lines: { y: number; items: Item[] }[] = [];
      for (const t of area) {
        const line = lines.find((l) => Math.abs(l.y - t.y) < 4);
        if (line) line.items.push(t);
        else lines.push({ y: t.y, items: [t] });
      }
      const headLine = items.filter((t) => Math.abs(t.y - head.y) < 6 && t.x >= x0).sort((a, b) => a.x - b.x).map((t) => t.s).join('');
      const period = (headLine.match(/([0-9０-９].*届出分)/)?.[1] ?? '').replace(/\s/g, '');
      const list: Obituary[] = [];
      for (const l of lines) {
        const text = l.items.sort((a, b) => a.x - b.x).map((t) => t.s).join(' ').replace(/\s+/g, ' ').trim();
        const m = text.match(/^(.+?)\s*[（(]?\s*(\d{1,3})\s*[）)]?\s+(\S+)$/);
        if (m && !/氏|年齢/.test(m[1])) list.push({ name: m[1].replace(/\s+/g, '　'), age: Number(m[2]), area: m[3] });
      }
      return { page: i, period, list };
    }
    return null;
  } finally {
    await doc.destroy();
  }
}
