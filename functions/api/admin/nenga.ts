/**
 * 年賀状の宛名づくり（/admin/nenga/）のために、台帳の3つの表を読んで返す（神社の方だけ）。
 *
 *   GET /api/admin/nenga?part=ledger&from=2024-01-01&to=…&offset=…  御祈祷・御供（from〜to の行。to は省ける）の日・世帯ID・個人ID・種類・御祈祷内容
 *   GET /api/admin/nenga?part=person&offset=…                  個人（姓・名・生年月日・続柄・死去・印刷しない・世帯ID）
 *   GET /api/admin/nenga?part=house&offset=…                   世帯・会社（名前・種類・郵便番号・住所・建物名等）
 *
 * 1回に読むのは最大 PAGES ページ（1ページ100行）まで。続きがあれば offset を返すので、画面が続きを読みにくる
 * （Cloudflare の1回あたりの通信回数の上限に掛からないように）。宛名の組み立ては画面の側で行う。
 * 表は読むだけで、書き換えない。
 *
 * Cloudflare Access のログインを通ってきたときだけ答える（src/lib/access.ts）。
 */

import { accessUser, type AccessEnv } from '../../../src/lib/access';
import { AirtableError, isConfigured, listPage, type AirtableEnv, type AirtableRecord } from '../../../src/lib/airtable';

interface Env extends AirtableEnv, AccessEnv {
  AIRTABLE_LEDGER_TABLE?: string;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

const PAGES = 12;
const str = (v: unknown) => (Array.isArray(v) ? v.join('、') : v == null ? '' : String(v)).trim();
/** 選択肢の値（複数選択は配列、文字は「、」などで分ける） */
const vals = (v: unknown): string[] =>
  (Array.isArray(v) ? v : v == null ? [] : String(v).split(/[、,，\n]/))
    .map((x) => (typeof x === 'object' && x && 'name' in x ? String((x as { name: unknown }).name) : String(x)).trim())
    .filter((x) => x && !/^rec\w+$/.test(x));
const ids = (v: unknown) => (Array.isArray(v) ? (v as unknown[]).filter((x): x is string => typeof x === 'string' && /^rec\w+$/.test(x)) : []);

/** 表ごとの読み方。optional の項目は、表になければ外して読み直す */
const PARTS = {
  ledger: {
    table: (env: Env) => env.AIRTABLE_LEDGER_TABLE || '御祈祷・御供',
    // 種類は「種類」または「御祈祷・御供」の項目（どちらか、表にあるほう）。お礼状などで絞り込むのに使う
    fields: ['御祈祷・御供日', '世帯ID', '個人ID', '種類', '御祈祷・御供', '御祈祷内容'],
    optional: ['種類', '御祈祷・御供', '御祈祷内容'],
    out: (r: AirtableRecord) => ({
      d: str(r.fields['御祈祷・御供日']).slice(0, 10), h: ids(r.fields['世帯ID']), p: ids(r.fields['個人ID']),
      k: [...vals(r.fields['種類']), ...vals(r.fields['御祈祷・御供'])], c: vals(r.fields['御祈祷内容']),
    }),
  },
  person: {
    table: (env: Env) => env.AIRTABLE_PERSON_TABLE || '個人',
    fields: ['姓', '名', '生年月日', '続柄', '死去', '印刷しない', '世帯ID'],
    optional: ['続柄', '死去', '印刷しない'],
    out: (r: AirtableRecord) => {
      const dead = r.fields['死去'];
      return {
        id: r.id, sei: str(r.fields['姓']), mei: str(r.fields['名']), birth: str(r.fields['生年月日']).slice(0, 10),
        rel: str(r.fields['続柄']), noPrint: !!r.fields['印刷しない'], dead: !!dead && dead !== false, deadDate: typeof dead === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dead) ? dead.slice(0, 10) : '',
        h: ids(r.fields['世帯ID']),
      };
    },
  },
  house: {
    table: (env: Env) => env.AIRTABLE_HOUSE_TABLE || '世帯・会社',
    fields: ['世帯・会社名', '世帯・会社の種類', '郵便番号', '住所', '建物名等'],
    optional: ['建物名等'],
    out: (r: AirtableRecord) => ({
      id: r.id, name: str(r.fields['世帯・会社名']), kind: str(r.fields['世帯・会社の種類']),
      zip: str(r.fields['郵便番号']).replace(/[^0-9]/g, ''), address: str(r.fields['住所']), building: str(r.fields['建物名等']),
    }),
  },
};

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (!(await accessUser(request, env))) return json({ ok: false, error: 'ログインが必要です。ページを再読み込みして、ログインし直してください。' }, 403);
  if (!isConfigured(env)) return json({ ok: false, error: 'Airtable の設定がありません。' }, 500);
  const url = new URL(request.url);
  const name = url.searchParams.get('part') ?? '';
  if (!(name in PARTS)) return json({ ok: false, error: '読む表の指定が正しくありません。' }, 400);
  const part = PARTS[name as keyof typeof PARTS];
  let offset = url.searchParams.get('offset') ?? '';
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  if (name === 'ledger' && !/^\d{4}-\d{2}-\d{2}$/.test(from)) return json({ ok: false, error: 'いつ以降の記録を見るかの指定が正しくありません。' }, 400);
  if (name === 'ledger' && to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) return json({ ok: false, error: 'いつまでの記録を見るかの指定が正しくありません。' }, 400);

  const fields = [...part.fields];
  const params = () => ({
    'fields[]': fields,
    ...(name === 'ledger'
      ? { filterByFormula: `AND({御祈祷・御供日}, NOT(IS_BEFORE({御祈祷・御供日}, '${from}'))${to ? `, NOT(IS_AFTER({御祈祷・御供日}, '${to}'))` : ''})` }
      : {}),
  });
  const rows: unknown[] = [];
  try {
    for (let page = 0; page < PAGES; page++) {
      let data;
      for (;;) {
        try {
          data = await listPage(env, part.table(env), params(), offset);
          break;
        } catch (e) {
          // 表にない項目（続柄など）は外して読み直す
          const missing = e instanceof AirtableError && e.type === 'UNKNOWN_FIELD_NAME' ? part.optional.find((f) => fields.includes(f) && e.message.includes(`"${f}"`)) : undefined;
          if (!missing) throw e;
          fields.splice(fields.indexOf(missing), 1);
        }
      }
      rows.push(...data.records.map(part.out));
      offset = data.offset ?? '';
      if (!offset) break;
    }
  } catch (e) {
    console.error('admin/nenga: Airtable の読み込みに失敗', e);
    const detail = e instanceof AirtableError ? `（${e.message.replace(/^Airtable \d+ /, '')}）` : '';
    return json({ ok: false, error: `「${part.table(env)}」の表を読み込めませんでした。${detail}` }, 502);
  }
  return json({ ok: true, rows, offset, missing: part.fields.filter((f) => !fields.includes(f)) });
};
