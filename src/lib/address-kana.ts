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

const norm = (s: string) => s.normalize('NFKC').replace(/\s+/g, '');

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
    if (rest.startsWith(pref)) {
      kana += prefKana + '　';
      rest = rest.slice(pref.length);
      score += 1;
    }
    const short = withoutGun(city, cityKana);
    if (rest.startsWith(city)) {
      // 郡と町村の間も区切る（あこうぐん　かみごおりちょう）
      kana += (withoutGun(city, cityKana) ? cityKana.replace(/ぐん/, 'ぐん　') : cityKana) + '　';
      rest = rest.slice(city.length);
    } else if (short && rest.startsWith(short[0])) {
      kana += short[1] + '　';
      rest = rest.slice(short[0].length);
    } else continue; // 市区町村が合わない
    score += 2;
    if (town) {
      const r = rest.replace(/^大字/, '');
      if (r.startsWith(town)) {
        kana += townKana + '　';
        rest = r.slice(town.length);
        score += 2;
      }
    }
    if (!best || score > best.score) best = { score, kana: (kana + rest).trim() };
  }
  return best?.kana ?? '';
}
