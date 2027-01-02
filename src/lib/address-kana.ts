/**
 * 申込書の「住所のふりがな」を、郵便番号と住所から作る。
 * 読みは日本郵便の郵便番号データ（public/zipkana/、scripts/build-zipkana.mjs で作る）の
 * 都道府県・市区町村・町域の読み。そのあとの番地などはそのまま続ける（建物名は書かない）。
 * 郵便番号が見つからない・住所が郵便番号の市区町村と合わないときは空（手で書く）。
 */

/** public/zipkana/678.json の中身 */
export interface ZipKanaFile {
  c: [string, string, string, string][];
  z: Record<string, [number, string, string][]>;
}

const norm = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim();
/** 先頭の空白を除いて、word で始まっていれば残りを返す */
const after = (s: string, word: string | RegExp): string | null => {
  const t = s.replace(/^\s+/, '');
  if (typeof word === 'string') return t.startsWith(word) ? t.slice(word.length) : null;
  const m = t.match(word);
  return m ? t.slice(m[0].length) : null;
};
const KANJI = '〇一二三四五六七八九';
/** 漢数字（1〜99）を数に（一 → 1、十一 → 11、二十 → 20） */
const kanjiToNumber = (k: string) => {
  const m = k.match(/^(?:([二三四五六七八九])?十)?([一二三四五六七八九])?$/);
  if (!m) return null;
  return (k.includes('十') ? (m[1] ? KANJI.indexOf(m[1]) : 1) * 10 : 0) + (m[2] ? KANJI.indexOf(m[2]) : 0);
};
/** 町域の漢数字は、算用数字で書かれていても合うようにする（北一条西 ↔ 北1条西） */
const townPattern = (town: string) =>
  new RegExp('^(?:大字)?' + town.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[一二三四五六七八九十]+/g, (k) => {
    const n = kanjiToNumber(k);
    return n ? `(?:${k}|${n})` : k;
  }));

/** 郡を書かない住所（「上郡町山野里…」）のために、郡の部分を除いた名前と読み */
const withoutGun = (city: string, kana: string): [string, string] | null => {
  const m = city.match(/^(.+?郡)(.+)$/);
  if (!m) return null;
  const i = kana.indexOf('ぐん');
  return i > 0 ? [m[2], kana.slice(i + 2)] : null;
};

export function addressKana(zip: string, address: string, data: ZipKanaFile | null | undefined): string {
  const z = zip.replace(/\D/g, '');
  const entries = z.length === 7 ? data?.z[z.slice(3)] : undefined;
  if (!entries?.length) return '';
  const a = norm(address);
  let best: { score: number; kana: string } | null = null;
  for (const [ci, town, townKana] of entries) {
    const [pref, prefKana, city, cityKana] = data!.c[ci];
    let rest = a;
    let kana = '';
    let score = 0;
    let r = after(rest, pref);
    if (r !== null) {
      kana += prefKana + '　';
      rest = r;
      score += 1;
    }
    const short = withoutGun(city, cityKana);
    if ((r = after(rest, city)) !== null) {
      // 郡と町村の間も区切る（あこうぐん　かみごおりちょう）
      kana += (short ? cityKana.replace(/ぐん/, 'ぐん　') : cityKana) + '　';
      rest = r;
    } else if (short && (r = after(rest, short[0])) !== null) {
      kana += short[1] + '　';
      rest = r;
    } else continue; // 市区町村が合わない
    score += 2;
    if (town && (r = after(rest, townPattern(town))) !== null) {
      kana += townKana + '　';
      rest = r;
      score += 2;
    }
    // 番地のあとに空白を空けて建物名が続いていれば、建物名は書かない
    rest = rest.replace(/^\s+/, '').split(' ')[0];
    if (!best || score > best.score) best = { score, kana: (kana + rest).trim() };
  }
  return best?.kana ?? '';
}
