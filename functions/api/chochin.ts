/**
 * 提灯奉納のお申込み（/chochin2027/ のフォーム）を、Airtable の「提灯奉納」の表に1行で記録する。
 *
 *   POST /api/chochin   { data: {...}, turnstile: "…", website: "" }
 *
 * 表（同じ base。名前か ID を環境変数 AIRTABLE_CHOCHIN_TABLE に。設定しなければ「提灯奉納」）の項目：
 *   受付番号（1行テキスト。T0001 から）・受付日時（日付と時刻）・受付状況（単一選択。新規で入る）・
 *   区分・氏名・名称・電話番号・メールアドレス・郵便番号・住所・建物名等・名入れ（単一選択）・提灯の記入名・
 *   申込数（単一選択）・希望張数（数値）・奉納金（数値。3張以上は空）・納入方法・分割回数（数値）・
 *   連絡事項（長いテキスト）・申込内容（長いテキスト。入力をまとめたもの）
 * 申込内容のほかは、表になくても記録できる（その項目を除いて記録する）。
 * 社務所へのお知らせは、Airtable の Automations（新しい行ができたらメール）で送る。
 */

import { createRow, listPage, type AirtableEnv } from '../../src/lib/airtable';

interface Env extends AirtableEnv {
  TURNSTILE_SECRET_KEY?: string;
  AIRTABLE_CHOCHIN_TABLE?: string;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (error: string, status = 400) => json({ ok: false, error }, status);
const CALL = 'お手数ですが、社務所（0791-52-6464）へお電話ください。';

async function verifyTurnstile(token: string, secret: string, ip: string | null) {
  const body = new FormData();
  body.append('secret', secret);
  body.append('response', token);
  if (ip) body.append('remoteip', ip);
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    return ((await res.json()) as { success: boolean }).success;
  } catch (e) {
    console.error('chochin: Turnstile の検証に失敗', e);
    return false;
  }
}

const str = (v: unknown, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const text = (v: unknown, max = 2000) => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
const digits = (v: unknown) => String(v ?? '').normalize('NFKC').replace(/\D/g, '');
const num = (v: unknown, min: number, max: number) => {
  const n = Number(digits(v));
  return digits(v) && n >= min && n <= max ? n : null;
};

/** 次の受付番号（T0001, T0002, …） */
async function nextNumber(env: Env, table: string) {
  try {
    const page = await listPage(env, table, { 'fields[]': ['受付番号'], 'sort[0][field]': '受付番号', 'sort[0][direction]': 'desc', maxRecords: '1', filterByFormula: "REGEX_MATCH({受付番号}, '^T\\\\d{4}$')" });
    const last = Number(String(page.records[0]?.fields['受付番号'] ?? 'T0').slice(1)) || 0;
    return `T${String(last + 1).padStart(4, '0')}`;
  } catch {
    // 受付番号の項目がないときなど：日時で番号を作る
    return `T${new Date(Date.now() + 9 * 3600e3).toISOString().replace(/\D/g, '').slice(2, 12)}`;
  }
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.AIRTABLE_TOKEN || !env.AIRTABLE_BASE_ID || !env.TURNSTILE_SECRET_KEY) {
    console.error('chochin: 環境変数が設定されていません');
    return fail(`ただいまお申込みを受け付けられません。${CALL}`, 500);
  }
  let body: { data?: Record<string, unknown>; turnstile?: string; website?: string };
  try {
    body = await request.json();
  } catch {
    return fail('送信内容を読み取れませんでした。');
  }
  if (str(body.website)) return json({ ok: true, no: '' }); // ボット
  if (!body.turnstile || !(await verifyTurnstile(body.turnstile, env.TURNSTILE_SECRET_KEY, request.headers.get('CF-Connecting-IP')))) {
    return fail('確認（ロボットでないことの確認）ができませんでした。ページを再読み込みして、もう一度お試しください。');
  }

  const d = body.data ?? {};
  const v = {
    kind: str(d.kind) === '法人・団体・屋号' ? '法人・団体・屋号' : '個人',
    name: str(d.name, 100),
    tel: str(d.tel, 30),
    email: str(d.email, 200),
    zip: digits(d.zip),
    address: str(d.address, 300),
    building: str(d.building, 200),
    naire: str(d.naire) === '希望しない' ? '希望しない' : '希望する',
    lantern: str(d.lantern, 100),
    qty: ['1', '2', 'many'].includes(str(d.qtyopt)) ? str(d.qtyopt) : '',
    many: num(d.many, 3, 999),
    pay: str(d.pay) === '分割' ? '分割' : '一括',
    split: num(d.split, 2, 60),
    note: text(d.note),
  };
  if (!v.name) return fail('ご奉納者名をご入力ください。');
  if (digits(v.tel).length < 9) return fail('電話番号をご入力ください。');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return fail('メールアドレスを正しくご入力ください。');
  if (v.zip.length !== 7) return fail('郵便番号（7桁）をご入力ください。');
  if (v.address.length < 5) return fail('ご住所をご入力ください。');
  if (v.naire === '希望する' && !v.lantern) return fail('提灯にお入れするお名前をご入力ください。');
  if (v.naire === '希望しない') v.lantern = '';
  if (!v.qty) return fail('お申込み数をお選びください。');
  if (v.kind === '法人・団体・屋号' && v.pay === '分割') return fail('法人・団体・屋号でのご奉納は、一括でのお納めをお願いいたします。');
  // 分割は1回あたり5,000円以上（１張は6回まで、２張は10回まで）
  const price = v.qty === '1' ? 30000 : v.qty === '2' ? 50000 : null;
  if (v.pay === '分割' && v.split && price && v.split > price / 5000) return fail(`分割は1回あたり5,000円以上でお願いいたします（${v.qty === '1' ? '１張は6回' : '２張は10回'}まで）。`);

  const qtyLabel = v.qty === '1' ? '1張' : v.qty === '2' ? '2張' : '3張以上';
  const amount = v.qty === '1' ? 30000 : v.qty === '2' ? 50000 : null;
  const zip = `${v.zip.slice(0, 3)}-${v.zip.slice(3)}`;
  const table = env.AIRTABLE_CHOCHIN_TABLE || '提灯奉納';
  const no = await nextNumber(env, table);
  const summary = [
    `受付番号：${no}`,
    `ご奉納者の区分：${v.kind}`,
    `ご奉納者氏名（法人・団体名）：${v.name}`,
    `電話番号：${v.tel}`,
    `メールアドレス：${v.email}`,
    `ご住所：〒${zip} ${v.address}`,
    `建物名等：${v.building || '（なし）'}`,
    `提灯への名入れ：${v.naire}`,
    `提灯の記入名：${v.lantern || '（名入れなし）'}`,
    `お申込み数：${qtyLabel}${amount ? `（${amount.toLocaleString('ja-JP')}円）` : `（金額はご相談）　希望張数：${v.many ? `${v.many}張` : '未定'}`}`,
    `納入方法：${v.pay}${v.pay === '分割' ? (v.split ? `（${v.split}回希望）` : '（回数は相談）') : ''}`,
    `ご連絡事項：${v.note || '（なし）'}`,
  ].join('\n');

  const fields: Record<string, unknown> = {
    受付番号: no,
    受付日時: new Date().toISOString(),
    受付状況: '新規',
    区分: v.kind,
    '氏名・名称': v.name,
    電話番号: v.tel,
    メールアドレス: v.email,
    郵便番号: zip,
    住所: v.address,
    建物名等: v.building,
    名入れ: v.naire,
    提灯の記入名: v.lantern,
    申込数: qtyLabel,
    希望張数: v.many,
    奉納金: amount,
    納入方法: v.pay,
    分割回数: v.pay === '分割' ? v.split : null,
    連絡事項: v.note,
    申込内容: summary,
  };
  for (const k of Object.keys(fields)) if (fields[k] === null || fields[k] === '') delete fields[k];
  try {
    await createRow(env, table, fields, Object.keys(fields).filter((k) => k !== '申込内容'));
  } catch (e) {
    console.error('chochin: Airtable に記録できませんでした', e);
    return fail(`送信に失敗しました。${CALL}`, 502);
  }
  return json({ ok: true, no });
};
