/**
 * 当日受付の URL に入れる「その日だけの記号」（例: /reception/?k=7F3K2Q9A）。
 *
 * 神社だけが知っている元の値（環境変数 RECEPTION_SECRET）と日付から計算する。
 * 日付が違えば記号も変わるので、9日の QR コードは9日にしか使えない（写真に撮られても翌日には使えない）。
 * 外からは元の値が分からないので、ほかの日の記号を推測できない。
 */

/** 読み間違えにくい文字だけを使う（0/O、1/I/L などを除く） */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

async function sign(secret: string, text: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
  return [...sig.slice(0, 8)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** その日（2027-01-09）の記号（8文字） */
export const receptionKey = (secret: string, date: string) => sign(secret, `reception:${date}`);

/**
 * 試し用の記号（その日だけ。8文字）。神社の方が動きを確かめるためのもの。
 * 受付の日・時間でなくても受け付け、本番の表に「試し」と書いて入れる（自動印刷もされる）。
 */
export const receptionTestKey = (secret: string, date: string) => sign(secret, `reception-test:${date}`);

/** 送られてきた記号が、その日の本番用（day）か試し用（test）か。どちらでもなければ null */
export async function receptionKeyKind(secret: string | undefined, date: string, k: string): Promise<'day' | 'test' | null> {
  if (!secret || !/^[A-Z0-9]{8}$/i.test(k)) return null;
  const upper = k.toUpperCase();
  if ((await receptionKey(secret, date)) === upper) return 'day';
  if ((await receptionTestKey(secret, date)) === upper) return 'test';
  return null;
}

/** 送られてきた記号が、その日のものか */
export async function isReceptionKey(secret: string | undefined, date: string, k: string): Promise<boolean> {
  if (!secret || !/^[A-Z0-9]{8}$/i.test(k)) return false;
  return (await receptionKey(secret, date)) === k.toUpperCase();
}
