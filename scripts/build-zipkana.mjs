/**
 * 日本郵便の郵便番号データ（utf_ken_all.csv）から、申込書の「住所のふりがな」に使う読みのファイルを作る。
 *
 *   node scripts/build-zipkana.mjs utf_ken_all.csv
 *
 * データは https://www.post.japanpost.jp/service/search/zipcode/download/utf-zip.html の
 * 「読み仮名データの促音・拗音を小書きで表記するもの（UTF-8）」（utf_ken_all.zip）を解凍したもの。
 * public/zipkana/678.json のように、郵便番号の頭3桁ごとに1つのファイルにする。
 *   { "c": [["兵庫県","ひょうごけん","赤穂郡上郡町","あこうぐんかみごおりちょう"], ...],
 *     "z": { "1273": [[0, "赤松", "あかまつ"]], ... } }   ← c の何番目の市区町村か・町域・町域の読み
 * 郵便番号のない方のために、兵庫県の分をまとめた public/zipkana/hyogo.json も作る。
 * 町名・地名が変わったときは、新しいデータで作り直す（年に1回くらいでよい）。
 */
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';

const file = process.argv[2];
if (!file) throw new Error('utf_ken_all.csv のパスを指定してください');
const hira = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/ヵ/g, 'か').replace(/ヶ/g, 'け');
/** 町域の（　）の中（「１〜３丁目」「次のビルを除く」など）や、町域でない書き方は読みに使わない */
const cleanTown = (name, kana) => {
  name = name.replace(/（.*$/, '').trim();
  kana = kana.replace(/[（(].*$/, '').trim();
  if (/以下に掲載がない場合|の次に番地がくる場合|^一円$/.test(name) || /一円$/.test(name) && name.length > 2) return ['', ''];
  return [name, hira(kana)];
};

const rows = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => l.split(',').map((v) => v.replace(/^"|"$/g, '')));
// 町域が長いと、同じ郵便番号の行に分かれて続く（（　）が閉じるまで）ので、つなげる
const merged = [];
for (let i = 0; i < rows.length; i++) {
  const r = [...rows[i]];
  while (r[8].includes('（') && !r[8].includes('）') && i + 1 < rows.length && rows[i + 1][2] === r[2]) {
    i++;
    r[8] += rows[i][8];
    r[5] += rows[i][5];
  }
  merged.push(r);
}

const out = new Map();
for (const r of merged) {
  const [zip, prefK, cityK, townK, pref, city, town] = [r[2], r[3], r[4], r[5], r[6], r[7], r[8]];
  const head = zip.slice(0, 3);
  if (!out.has(head)) out.set(head, { c: [], ci: new Map(), z: {} });
  const o = out.get(head);
  const key = `${pref}|${city}`;
  if (!o.ci.has(key)) { o.ci.set(key, o.c.length); o.c.push([pref, hira(prefK), city, hira(cityK)]); }
  const [t, tk] = cleanTown(town, townK);
  const list = (o.z[zip.slice(3)] ??= []);
  if (!list.some((e) => e[0] === o.ci.get(key) && e[1] === t)) list.push([o.ci.get(key), t, tk]);
}
rmSync('public/zipkana', { recursive: true, force: true });
mkdirSync('public/zipkana', { recursive: true });
let bytes = 0;
for (const [head, o] of out) {
  const s = JSON.stringify({ c: o.c, z: o.z });
  bytes += s.length;
  writeFileSync(`public/zipkana/${head}.json`, s);
}
// 郵便番号のない方のために、兵庫県（65〜67 で始まる地域）をまとめた hyogo.json も作る
const hyogo = [...out].filter(([h]) => h >= '650' && h <= '679').map(([, o]) => ({ c: o.c, z: o.z }));
writeFileSync('public/zipkana/hyogo.json', JSON.stringify(hyogo));
console.log(`${out.size} ファイル、${merged.length} 件、${(bytes / 1024 / 1024).toFixed(1)} MB`);
