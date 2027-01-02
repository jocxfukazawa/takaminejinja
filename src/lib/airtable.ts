/**
 * ご祈祷予約で使う Airtable とのやりとり（Pages Functions から使う）。
 *
 * 必要な環境変数（Cloudflare Pages の「設定 → 変数とシークレット」）:
 *   AIRTABLE_TOKEN          個人用アクセストークン（シークレット）。予約の base だけを読み書きできる権限で作る
 *   AIRTABLE_BASE_ID        base の ID（app で始まる）
 *   AIRTABLE_TABLE          予約の表（名前か tbl で始まる ID）
 *   AIRTABLE_CLOSURE_TABLE  受付停止日の表（名前か ID）
 *   AIRTABLE_RECEPTION_TABLE 当日受付の日の表（名前か ID。設定しなければ「当日受付の日」）
 */

import { normalizeDate, normalizeTime, type Closure, type ReceptionDay } from './reservation';

export interface AirtableEnv {
  AIRTABLE_TOKEN?: string;
  AIRTABLE_BASE_ID?: string;
  AIRTABLE_TABLE?: string;
  AIRTABLE_CLOSURE_TABLE?: string;
  AIRTABLE_RECEPTION_TABLE?: string;
  /** 動作確認用に差し替えるときだけ設定する */
  AIRTABLE_API_URL?: string;
  /** 個人の表（名前か ID。設定しなければ「個人」）。紙の申込書の入力で、登録済みの方を探すのに使う */
  AIRTABLE_PERSON_TABLE?: string;
  /** 世帯・会社の表（名前か ID。設定しなければ「世帯・会社」） */
  AIRTABLE_HOUSE_TABLE?: string;
}

export interface AirtableRecord {
  id: string;
  createdTime: string;
  fields: Record<string, unknown>;
}

/** 予約の表の項目名 */
export const F = {
  status: '予約ステータス',
  date: '御祈祷日',
  time: '御祈祷時刻',
  method: '祈祷方法',
} as const;

/** この状態の予約は枠を空ける */
const CANCELLED = 'キャンセル';
/** この方法の予約は枠を使わない */
const BY_MAIL = '郵送';

const REQUIRED = ['AIRTABLE_TOKEN', 'AIRTABLE_BASE_ID', 'AIRTABLE_TABLE', 'AIRTABLE_CLOSURE_TABLE'] as const;

/** 設定されていない環境変数の名前（値は返さない） */
export const missingSettings = (env: AirtableEnv) => REQUIRED.filter((k) => !env[k]);

export const isConfigured = (env: AirtableEnv) => missingSettings(env).length === 0;

/** Airtable が返したエラー。type は AUTHENTICATION_REQUIRED、INVALID_FILTER_BY_FORMULA などの種類 */
export class AirtableError extends Error {
  constructor(public status: number, public type: string, message: string) {
    super(`Airtable ${status} ${type}: ${message}`);
  }
}

function tableUrl(env: AirtableEnv, table: string) {
  const api = env.AIRTABLE_API_URL || 'https://api.airtable.com/v0';
  return `${api}/${env.AIRTABLE_BASE_ID}/${encodeURIComponent(table)}`;
}

async function call(env: AirtableEnv, url: string, init: RequestInit = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${env.AIRTABLE_TOKEN}`, 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const text = await res.text();
    let type = 'UNKNOWN';
    let message = text;
    try {
      const e = (JSON.parse(text) as { error?: string | { type?: string; message?: string } }).error;
      type = typeof e === 'string' ? e : e?.type ?? type;
      message = typeof e === 'string' ? '' : e?.message ?? '';
    } catch { /* JSON でなければそのまま */ }
    throw new AirtableError(res.status, type, message);
  }
  return res.json();
}

async function listAll(env: AirtableEnv, table: string, params: Record<string, string | string[]>) {
  const records: AirtableRecord[] = [];
  let offset = '';
  do {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      for (const one of Array.isArray(v) ? v : [v]) q.append(k, one);
    }
    if (offset) q.set('offset', offset);
    const data = (await call(env, `${tableUrl(env, table)}?${q}`)) as { records: AirtableRecord[]; offset?: string };
    records.push(...data.records);
    offset = data.offset ?? '';
  } while (offset);
  return records;
}

/** 表を1ページ（最大100行）ずつ読む。offset は前のページの続き（最初は空） */
export async function listPage(env: AirtableEnv, table: string, params: Record<string, string | string[]>, offset = '') {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    for (const one of Array.isArray(v) ? v : [v]) q.append(k, one);
  }
  q.set('pageSize', '100');
  if (offset) q.set('offset', offset);
  return (await call(env, `${tableUrl(env, table)}?${q}`)) as { records: AirtableRecord[]; offset?: string };
}

/**
 * 枠を使っている予約（キャンセル以外・郵送以外で、昨日以降の日付）。
 * 日付の書き方がそろっていない行も取りこぼさないよう、読めない日付の行も含めて取り、こちらで判定し直す。
 */
async function activeBookings(env: AirtableEnv) {
  const parsed = `DATETIME_PARSE(LEFT({${F.date}}, 10), 'YYYY/MM/DD')`;
  const formula =
    `AND({${F.status}} != '${CANCELLED}', {${F.method}} != '${BY_MAIL}', {${F.date}} != '', ` +
    `OR(ISERROR(${parsed}), IS_AFTER(${parsed}, DATEADD(TODAY(), -2, 'days'))))`;
  const records = await listAll(env, env.AIRTABLE_TABLE!, {
    filterByFormula: formula,
    'fields[]': [F.status, F.date, F.time, F.method],
    pageSize: '100',
  });
  return records
    .filter((r) => r.fields[F.status] !== CANCELLED && r.fields[F.method] !== BY_MAIL)
    .map((r) => ({ ...r, slot: slotKey(r.fields[F.date], r.fields[F.time]) }))
    .filter((r): r is AirtableRecord & { slot: string } => r.slot !== null);
}

const slotKey = (date: unknown, time: unknown) => {
  const d = normalizeDate(date);
  const t = normalizeTime(time);
  return d && t ? `${d} ${t}` : null;
};

/** 予約の表の行を読む（印刷ページなど、神社の方だけが使う処理から） */
/** 予約の表以外の表を読む（個人・世帯・会社など） */
export const listTable = listAll;

export async function listRows(env: AirtableEnv, params: Record<string, string | string[]>) {
  return listAll(env, env.AIRTABLE_TABLE!, { pageSize: '100', ...params });
}

/** 埋まっている枠（'YYYY-MM-DD HH:MM'） */
export async function takenSlots(env: AirtableEnv): Promise<Set<string>> {
  return new Set((await activeBookings(env)).map((r) => r.slot));
}

/** 受付停止日の表の項目名（神社の方が名前を少し変えても読めるように、よくある呼び方も受け付ける） */
const CLOSURE_FIELDS = {
  date: ['日付', '日にち', '停止日', '受付停止日', '日'],
  start: ['開始時刻', '開始時間', '開始', 'から'],
  end: ['終了時刻', '終了時間', '終了', 'まで'],
};

const pick = (fields: Record<string, unknown>, names: string[]) => {
  const name = names.find((n) => fields[n] !== undefined && fields[n] !== '');
  return name ? fields[name] : undefined;
};

/**
 * 受付停止の設定。行は多くないので、項目名に頼らず全件を読んでこちらで日付を判定する
 * （時刻の項目がない表や、時刻が空の行は、その日を終日止める）
 */
export async function closures(env: AirtableEnv): Promise<Closure[]> {
  const records = await listAll(env, env.AIRTABLE_CLOSURE_TABLE!, { pageSize: '100' });
  return records
    .map((r) => ({
      date: normalizeDate(pick(r.fields, CLOSURE_FIELDS.date)),
      start: normalizeTime(pick(r.fields, CLOSURE_FIELDS.start)),
      end: normalizeTime(pick(r.fields, CLOSURE_FIELDS.end)),
    }))
    .filter((c): c is Closure => c.date !== null);
}

/**
 * 予約番号（紙の申込書の通し番号にあたる。W＋6桁の続き番号）。
 * Web から入った予約・事前申し込みは、1人に1つずつ、飛ばずに続く番号を付ける。
 */
export const WEB_NO = /^W\d{6}$/;
export const formatWebNo = (n: number) => `W${String(n).padStart(6, '0')}`;

/** いちばん新しい予約番号の数（まだなければ 0） */
export async function lastWebNumber(env: AirtableEnv): Promise<number> {
  const q = new URLSearchParams({
    filterByFormula: `REGEX_MATCH({予約番号}, '^W[0-9]{6}$')`,
    'sort[0][field]': '予約番号',
    'sort[0][direction]': 'desc',
    maxRecords: '1',
    'fields[]': '予約番号',
  });
  const data = (await call(env, `${tableUrl(env, env.AIRTABLE_TABLE!)}?${q}`)) as { records: AirtableRecord[] };
  const no = String(data.records[0]?.fields['予約番号'] ?? '');
  return WEB_NO.test(no) ? Number(no.slice(1)) : 0;
}

/** その番号を使っている行（作られた順） */
export async function recordsWithNumbers(env: AirtableEnv, numbers: string[]) {
  const formula = `OR(${numbers.map((n) => `{予約番号} = '${n.replace(/[^W0-9]/g, '')}'`).join(', ')})`;
  const records = await listAll(env, env.AIRTABLE_TABLE!, { filterByFormula: formula, 'fields[]': ['予約番号'], pageSize: '100' });
  return records.sort((a, b) => a.createdTime.localeCompare(b.createdTime) || a.id.localeCompare(b.id));
}

/** Airtable は1回に10行までしか作れない・消せないので、10行ずつに分ける */
const chunks = <T,>(list: T[]) => Array.from({ length: Math.ceil(list.length / 10) }, (_, i) => list.slice(i * 10, i * 10 + 10));

/** 行をまとめて作る。途中で失敗したら、作った分を消してからエラーにする */
export async function createRecords(env: AirtableEnv, list: Record<string, unknown>[]): Promise<AirtableRecord[]> {
  const created: AirtableRecord[] = [];
  try {
    for (const part of chunks(list)) {
      const data = (await call(env, tableUrl(env, env.AIRTABLE_TABLE!), {
        method: 'POST',
        body: JSON.stringify({ records: part.map((fields) => ({ fields })), typecast: true }),
      })) as { records: AirtableRecord[] };
      created.push(...data.records);
    }
  } catch (e) {
    if (created.length) await deleteRecords(env, created.map((r) => r.id)).catch(() => {});
    throw e;
  }
  return created;
}

/** 行を書き換える。table を省くと予約受付の表 */
export async function updateRecords(env: AirtableEnv, list: { id: string; fields: Record<string, unknown> }[], table = env.AIRTABLE_TABLE!) {
  for (const part of chunks(list)) {
    await call(env, tableUrl(env, table), {
      method: 'PATCH',
      body: JSON.stringify({ records: part, typecast: true }),
    });
  }
}

export async function deleteRecords(env: AirtableEnv, ids: string[]) {
  for (const part of chunks(ids)) {
    const q = new URLSearchParams();
    for (const id of part) q.append('records[]', id);
    await call(env, `${tableUrl(env, env.AIRTABLE_TABLE!)}?${q}`, { method: 'DELETE' });
  }
}

/**
 * 書き込んだ予約（ご家族など複数の行）が、その枠でいちばん先に入ったものかどうか。
 * ほぼ同時に同じ枠へ申し込みがあったときに、後の方を取り消すために使う。
 */
export async function isFirstInSlot(env: AirtableEnv, ids: Set<string>, slot: string) {
  const same = (await activeBookings(env)).filter((r) => r.slot === slot);
  same.sort((a, b) => a.createdTime.localeCompare(b.createdTime) || a.id.localeCompare(b.id));
  return same.length === 0 || ids.has(same[0].id);
}

/** 「当日受付の日」の表の項目名（表記の揺れを許す） */
const RECEPTION_FIELDS = {
  date: ['日付', '日にち', '受付日', '日'],
  start: ['開始時刻', '開始時間', '開始', 'から'],
  end: ['終了時刻', '終了時間', '終了', 'まで'],
  event: ['行事名', '行事の名前', '行事', '名前'],
};

/** 時刻（「9:00」のような文字か、Airtable の「期間」の項目の秒数） */
const timeOf = (v: unknown) =>
  typeof v === 'number' ? `${String(Math.floor(v / 3600)).padStart(2, '0')}:${String(Math.floor((v % 3600) / 60)).padStart(2, '0')}` : normalizeTime(v);

/**
 * 当日受付の日（日付の順）。日付・開始時刻・終了時刻がそろっている行だけ。
 * 行事名は、入っていれば申し込みのページとポスターに出す
 */
export async function receptionDays(env: AirtableEnv): Promise<ReceptionDay[]> {
  const records = await listAll(env, env.AIRTABLE_RECEPTION_TABLE || '当日受付の日', { pageSize: '100' });
  return records
    .map((r) => ({
      date: normalizeDate(pick(r.fields, RECEPTION_FIELDS.date)),
      from: timeOf(pick(r.fields, RECEPTION_FIELDS.start)),
      to: timeOf(pick(r.fields, RECEPTION_FIELDS.end)),
      event: String(pick(r.fields, RECEPTION_FIELDS.event) ?? '').trim(),
    }))
    .filter((d): d is ReceptionDay => !!d.date && !!d.from && !!d.to && d.from < d.to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from));
}

/**
 * 予約の表以外の表に1行作る（提灯奉納など）。
 * 表にない項目（UNKNOWN_FIELD_NAME）は、optional に入っていれば除いて作り直す（表の項目を後から足せるように）
 */
export async function createRow(env: AirtableEnv, table: string, fields: Record<string, unknown>, optional: string[] = []): Promise<AirtableRecord> {
  const rest = { ...fields };
  for (;;) {
    try {
      const data = (await call(env, tableUrl(env, table), {
        method: 'POST',
        body: JSON.stringify({ records: [{ fields: rest }], typecast: true }),
      })) as { records: AirtableRecord[] };
      return data.records[0];
    } catch (e) {
      const unknown = e instanceof AirtableError && e.type === 'UNKNOWN_FIELD_NAME' ? optional.find((f) => f in rest && e.message.includes(`"${f}"`)) : undefined;
      if (!unknown) throw e;
      delete rest[unknown];
    }
  }
}
