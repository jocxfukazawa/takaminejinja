/**
 * ご祈祷予約のルール。予約フォーム（ブラウザ）と送信処理（Pages Functions）の両方で使う。
 *
 * 日付はすべて日本時間で扱い、内部では 'YYYY-MM-DD'、時刻は 'HH:MM' で表す。
 * Airtable には Google フォームのときと同じ書き方（'2026/11/09 (月)'、'09:00'）で保存する。
 */

/** 受付する時刻（30分ごとに1組） */
export const SLOT_TIMES = [
  '09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30',
  '13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30',
];

/** 何日先まで受け付けるか（今日から数えて） */
export const DAYS_AHEAD = 32;

/** 翌日の予約を受け付ける締め切り（前日のこの時刻まで） */
export const NEXT_DAY_CUTOFF_HOUR = 20;

/** 1回の予約で一緒にご祈祷を受けられる人数（代表の方を含む） */
export const MAX_PERSONS = 20;

/** 追加で聞く項目 */
export type Extra = 'haraobi' | 'parents' | 'car';

/** ご祈願内容と、それぞれで追加で聞く項目 */
export const PRAYERS: { name: string; extras: Extra[] }[] = [
  { name: '黒星祓（厄除け）', extras: [] },
  { name: '初宮詣', extras: ['parents'] },
  { name: '交通安全（新車祓）', extras: ['car'] },
  { name: '交通安全（その他）', extras: [] },
  { name: '商売繁盛', extras: [] },
  { name: '家内安全', extras: [] },
  { name: '健康安全', extras: [] },
  { name: '学業成就', extras: [] },
  { name: '合格祈願', extras: [] },
  { name: '安産祈願', extras: ['haraobi'] },
  { name: '病気（怪我）平癒祈願', extras: [] },
  { name: '七五三詣', extras: ['parents'] },
  { name: '事業安全', extras: [] },
];

/**
 * 紙の申込書の入力画面（/admin/paper/）だけで選べるご祈願。Airtable の「御祈祷内容」の選択肢に合わせて、上の PRAYERS のあとに並べる。
 * ホームページの予約フォームには出さない。
 */
export const PAPER_ONLY_PRAYERS: { name: string; extras: Extra[] }[] = [
  '年頭祈願', '焚き上げ祭', '人形供養祭', '旅行安全', '厄事祓', '解除祓', '方位除', 'ぬい特別参拝',
].map((name) => ({ name, extras: [] }));

/** 紙の申込書の入力画面で選べるご祈願（最後に「その他」が付く） */
export const PAPER_PRAYERS = [...PRAYERS, ...PAPER_ONLY_PRAYERS];

/**
 * 法人・団体の予約フォーム（/reservation/corporate/）で選べるご祈願（最後に「その他」が付く）。
 * 交通安全は、個人の予約と同じ「交通安全（新車祓）」「交通安全（その他）」
 */
export const CORPORATE_PRAYERS: { name: string; extras: Extra[] }[] = [
  { name: '事業安全', extras: [] },
  { name: '商売繁盛', extras: [] },
  { name: '交通安全（新車祓）', extras: ['car'] },
  { name: '交通安全（その他）', extras: [] },
  { name: '合格祈願', extras: [] },
  { name: '年頭祈願', extras: [] },
  { name: '焚き上げ祭', extras: [] },
  { name: '人形供養祭', extras: [] },
];

/** 法人・団体の予約で、一緒に参列される方の人数の上限 */
export const MAX_ATTENDEES = 100;

/** 「その他」を選んだときの値 */
export const PRAYER_OTHER = 'その他';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n: number) => String(n).padStart(2, '0');

/** 日本時間の今の日付と時刻 */
function nowInJapan(now: number) {
  const jst = new Date(now + 9 * 60 * 60 * 1000);
  return {
    date: Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate()),
    hour: jst.getUTCHours(),
  };
}

const toKey = (utc: number) => {
  const d = new Date(utc);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

/** 予約できる日（'YYYY-MM-DD'）の一覧。翌日（20時を過ぎたら翌々日）から DAYS_AHEAD 日後まで */
export function bookableDates(now = Date.now()): string[] {
  const { date, hour } = nowInJapan(now);
  const first = hour < NEXT_DAY_CUTOFF_HOUR ? 1 : 2;
  const dates: string[] = [];
  for (let i = first; i <= DAYS_AHEAD; i++) dates.push(toKey(date + i * DAY_MS));
  return dates;
}

/** 'YYYY-MM-DD' の曜日（0=日〜6=土） */
const weekday = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay();

/** 画面に出す日付（例: 11月9日（月）） */
export function dateLabel(key: string): string {
  const [, m, d] = key.split('-').map(Number);
  return `${m}月${d}日（${WEEKDAYS[weekday(key)]}）`;
}

/** Airtable に保存する日付（Google フォームと同じ書き方。例: 2026/11/09 (月)） */
export function storedDate(key: string): string {
  return `${key.replace(/-/g, '/')} (${WEEKDAYS[weekday(key)]})`;
}

/**
 * Airtable の「御祈祷日」の文字を 'YYYY-MM-DD' にそろえる。
 * '2026/11/09 (月)'、'2025/11/25'、'2025/1/5' などを受け付ける。読めなければ null
 */
export function normalizeDate(text: unknown): string | null {
  const m = String(text ?? '').match(/(\d{4})\s*[\/\-.年]\s*(\d{1,2})\s*[\/\-.月]\s*(\d{1,2})/);
  return m ? `${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))}` : null;
}

/** 「御祈祷時刻」の文字を 'HH:MM' にそろえる。'9:00'、'09:00'、'10:00:00' などを受け付ける */
export function normalizeTime(text: unknown): string | null {
  const m = String(text ?? '').match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
  return m ? `${pad(Number(m[1]))}:${m[2]}` : null;
}

/** 受付停止の設定（Airtable の「受付停止日」の1行） */
export interface Closure {
  date: string;
  /** 空なら、その日の最初から */
  start: string | null;
  /** 空なら、その日の最後まで（この時刻の回は受け付ける） */
  end: string | null;
}

/** その時刻が受付停止にあたるか */
export function isClosed(date: string, time: string, closures: Closure[]): boolean {
  // 来られた順にご案内する日（事前申し込みの日）は、通常の予約を受け付けない
  if (ADVANCE_DATES.includes(date)) return true;
  return closures.some(
    (c) => c.date === date && (!c.start || time >= c.start) && (!c.end || time < c.end),
  );
}

/** 予約できる日時の一覧。taken は埋まっている 'YYYY-MM-DD HH:MM' */
export function availability(taken: Set<string>, closures: Closure[], now = Date.now()) {
  return bookableDates(now).map((date) => ({
    date,
    label: dateLabel(date),
    slots: SLOT_TIMES.map((time) => ({
      time,
      available: !taken.has(`${date} ${time}`) && !isClosed(date, time, closures),
    })),
  }));
}

/** 生年月日の入力（'YYYY-MM-DD'）が正しい日付か */
export function isValidBirthday(key: string, now = Date.now()): boolean {
  const m = key.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return toKey(t) === key && Number(m[1]) >= 1900 && t <= nowInJapan(now).date;
}

/** 予約がうまくいかないときに案内する電話番号 */
export const PHONE = '0791-52-6464';

/**
 * 初穂料（お支払いの案内で使う目安の金額）。
 * ご祈願1件 5,000円。初宮詣 8,000円。安産祈願は腹帯のお祓いありなら 8,000円。
 * 七五三詣は、同じ予約のごきょうだいの人数で決まる（1人 5,000円、2人 8,000円、3人 10,000円）。
 */
export const FEE_BASE = 5000;
const FEE_BY_PRAYER: Record<string, number> = { 初宮詣: 8000 };
const FEE_HARAOBI = 8000;
const SHICHIGOSAN = '七五三詣';
/** 七五三詣の、ごきょうだいの人数ごとの金額。4人目からは1人 2,000円を足す（仮の決まり） */
const SHICHIGOSAN_FEES = [0, 5000, 8000, 10000];
const SHICHIGOSAN_EXTRA = 2000;

export const shichigosanFee = (n: number) =>
  n < SHICHIGOSAN_FEES.length ? SHICHIGOSAN_FEES[n] : SHICHIGOSAN_FEES.at(-1)! + (n - SHICHIGOSAN_FEES.length + 1) * SHICHIGOSAN_EXTRA;

const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

/** 予約全体の初穂料の合計と内訳（例: 「七五三詣（2名）　8,000円」） */
export function feeSummary(people: { prayerNames: string[]; haraobi?: string }[]) {
  const lines = new Map<string, { count: number; fee: number }>();
  const addLine = (label: string, fee: number) => {
    const line = lines.get(label) ?? { count: 0, fee: 0 };
    lines.set(label, { count: line.count + 1, fee: line.fee + fee });
  };
  let children = 0;
  for (const p of people) {
    for (const name of p.prayerNames) {
      if (name === SHICHIGOSAN) children++;
      else if (name === '安産祈願' && p.haraobi === 'あり') addLine('安産祈願（腹帯のお祓いあり）', FEE_HARAOBI);
      else addLine(name, FEE_BY_PRAYER[name] ?? FEE_BASE);
    }
  }
  const items = [...lines].map(([label, l]) => ({ label: l.count > 1 ? `${label}（${l.count}件）` : label, fee: l.fee }));
  if (children) items.unshift({ label: children > 1 ? `${SHICHIGOSAN}（ごきょうだい${children}名）` : SHICHIGOSAN, fee: shichigosanFee(children) });
  const total = items.reduce((sum, i) => sum + i.fee, 0);
  return { total, text: [...items.map((i) => `${i.label}　${yen(i.fee)}`), `合計　${yen(total)}以上お志`].join('\n') };
}

/**
 * 予約を受けずに、来られた順にご案内する日（年始と黒星祈願祭）。
 * この日は通常の予約（30分ごとの枠）を受け付けず、代わりに「事前申し込み」を受け付ける。
 * 毎年、日付を書き換える。
 */
export const ADVANCE_DATES = [
  '2027-01-01', '2027-01-02', '2027-01-03',
  '2027-01-09', '2027-01-10', '2027-01-11', '2027-01-15',
];

/** 事前申し込みの締め切り（ご来社予定日の前日のこの時刻まで） */
export const ADVANCE_CUTOFF_HOUR = 17;

/** 今、事前申し込みを受け付けている日（締め切り前の日） */
export function advanceDates(now = Date.now()): string[] {
  return ADVANCE_DATES.filter((key) => {
    const [y, m, d] = key.split('-').map(Number);
    // 前日の締め切り時刻（日本時間）を、UTC のミリ秒にする
    const cutoff = Date.UTC(y, m - 1, d - 1, ADVANCE_CUTOFF_HOUR - 9);
    return now < cutoff;
  });
}

/**
 * 黒星・八方ふさがり・厄年の目安（事前申し込みのページで、生年月日の下に表示する）。
 * 高嶺神社では生まれ年（1月1日区切り）で見る。年齢は数え年。
 * 正確には黒星祈願祭のページの表で確かめてもらう（画面にもそう書く）。
 */

/** 黒星を見る年（事前申し込みの対象日の年） */
/**
 * 当日受付の日（参拝の方がご自分のスマホや神社のタブレットで入力し、その場で受付が確定する日）。
 * Airtable の「当日受付の日」の表に、神社が1日1行で入れる（src/lib/airtable.ts の receptionDays）。
 * event（行事の名前）を入れた日は、申し込みのページとポスターにその名前を出す。空なら出さない
 */
export interface ReceptionDay {
  date: string;
  from: string;
  to: string;
  event: string;
}

/** 日本時間の今日の日付（2027-01-09）と時刻（09:30） */
export function jstNow(now = Date.now()) {
  const iso = new Date(now + 9 * 3600_000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

/** 今、当日受付をしている日（受付時間の中でなければ null） */
export function receptionWindow(days: ReceptionDay[], now = Date.now()) {
  const { date, time } = jstNow(now);
  return days.find((w) => w.date === date && time >= w.from && time < w.to) ?? null;
}

export const KUROBOSHI_YEAR = Number(ADVANCE_DATES[ADVANCE_DATES.length - 1].slice(0, 4));

const STARS = ['一白水星', '二黒土星', '三碧木星', '四緑木星', '五黄土星', '六白金星', '七赤金星', '八白土星', '九紫火星'];

/** その年の生まれ星（1〜9。例: 1983年 → 8 八白土星、2027年 → 9 九紫火星） */
export const birthStar = (year: number) => (((11 - (year % 9)) % 9) + 8) % 9 + 1;

/** 本厄の数え年（前厄はその前の年、後厄はその次の年） */
const YAKU: Record<'男' | '女', number[]> = { 男: [25, 42, 61], 女: [19, 33, 37, 61] };

export function yearFortune(birthYear: number, gender: string, year = KUROBOSHI_YEAR) {
  const kazoe = year - birthYear + 1;
  const center = birthStar(year);
  const star = birthStar(birthYear);
  // 年盤の中央・北・艮・坤にある星が黒星。中央（その年の星）は八方ふさがり
  const kuroboshi = [0, 5, 3, 6].map((d) => ((center - 1 + d) % 9) + 1);
  const ages = gender === '男' || gender === '女' ? YAKU[gender] : [];
  const yaku = ages.includes(kazoe) ? '本厄' : ages.includes(kazoe - 1) ? '後厄' : ages.includes(kazoe + 1) ? '前厄' : null;
  return {
    kazoe,
    starName: STARS[star - 1],
    happou: star === center,
    kuroboshi: kuroboshi.includes(star),
    yaku: yaku as '前厄' | '本厄' | '後厄' | null,
  };
}

/** 生年月日（'YYYY-MM-DD'）を和暦で（例: 昭和58年10月12日）。元年は「元年」と書く */
export function wareki(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  const eras: [string, number, number, number][] = [
    ['令和', 2019, 5, 1], ['平成', 1989, 1, 8], ['昭和', 1926, 12, 25], ['大正', 1912, 7, 30], ['明治', 1868, 1, 25],
  ];
  const n = y * 10000 + m * 100 + d;
  const era = eras.find(([, ey, em, ed]) => n >= ey * 10000 + em * 100 + ed);
  if (!era) return '';
  const year = y - era[1] + 1;
  return `${era[0]}${year === 1 ? '元' : year}年${m}月${d}日`;
}

/** 生年月日（'YYYY-MM-DD'）の元号と年（例: { era: '昭和', year: 58 }） */
export function eraOf(key: string): { era: string; year: number } | null {
  const m = wareki(key).match(/^(\D+?)(元|\d+)年/);
  return m ? { era: m[1], year: m[2] === '元' ? 1 : Number(m[2]) } : null;
}

/** 事前申し込みの日の書き方（例: 1月1日〜3日・9日〜11日・15日）。続いた日は「〜」でまとめる */
export function advanceDatesLabel(dates = ADVANCE_DATES): string {
  const byMonth = new Map<number, number[]>();
  for (const key of dates) {
    const [, m, d] = key.split('-').map(Number);
    byMonth.set(m, [...(byMonth.get(m) ?? []), d]);
  }
  return [...byMonth].map(([m, days]) => {
    const runs: [number, number][] = [];
    for (const d of days.sort((a, b) => a - b)) {
      const last = runs[runs.length - 1];
      if (last && d === last[1] + 1) last[1] = d;
      else runs.push([d, d]);
    }
    return `${m}月` + runs.map(([a, b]) => (a === b ? `${a}日` : `${a}日〜${b}日`)).join('・');
  }).join('、');
}
