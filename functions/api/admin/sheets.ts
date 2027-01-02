/**
 * 祈祷申込書の印刷用に、予約受付の表から Web の予約・事前申し込み・当日受付を返す（神社の方だけ）。
 *
 *   GET /api/admin/sheets?date=2027-01-10   その日の予約・事前申し込み（キャンセルを除く）
 *   GET /api/admin/sheets?no=W000121        その予約番号の予約（同じ予約グループのご家族も）
 *   GET /api/admin/sheets?reception=2027-01-09  その日の当日受付だけ（当日受付の自動印刷のページが使う）
 *
 * sheets は普通の祈祷申込書、children は七五三詣・初宮詣の申込書（どちらも1人1枚）。
 *
 * Cloudflare Access のログインを通ってきたときだけ答える（src/lib/access.ts）。
 */

import { accessUser, type AccessEnv } from '../../../src/lib/access';
import { isConfigured, listRows, type AirtableEnv } from '../../../src/lib/airtable';
import { addReceptionExtra, childFees, toChildSheets, toSheet, type Sheet } from '../../../src/lib/sheet';
import { addressKana, addressKanaWithoutZip, type ZipKanaFile } from '../../../src/lib/address-kana';

type Env = AirtableEnv & AccessEnv & { ASSETS?: { fetch: typeof fetch } };

/**
 * 申込書の住所のふりがなを入れる（郵便番号の頭3桁ごとの読みのファイル public/zipkana/ から）。
 * 郵便番号がない方は、兵庫県のファイル（hyogo.json）の中から住所で探す。
 * ファイルが読めなくても、ふりがなが空になるだけで印刷はできる
 */
async function addAddressKana(request: Request, env: Env, sheets: Pick<Sheet, 'zip' | 'address' | 'addressKana'>[]) {
  const load = async (name: string) => {
    try {
      const url = new URL(`/zipkana/${name}.json`, request.url);
      const res = env.ASSETS ? await env.ASSETS.fetch(url) : await fetch(url);
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  };
  const digits = (s: { zip: string }) => s.zip.replace(/\D/g, '');
  const heads = [...new Set(sheets.map(digits).filter((z) => z.length === 7).map((z) => z.slice(0, 3)))];
  const files = new Map<string, ZipKanaFile | null>(await Promise.all(heads.map(async (h) => [h, await load(h)] as const)));
  const hyogo: ZipKanaFile[] | null = sheets.some((s) => !digits(s) && s.address[0]) ? ((await load('hyogo')) ?? []) : null;
  for (const s of sheets) {
    const z = digits(s);
    if (!s.address[0]) s.addressKana = '';
    else if (!z) s.addressKana = addressKanaWithoutZip(s.address[0], hyogo ?? []);
    else s.addressKana = addressKana(z, s.address[0], files.get(z.slice(0, 3)));
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

const FIELDS = [
  '予約番号', '予約グループ', '代表者', '予約ステータス', '受付経路', '御祈祷日', '御祈祷時刻', '祈祷方法',
  '名前', 'ふりがな', '名前の特殊文字', '性別', '生年月日', '郵便番号', '住所', '建物名等', '電話番号',
  '御祈祷内容', '父母の名前', '腹帯のお祓い', '車名・ナンバー', '納入方法', '予約の初穂料合計', '初穂料',
];

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (!(await accessUser(request, env))) return json({ ok: false, error: 'ログインが必要です。' }, 403);
  if (!isConfigured(env)) return json({ ok: false, error: 'Airtable の設定がありません。' }, 500);

  const url = new URL(request.url);
  const date = url.searchParams.get('date') ?? '';
  const no = (url.searchParams.get('no') ?? '').toUpperCase();
  const reception = url.searchParams.get('reception') ?? '';
  const web = `OR({受付経路} = 'Webフォーム', {受付経路} = '事前申込', {受付経路} = '当日受付')`;
  let formula: string;
  if (/^\d{4}-\d{2}-\d{2}$/.test(reception)) {
    formula = `AND({受付経路} = '当日受付', {予約ステータス} != 'キャンセル', LEFT({御祈祷日}, 10) = '${reception.replace(/-/g, '/')}')`;
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    formula = `AND(${web}, {予約ステータス} != 'キャンセル', LEFT({御祈祷日}, 10) = '${date.replace(/-/g, '/')}')`;
  } else if (/^W\d{6}$/.test(no)) {
    formula = `AND(${web}, OR({予約番号} = '${no}', {予約グループ} = '${no}'))`;
  } else {
    return json({ ok: false, error: '日付か予約番号を指定してください。' }, 400);
  }

  try {
    const list = (filterByFormula: string) => listRows(env, { filterByFormula, 'fields[]': FIELDS, 'sort[0][field]': '予約番号' });
    let rows = await list(formula);
    // ご家族のお一人の番号で探したときも、同じ予約のご家族をまとめて出す（ごきょうだいの初穂料を正しく書くため）
    const group = String(rows.find((r) => r.fields['予約番号'] === no)?.fields['予約グループ'] ?? '');
    if (/^W\d{6}$/.test(no) && /^W\d{6}$/.test(group) && group !== no) {
      rows = await list(`AND(${web}, OR({予約番号} = '${group}', {予約グループ} = '${group}'))`);
    }
    const sheets = rows.map((row) => toSheet(row).sheet).filter((s) => s != null);
    // 七五三詣・初宮詣は別の形の申込書（ごきょうだいの初穂料は、年上の方の1枚にまとめて書く）
    const children = childFees(rows.flatMap(toChildSheets));
    addReceptionExtra(rows, [...sheets, ...children]);
    // 申込書の初穂料の欄：カード払いの方だけ、予約受付の「初穂料」の額を書く（同じ方の申込書が2枚になるときは1枚目だけ）。
    // ほかの方は、計算した額は目安でお納めいただく額とは限らないので、空けておく（受付で手書きする）
    const paid = new Map(rows.map((r) => [String(r.fields['予約番号'] ?? ''), Number(r.fields['初穂料']) || 0]));
    const written = new Set<string>();
    for (const s of [...sheets, ...children]) {
      const fee = s.card && !written.has(s.no) ? paid.get(s.no) ?? 0 : 0;
      if (fee) written.add(s.no);
      s.fee = fee;
    }
    await addAddressKana(request, env, [...sheets, ...children]);
    return json({ ok: true, sheets, children });
  } catch (e) {
    console.error('admin/sheets: Airtable の読み込みに失敗', e);
    return json({ ok: false, error: 'Airtable を読み込めませんでした。' }, 502);
  }
};
