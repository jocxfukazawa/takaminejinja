// @ts-nocheck
/**
 * 祈祷申込書（B6）の見た目を HTML で作る。
 * 印刷ページ（/admin/print/）と、当日受付の自動印刷のページ（/admin/reception/）で共通。
 * 渡すデータは src/lib/sheet.ts の Sheet / ChildSheet。
 */

/** 申込書の見た目（B6 縦 128 × 182 mm） */
export const SHEET_CSS = `
@page { size: 128mm 182mm; margin: 0; }
/* ── 申込書（B6 縦 128 × 182 mm） ── */
.sheet {
  position: relative; width: 128mm; height: 182mm; overflow: hidden; background: #fff;
  font-family: "Noto Serif JP", "Hiragino Mincho ProN", "Yu Mincho", serif;
  box-shadow: 0 1px 4px rgba(0,0,0,.2);
}
.sheet__title { position: absolute; left: 0; right: 0; top: 7mm; text-align: center; font-size: 7mm; font-weight: 700; letter-spacing: 3mm; }
.sheet__title span { border-bottom: .4mm solid #111; padding: 0 1mm .5mm 4mm; }
.sheet__title--child { letter-spacing: .8mm; font-size: 5.8mm; right: 14mm; }
/* 受付番号は、上のパンチ穴（2穴）と重ならないよう、表の枠のすぐ上に書く */
.sheet__no { position: absolute; right: 6mm; top: 15.4mm; font-size: 4.2mm; line-height: 1; letter-spacing: .3mm; }
.sheet__copy { position: absolute; left: 6mm; top: 6mm; width: 11mm; height: 11mm; border: .3mm solid #111; border-radius: 50%; text-align: center; font-size: 6mm; line-height: 10mm; }
.sheet__shrine { position: absolute; left: 3.5mm; bottom: 12mm; writing-mode: vertical-rl; font-size: 5mm; font-weight: 700; letter-spacing: 4mm; }
.sheet__table { position: absolute; left: 12mm; top: 20mm; width: 110mm; height: 156mm; border: .35mm solid #111; }
/* 隣り合う枠の線が重なって太くならないよう、各枠は右と下の線だけを引く（上と左は隣の枠か表の外枠が引く） */
.c { position: absolute; border-right: .15mm solid #111; border-bottom: .15mm solid #111; overflow: hidden; }
.v { writing-mode: vertical-rl; text-orientation: mixed; }
.num { text-combine-upright: all; }
.label { font-size: 2.6mm; font-weight: 700; display: flex; align-items: center; justify-content: center; letter-spacing: .6mm; }
/* 書き入れる文字も、申込書の文字と同じ明朝体にする（太くすると画数の多い字が潰れるので標準の太さ） */
.val { font-weight: 500; }
@media print {
  .sheet { box-shadow: none; page-break-after: always; break-after: page; }
}
`;

/** 日本語のフォント（どのパソコンでも同じ字形・字幅で印刷されるように） */
export const SHEET_FONT_URL = 'https://fonts.googleapis.com/css2?family=Noto+Serif+JP:wght@500;700&display=block';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** 縦書きの中の数字は横向きのまま1文字ぶんに収める */
const n = (v) => `<span class="num">${esc(v)}</span>`;
/** 和暦の年（1年は「元」年） */
const eraYear = (y) => (Number(y) === 1 ? '元' : n(y));
/** 申込書の枠（表の左上からの mm） */
const cell = (x, y, w, h, html = '', cls = '', style = '') =>
  `<div class="c ${cls}" style="left:${x}mm;top:${y}mm;width:${w}mm;height:${h}mm;${style}">${html}</div>`;
/**
 * 縦書きの欄に収まる字の大きさ（mm）。長い行は折り返して列が増えることも数に入れる。
 * width：欄の幅、height：1列の長さ、max：いちばん大きい字
 */
const fit = (lines, width, height, max, lineHeight, spacing = 0) => {
  for (let size = max; size > 1.8; size -= 0.1) {
    const perColumn = Math.floor(height / (size + spacing));
    const columns = lines.reduce((sum, l) => sum + Math.max(1, Math.ceil([...l].length / perColumn)), 0);
    if (columns * size * lineHeight <= width) return size.toFixed(2);
  }
  return '1.8';
};

/**
 * ご祈願の並べ方。1列に1つずつ書いて 4mm 以上の字で収まればそうする。
 * 多いときは、1列に2つ以上を「　」でつなげて、字を大きいままにする
 */
const prayerColumns = (prayers, width, height, max, lineHeight, spacing) => {
  const one = Number(fit(prayers, width, height, max, lineHeight, spacing));
  if (one >= 4) return { size: one.toFixed(2), columns: prayers };
  for (let size = max; size > 1.8; size -= 0.1) {
    const capacity = Math.floor(height / (size + spacing));
    const columns = [];
    for (const p of prayers) {
      const last = columns[columns.length - 1];
      if (last && [...last].length + 1 + [...p].length <= capacity) columns[columns.length - 1] = `${last}　${p}`;
      else columns.push(p);
    }
    if (columns.length * size * lineHeight <= width) return { size: size.toFixed(2), columns };
  }
  return { size: '1.8', columns: prayers };
};

/** 初穂料の欄の中身：右下にいつも「円」。金額があれば（カード払いの方）その左に書く。カード払いは左上に小さく */
const feeHtml = (fee: number, card: boolean, size: number, yenSize: number, cardSize: number) =>
  `<div class="val" style="position:absolute;right:1.5mm;bottom:1mm;display:flex;align-items:baseline;gap:.6mm;font-size:${size}mm;line-height:1;">`
  + `<span>${fee > 0 ? esc(fee.toLocaleString('ja-JP')) : ''}</span><small style="font-size:${yenSize}mm;">円</small></div>`
  + (card ? `<div class="val" style="position:absolute;left:1.5mm;top:7mm;font-size:${cardSize}mm;line-height:1;">カード払い</div>` : '');

export function sheetHtml(s, copy) {
  const parts = [];
  // ── 左：受付・祈祷日、備考、No.、初穂料、連絡先 ──
  // 初穂料の金額は、カード払いの方だけ書く（予約受付の「初穂料」の額）。ほかは空けて「円」だけ書き、受付で手書きする
  parts.push(cell(0, 0, 9, 26, '受付・祈祷日', 'v label'));
  // 車名・ナンバーがあるときは、受付・祈祷日と備考の下端に、横書きの欄を作る（高さ 22mm）
  const carH = s.car.length ? 22 : 0;
  // 時刻は日付に続けて書く（例: 令和8年11月23日　10時30分）
  parts.push(cell(0, 26, 9, 88 - carH, centered(dateText(s), dateSize(s, 88 - carH - 6), 'letter-spacing:.3mm;')));
  parts.push(cell(9, 0, 27, 12, '備　考', 'label'));
  parts.push(cell(9, 12, 27, 102 - carH,
    `<div style="position:absolute;inset:3mm 2mm 9mm;display:flex;justify-content:center;"><div class="v val" style="font-size:${fit(s.notes, 23, 90 - carH, 3.6, 1.4)}mm;line-height:1.4;">${s.notes.map(esc).join('<br>')}</div></div>
     <div style="position:absolute;left:0;right:0;bottom:2mm;text-align:center;font-size:3mm;font-weight:700;">A・B・C・D</div>`));
  if (carH) {
    parts.push(cell(0, 114 - carH, 36, carH,
      `<div style="font-size:2.4mm;font-weight:700;padding:1mm 1.5mm 0;">車名・ナンバー</div>
       ${s.car.slice(0, -1).map((l) => `<div class="val" data-wrap2 style="padding:.3mm 1.5mm 0;font-size:4mm;line-height:1.25;">${esc(l)}</div>`).join('')}
       <div class="val" data-shrink style="padding:.5mm 1.5mm 0;font-size:5.5mm;line-height:1.3;white-space:nowrap;">${esc(s.car[s.car.length - 1])}</div>`));
  }
  // No. は紙の申込書の番号の欄なので空けておく（予約番号は枠の外の右上に書く）
  parts.push(cell(0, 114, 36, 10, '<span style="font-size:2.6mm;font-weight:700;">No.</span>', '', 'padding:2mm 1.5mm;'));
  parts.push(cell(0, 124, 36, 18,
    `<div class="label" style="height:6mm;border-bottom:.15mm solid #111;">初　穂　料</div>
     ${feeHtml(s.fee, s.card, 5.5, 3.2, 2.6)}`));
  parts.push(cell(0, 142, 36, 14,
    `<div style="font-size:2.6mm;font-weight:700;padding:1mm 1.5mm;line-height:1.3;">連絡先 TEL</div>
     <div class="val" style="font-size:4mm;padding:1mm 1.5mm;line-height:1.3;">${esc(s.tel)}</div>`));

  // ── 中：ご祈願（選ばれたものだけを書く） ──
  parts.push(cell(36, 0, 22, 12, 'ご祈願', 'label'));
  parts.push(cell(36, 12, 22, 144,
    (() => {
      const { size, columns } = prayerColumns(s.prayers, 18, 130, 6, 1.35, 0.6);
      return `<div class="v" style="position:absolute;inset:4mm 2mm;font-size:${size}mm;line-height:1.35;font-weight:700;letter-spacing:.6mm;">${columns.map(esc).join('<br>')}</div>`;
    })()));

  // ── 右：〒、住所、氏名、会社、生年月日、代表者名 ──
  // 住所の欄は、左下の「高嶺神社」を小さくして空いた分だけ広い（14mm）。ほかの欄の幅は紙の申込書のまま
  parts.push(cell(58, 0, 52, 9, `<span style="font-size:3mm;font-weight:700;">〒</span> <span class="val" style="font-size:3.8mm;">${esc(s.zip)}</span>`, '', 'padding:2mm;'));
  parts.push(cell(105, 9, 5, 21, 'ふりがな', 'v label', 'font-size:2.2mm;'));
  parts.push(cell(91, 9, 14, 21, '住　所', 'v label'));
  parts.push(cell(86, 9, 5, 21, 'ふりがな', 'v label', 'font-size:2.2mm;'));
  parts.push(cell(74, 9, 12, 21, '氏　名', 'v label'));
  parts.push(cell(69, 9, 5, 21, 'ふりがな', 'v label', 'font-size:2.2mm;'));
  parts.push(cell(58, 9, 11, 21, '会社・団体<br>事業所名', 'v label', 'font-size:2.3mm;letter-spacing:0;'));
  // 住所のふりがな（下まで。郵便番号から作った読み）
  parts.push(cell(105, 30, 5, 126, kanaHtml(s.addressKana, 4.6, 120)));
  // 住所は祝詞で読み上げるので、欄に収まるかぎり大きく書く（建物名は改行して2列目に）
  parts.push(cell(91, 30, 14, 126,
    (() => {
      // 住所と建物名が1列に収まるならつなげて書く。収まらなければ、建物名の途中で折り返さないよう改行して書く
      const address = s.address.map(addressText);
      const oneLine = [address.join('　')];
      const a = fit(oneLine, 13, 118, 5.2, 1.15);
      const fitsOneColumn = [...oneLine[0]].length <= Math.floor(118 / Number(a));
      const [size, lines] = fitsOneColumn || address.length < 2
        ? [a, oneLine]
        : [fit(address, 13, 118, 5.2, 1.15), address];
      // 縦書きの列は欄の端に寄るので、外側の箱で左右の中央に置く（2行のときは2列のまとまりごと）
      return `<div style="display:flex;justify-content:center;height:100%;padding:3mm .5mm;"><div class="v val" style="font-size:${size}mm;line-height:1.15;">${lines.map(addressHtmlText).join('<br>')}</div></div>`;
    })()));
  // 氏名とふりがな（縦書きの列は欄の右に寄るので、外側の箱で左右の中央に置く）
  parts.push(cell(86, 30, 5, 80, `<div style="display:flex;justify-content:center;height:100%;padding:2mm 0;"><div class="v val" style="font-size:${fit([s.kana], 4.6, 76, 3.8, 1.1)}mm;line-height:1.1;">${esc(s.kana)}</div></div>`));
  parts.push(cell(74, 30, 12, 72, `<div style="display:flex;justify-content:center;height:100%;padding:4mm 0;"><div class="v val" style="font-size:${fit([s.name], 11, 62, 6, 1.1, 1)}mm;letter-spacing:1mm;">${esc(s.name)}</div></div>`));
  parts.push(cell(74, 102, 12, 8, esc(s.gender === '回答しない' ? '' : s.gender), 'val', 'font-size:4mm;text-align:center;padding-top:1mm;'));
  // 会社（今回は空欄）
  parts.push(cell(69, 30, 5, 80));
  parts.push(cell(58, 30, 11, 80));
  // 生年月日・年齢
  const b = s.birth;
  parts.push(cell(74, 110, 17, 10, '<span style="text-align:center;line-height:1.5;">生年月日<br>年齢</span>', 'label', 'font-size:2.4mm;letter-spacing:.3mm;'));
  parts.push(cell(74, 120, 17, 36,
    `<div class="val" style="font-size:3.6mm;text-align:center;padding-top:2mm;">${esc(b?.era ?? '')}</div>
     <div class="val" style="font-size:3.4mm;text-align:center;line-height:1.7;margin-top:1mm;">${b ? `${Number(b.year) === 1 ? '元' : esc(b.year)} 年<br>${esc(b.month)} 月<br>${esc(b.day)} 日` : '年<br>月<br>日'}<br>${s.kazoe != null ? `${esc(s.kazoe)} 才` : '才'}</div>`));
  // 代表者名（会社用。今回は空欄）
  parts.push(cell(69, 110, 5, 14, 'ふりがな', 'v label', 'font-size:2.2mm;'));
  parts.push(cell(58, 110, 11, 14, '代表者名', 'v label', 'font-size:2.4mm;'));
  parts.push(cell(69, 124, 5, 32));
  parts.push(cell(58, 124, 11, 32));

  return `<section class="sheet">
    ${copy ? '<div class="sheet__copy">控</div>' : ''}
    <div class="sheet__no">${esc(s.no)}</div>
    <div class="sheet__title"><span>祈祷申込書</span></div>
    <div class="sheet__shrine">高嶺神社</div>
    <div class="sheet__table">${parts.join('')}</div>
  </section>`;
}

/** 縦書きの欄の中身を、欄の左右の中央に置く */
const centered = (html, size, style = '', pad = '3mm 0') =>
  `<div style="display:flex;justify-content:center;height:100%;padding:${pad};"><div class="v val" style="font-size:${size}mm;${style}">${html}</div></div>`;
/** 受付・祈祷日：令和8年11月23日　10時30分（ちょうどの時刻は「10時」） */
const dateText = (s) => {
  const d = s.date;
  const [hh, mm] = (s.time || '').split(':');
  const time = s.time ? `　${n(hh)}時${mm === '00' ? '' : `${n(mm)}分`}` : '';
  return `令和${d ? n(d.year) : '　'}年${d ? n(d.month) : '　'}月${d ? n(d.day) : '　'}日${time}`;
};
/** 1列に収まる字の大きさ（数字は2桁で1字ぶん） */
const dateSize = (s, height) => Math.min(3.6, height / (14 + (s.time ? 6 : 0)) - 0.3).toFixed(2);
/**
 * 住所の番地の書き方（縦書き）。地名と番地の間は1字空ける。
 *   sideways：数字は横に寝たまま　upright：数字を1字ずつ縦に立てる　kanji：漢数字（一二三―四）
 */
const NUMBER_STYLE = () => 'upright'; // 案2（数字を立てる）に決定
const KANJI_DIGITS = '〇一二三四五六七八九';
const DASH = /[-－ー‐−―]/g;
/** 1〜99 を漢数字に（6 → 六、11 → 十一、20 → 二十） */
const kanjiNumber = (n) => {
  const tens = Math.floor(n / 10), ones = n % 10;
  return (tens ? (tens > 1 ? KANJI_DIGITS[tens] : '') + '十' : '') + (ones ? KANJI_DIGITS[ones] : '');
};
/** 丁目の読み（六丁目 → ろくちょうめ、一丁目 → いっちょうめ、十丁目 → じゅっちょうめ。me が空なら「丁」の読み） */
const chomeKana = (kanji, me = '目') => {
  const READ = { 一: 'いち', 二: 'に', 三: 'さん', 四: 'よん', 五: 'ご', 六: 'ろく', 七: 'なな', 八: 'はち', 九: 'きゅう' };
  const m = kanji.match(/^(?:([二三四五六七八九])?(十))?([一二三四五六七八九])?$/);
  if (!m) return `${kanji}ちょう${me ? 'め' : ''}`;
  const [, tensDigit, ten, ones] = m;
  let r = (tensDigit ? READ[tensDigit] : '') + (ten ? 'じゅう' : '');
  if (ones) r += ones === '一' ? 'いっ' : ones === '八' ? 'はっ' : READ[ones];
  else if (ten) r = r.replace(/じゅう$/, 'じゅっ');
  return `${r}ちょう${me ? 'め' : ''}`;
};
/** 番地の前に1字空け、漢数字にするときは数字を置き換える（字の大きさを決めるのにも使う） */
const addressText = (line) => {
  let t = String(line ?? '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  // 丁目は漢数字にして地名の一部にし（6丁目 → 六丁目）、丁目の後ろ（番地の前）を空ける
  // 「2丁」（目のない書き方）も同じ。ただし「八丁堀」のような地名は、丁のすぐ後が数字・空白・終わりでないので変えない
  t = t.replace(/(\d{1,2})丁(目|(?=[\d\s　]|$))/, (_, d, me) => `${kanjiNumber(Number(d))}丁${me}`);
  const chome = t.match(/^(.*?[一二三四五六七八九十]丁(?:目|(?=[\d\s　]|$)))/);
  if (chome) return t.replace(/^(.*?[一二三四五六七八九十]丁(?:目|(?=[\d\s　]|$)))[\s　]*(?=\S)/, '$1　');
  // 丁目がなければ、最初の数字の前を空ける（すでに空いていれば空けない）
  t = t.replace(/^(\D*[^\s\d　])(\d)/, '$1　$2');
  if (NUMBER_STYLE() === 'kanji') t = t.replace(/(\d)[-－ー‐−―](?=\d)/g, '$1―').replace(/\d/g, (d) => KANJI_DIGITS[d]);
  return t;
};
/** 縦書きの番地の HTML（upright のときは数字を立て、つなぎの線を縦にする） */
const addressHtmlText = (text) => {
  const e = esc(text);
  // 番地（123-4）の途中で折り返さない
  if (NUMBER_STYLE() === 'sideways') return e.replace(/\d+(?:[-－ー‐−―]\d+)*/g, (m) => `<span style="white-space:nowrap;">${m}</span>`);
  if (NUMBER_STYLE() !== 'upright') return e;
  // 数字を1字ずつ立て、つなぎは縦の線（―）にする
  return e.replace(/(\d)[-－ー‐−―](?=\d)/g, '$1―').replace(/\d/g, (d) => `<span style="text-orientation:upright;">${d}</span>`);
};
/** 住所のふりがな（縦書き1列。長いときは小さくする） */
const kanaHtml = (kana, width, height, max = 3.6) => {
  if (!kana) return '';
  // ふりがなの欄は、丁目も読みにする（六丁目 → ろくちょうめ）
  const t = addressText(kana).replace(/([一二三四五六七八九十]+)丁(目|(?=[\d\s　]|$))/, (_, k, me) => chomeKana(k, me));
  return `<div style="display:flex;justify-content:center;height:100%;padding:2mm 0;"><div class="v val" style="font-size:${fit([t], width, height - 4, max, 1.1)}mm;line-height:1.1;">${addressHtmlText(t)}</div></div>`;
};
/** 住所：1列に収まればつなげて、収まらなければ建物名を2列目に */
const addressHtml = (raw, width, height) => {
  const address = raw.map(addressText);
  const oneLine = [address.join('　')];
  const a = fit(oneLine, width, height, 5.2, 1.15);
  const lines = [...oneLine[0]].length <= Math.floor(height / Number(a)) || address.length < 2 ? oneLine : address;
  const size = lines === oneLine ? a : fit(address, width, height, 5.2, 1.15);
  return centered(lines.map(addressHtmlText).join('<br>'), size, 'line-height:1.15;', '3mm .5mm');
};

/**
 * 七五三詣・初宮詣の申込書（紙の申込書と同じ並び）。
 * 左から 受付・祈祷日／備考／生年月日・年齢／氏名／ふりがな／母／ふりがな／父／ふりがな／住所／ふりがな。
 * 左下に No. と初穂料、いちばん下に連絡先 TEL と 〒
 */
export function childSheetHtml(s, copy) {
  const parts = [];
  const H = 31; // 見出しの段の高さ
  // 備考は、1行でも2行以上でも、まとまりごと欄の左右の真ん中に書く（普通の申込書も同じ）
  const BOTTOM = 144; // 連絡先・〒の段の上端
  const cols = [
    ['date', 0, 10, '受付・祈祷日'], ['notes', 10, 13.4, '備　考'], ['birth', 23.4, 12.4, '生年月日・年齢'],
    ['name', 35.8, 11.5, '氏　名'], ['kana', 47.3, 6.2, 'ふりがな'], ['mother', 53.5, 12, '母'], ['motherKana', 65.5, 6.2, 'ふりがな'],
    ['father', 71.7, 12.4, '父'], ['fatherKana', 84.1, 6.2, 'ふりがな'], ['address', 90.3, 12.4, '住　所'], ['addressKana', 102.7, 7.3, 'ふりがな'],
  ];
  const x = Object.fromEntries(cols.map(([k, cx, w]) => [k, { cx, w }]));
  for (const [, cx, w, label] of cols) {
    const small = label === 'ふりがな' || label.length > 4;
    parts.push(cell(cx, 0, w, H, label, 'v label', small ? 'font-size:2.3mm;letter-spacing:.3mm;' : 'font-size:3mm;'));
  }
  const col = (k, html, y = H, bottom = BOTTOM) => parts.push(cell(x[k].cx, y, x[k].w, bottom - y, html));
  const NOTES_BOTTOM = 116; // 受付・祈祷日と備考の下端（その下に No. と初穂料）

  // 時刻は日付に続けて書く（例: 令和8年11月23日 10時30分）
  col('date', centered(dateText(s), dateSize(s, NOTES_BOTTOM - H - 6), 'letter-spacing:.3mm;'), H, NOTES_BOTTOM);
  col('notes',
    `<div style="position:absolute;inset:2.5mm 1.5mm 8mm;display:flex;justify-content:center;"><div class="v val" style="font-size:${fit(s.notes, 10.4, NOTES_BOTTOM - H - 11, 5, 1.3)}mm;line-height:1.3;">${s.notes.map(esc).join('<br>')}</div></div>
     <div style="position:absolute;left:0;right:0;bottom:2mm;text-align:center;font-size:2.6mm;font-weight:700;">A･B･C･D</div>`, H, NOTES_BOTTOM);
  // 生年月日と年齢は1列に、氏名と同じ大きさで書く（収まらないときだけ小さく）
  const b = s.birth;
  const nameSize = fit([s.name], 10.5, 90, 6, 1.1, 1);
  const birthText = `${b?.era ?? ''}${b ? (Number(b.year) === 1 ? '元' : '00') : '　'}年${b ? '00' : '　'}月${b ? '00' : '　'}日生 ${s.kazoe != null ? '00' : '　'}才`;
  const birthSize = Math.min(Number(nameSize), Number(fit([birthText], 11.4, BOTTOM - H - 6, 6, 1.1, 0.3))).toFixed(2);
  col('birth', centered(
    `${esc(b?.era ?? '')}${b ? eraYear(b.year) : '　'}年${b ? n(b.month) : '　'}月${b ? n(b.day) : '　'}日生　${s.kazoe != null ? n(s.kazoe) : '　'}才`,
    birthSize, 'line-height:1.1;letter-spacing:.3mm;', '3mm 0'));
  col('name', centered(esc(s.name), nameSize, 'letter-spacing:1mm;', '4mm 0'), H, 134);
  parts.push(cell(x.name.cx, 134, x.name.w, 10, esc(s.gender === '回答しない' ? '' : s.gender), 'val', 'font-size:3.6mm;text-align:center;padding-top:2mm;'));
  col('kana', centered(esc(s.kana), fit([s.kana], 5, 106, 3.6, 1.1), 'line-height:1.1;', '2mm 0'));
  for (const p of ['mother', 'father']) {
    col(p, centered(esc(s[p].name), fit([s[p].name], x[p].w - 1.5, 100, 5.6, 1.1, 1), 'letter-spacing:1mm;', '4mm 0'));
    col(`${p}Kana`, centered(esc(s[p].kana), fit([s[p].kana], 5, 106, 3.6, 1.1), 'line-height:1.1;', '2mm 0'));
  }
  col('address', addressHtml(s.address, 11.4, BOTTOM - H - 7));
  col('addressKana', kanaHtml(s.addressKana, 6, BOTTOM - H - 4, 4));

  // 左下：No.（紙の申込書の番号の欄なので空けておく）と初穂料（カード払いの方だけ金額。ほかは「円」だけ）
  parts.push(cell(0, NOTES_BOTTOM, 23.4, 10, '<span style="font-size:2.6mm;font-weight:700;">No.</span>', '', 'padding:2mm 1.5mm;'));
  parts.push(cell(0, NOTES_BOTTOM + 10, 23.4, BOTTOM - NOTES_BOTTOM - 10,
    `<div class="label" style="height:6mm;border-bottom:.15mm solid #111;">初穂料</div>
     ${feeHtml(s.fee, s.card, 4.6, 2.8, 2.4)}`));
  // いちばん下：連絡先 TEL と 〒
  parts.push(cell(0, BOTTOM, 66, 156 - BOTTOM,
    `<span style="font-size:2.6mm;font-weight:700;">連絡先 TEL</span>　<span class="val" style="font-size:4mm;">${esc(s.tel)}</span>`, '', 'padding:3mm 2mm;'));
  parts.push(cell(66, BOTTOM, 44, 156 - BOTTOM,
    `<span style="font-size:3mm;font-weight:700;">〒</span> <span class="val" style="font-size:4mm;">${esc(s.zip)}</span>`, '', 'padding:3mm 2mm;'));

  const title = s.kind === 'shichigosan' ? '七五三詣祈祷申込書' : '初宮詣祈祷申込書';
  return `<section class="sheet">
    ${copy ? '<div class="sheet__copy">控</div>' : ''}
    <div class="sheet__no">${esc(s.no)}</div>
    <div class="sheet__title sheet__title--child"><span>${title}</span></div>
    <div class="sheet__shrine">高嶺神社</div>
    <div class="sheet__table">${parts.join('')}</div>
  </section>`;
}

/** 予約番号の順に、普通の申込書と七五三詣・初宮詣の申込書を並べる（1人につき祝詞用と控えの2枚。同じ方は続けて） */
export function sheetsHtml(sheets: any[] = [], children: any[] = []) {
  const all = [
    ...sheets.map((s) => ({ no: s.no, html: sheetHtml(s, false) + sheetHtml(s, true) })),
    ...children.map((s) => ({ no: s.no, html: childSheetHtml(s, false) + childSheetHtml(s, true) })),
  ].sort((a, b) => a.no.localeCompare(b.no));
  return { count: all.length, html: all.map((a) => a.html).join('') };
}

/**
 * 表示したあとに、横書きの欄（車名・ナンバー）の字の大きさを整える（ブラウザの中で動かす）。
 * ナンバーは1行のまま欄の幅に収まるまで小さくし、車名は2行までに収める
 */
export function adjustSheets(root) {
  root.querySelectorAll('[data-wrap2]').forEach((el) => {
    let size = parseFloat(el.style.fontSize);
    const lines = () => el.getBoundingClientRect().height / (parseFloat(getComputedStyle(el).fontSize) * 1.25);
    while (lines() > 2.2 && size > 2.5) {
      size -= 0.1;
      el.style.fontSize = `${size.toFixed(1)}mm`;
    }
  });
  root.querySelectorAll('[data-shrink]').forEach((el) => {
    let size = parseFloat(el.style.fontSize);
    while (el.scrollWidth > el.clientWidth && size > 2.5) {
      size -= 0.1;
      el.style.fontSize = `${size.toFixed(1)}mm`;
    }
  });
}

