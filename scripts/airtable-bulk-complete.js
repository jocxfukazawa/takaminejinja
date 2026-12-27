/**
 * 予約受付の「まとめて登録完了」ボタン：「確認・登録の状態」が「完了」の行の予約ステータスを、まとめて「登録完了」にする
 * （Airtable のオートメーション「When a button is clicked」→「Run script」に貼り付けて使う）
 *
 * 対象：
 *   - 「確認・登録の状態」が「完了」（「要確認」「エラー」「試し運転」の行は変えない）
 *   - 予約ステータスが「予約確定」か「事前申込」
 *   - 御祈祷日が今日まで（先の予約は変えない）
 * 同じ予約グループの行は、まとめて変える（一部の方だけ登録完了にならないように）。
 * 「登録完了」になると、「御祈祷・御供」を作るオートメーションが1行ずつ動くので、1回に変える数を LIMIT までにしている。
 * 残りがあれば、もう一度押すと続きを変える。
 *
 * DRY_RUN = true のあいだは、何も変えずに、変える予定の行だけを出す。
 */

// ── 設定 ──
const DRY_RUN = true; // true：変えずに、予定だけ出す。false：本当に変える
const LIMIT = 50; // 1回に変える行の数の上限（はじめは 5 くらいにして、「御祈祷・御供」を確かめるとよい）

const T_RESERVE = '予約受付';
const F = {
  state: '確認・登録の状態', status: '予約ステータス', date: '御祈祷日', group: '予約グループ', name: '名前',
};
const FROM = ['予約確定', '事前申込'];
const TO = '登録完了';
const DONE = '完了';

// ── ここから下は変えない ──
const reserve = base.getTable(T_RESERVE);
const names = new Set(reserve.fields.map((f) => f.name));
const missing = [F.state, F.status].filter((n) => !names.has(n));
if (missing.length) throw new Error(`「${T_RESERVE}」の表に、次の項目がありません：${missing.join('、')}`);
const statusField = reserve.fields.find((f) => f.name === F.status);
if (!(statusField.options?.choices ?? []).some((c) => c.name === TO)) throw new Error(`「${F.status}」に「${TO}」の選択肢がありません。`);

const want = Object.values(F).filter((n) => names.has(n));
const all = await reserve.selectRecordsAsync({ fields: want });
const s = (r, f) => (names.has(f) ? r.getCellValueAsString(f).trim() : '');
const dateOf = (r) => {
  const m = s(r, F.date).match(/(\d{4})\D(\d{1,2})\D(\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
};
const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const targets = all.records
  .filter((r) => s(r, F.state) === DONE && FROM.includes(s(r, F.status)) && (!dateOf(r) || dateOf(r) <= today))
  .sort((a, b) => (dateOf(a) || '0').localeCompare(dateOf(b) || '0'));

// 予約グループごとにまとめ、上限を超えないところまで（1組が上限より大きいときは、その組だけ）
const groups = new Map();
for (const r of targets) {
  const g = s(r, F.group) || r.id;
  groups.set(g, [...(groups.get(g) ?? []), r]);
}
const picked = [];
let rest = 0;
for (const rows of groups.values()) {
  if (picked.length && picked.length + rows.length > LIMIT) { rest += rows.length; continue; }
  picked.push(...rows);
}

const lines = picked.map((r) => `${dateOf(r) || '日付なし'}　${s(r, F.name)}（${s(r, F.status)}）`);
console.log(`対象 ${targets.length}行のうち ${picked.length}行${DRY_RUN ? 'を変える予定です（試し運転なので、まだ変えていません）' : `を「${TO}」にします`}。`);
console.log(lines.join('\n'));
if (!DRY_RUN) {
  for (let i = 0; i < picked.length; i += 50) {
    await reserve.updateRecordsAsync(picked.slice(i, i + 50).map((r) => ({ id: r.id, fields: { [F.status]: { name: TO } } })));
  }
}
const summary = !targets.length
  ? `「${TO}」にする行はありませんでした（「確認・登録の状態」が「${DONE}」で、予約ステータスが「${FROM.join('」か「')}」、御祈祷日が今日までの行が対象です）。`
  : `${DRY_RUN ? '【試し運転】' : ''}${picked.length}行を「${TO}」に${DRY_RUN ? 'する予定です' : 'しました'}。`
    + (rest ? `残り ${rest}行は、もう一度押すと続きを${DRY_RUN ? '出します' : '変えます'}。` : '');
console.log(summary);
output.set('result', summary);
