/**
 * 広報かみごおり（上郡町の広報誌）を、年賀状の宛名のページ（/admin/nenga/）から読むための中継（神社の方だけ）。
 * ブラウザからは町のサイトを直接読めない（別のサイトなので）ため、ここで取ってきてそのまま返す。
 *
 *   GET /api/admin/kouhou?year=2025      その年（令和7年）の各号の { month, title, pdf } の一覧
 *   GET /api/admin/kouhou?pdf=<PDFのURL>  その号の PDF（町のサイトの /material/files/ の PDF だけ）
 *
 * お悔やみ欄の読み取りは、画面の側（pdf.js）で行う。町のサイトは読むだけ。
 * Cloudflare Access のログインを通ってきたときだけ答える（src/lib/access.ts）。
 */
import { accessUser, type AccessEnv } from '../../../src/lib/access';

type Env = AccessEnv;

const SITE = 'https://www.town.kamigori.hyogo.jp';
const INDEX = `${SITE}/soshiki/kikakuseisakuka/gyomuannai/5/3/index.html`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

const abs = (href: string) => (href.startsWith('//') ? `https:${href}` : href.startsWith('/') ? `${SITE}${href}` : href);
const links = (html: string) =>
  [...html.matchAll(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({ href: abs(m[1]), text: m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, '').trim() }));
const reiwa = (year: number) => (year - 2018 === 1 ? '元' : String(year - 2018));

async function page(url: string) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; shrine-admin)' } });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.text();
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (!(await accessUser(request, env))) return json({ ok: false, error: 'ログインが必要です。ページを再読み込みして、ログインし直してください。' }, 403);
  const url = new URL(request.url);

  // PDF をそのまま返す（町のサイトの PDF だけ）
  const pdf = url.searchParams.get('pdf');
  if (pdf) {
    let target: URL;
    try {
      target = new URL(pdf);
    } catch {
      return json({ ok: false, error: 'PDF の指定が正しくありません。' }, 400);
    }
    if (target.origin !== SITE || !target.pathname.startsWith('/material/files/') || !/\.pdf$/i.test(target.pathname)) {
      return json({ ok: false, error: '上郡町のサイトの広報誌の PDF だけを読めます。' }, 400);
    }
    const res = await fetch(target.toString(), { headers: { 'user-agent': 'Mozilla/5.0 (compatible; shrine-admin)' } });
    if (!res.ok || !res.body) return json({ ok: false, error: `広報誌の PDF を読めませんでした（${res.status}）。` }, 502);
    return new Response(res.body, { headers: { 'content-type': 'application/pdf', 'cache-control': 'private, max-age=3600' } });
  }

  // その年の号の一覧
  const year = Number(url.searchParams.get('year'));
  if (!Number.isInteger(year) || year < 2019 || year > 2100) return json({ ok: false, error: '年の指定が正しくありません。' }, 400);
  const label = `令和${reiwa(year)}年`;
  try {
    const yearLink = links(await page(INDEX)).find((l) => l.text === label);
    if (!yearLink) return json({ ok: false, error: `町のサイトに「広報かみごおり ${label}」の一覧が見つかりません。` }, 404);
    const issues = new Map<number, { month: number; title: string; page: string }>();
    for (const l of links(await page(yearLink.href))) {
      const m = l.text.match(new RegExp(`${label}(\\d{1,2})月号`));
      if (m && !issues.has(Number(m[1]))) issues.set(Number(m[1]), { month: Number(m[1]), title: l.text, page: l.href });
    }
    const list = [...issues.values()].sort((a, b) => a.month - b.month);
    const out = await Promise.all(
      list.map(async (i) => {
        try {
          const pdfLink = links(await page(i.page)).find((l) => /\.pdf$/i.test(l.href) && l.href.startsWith(`${SITE}/material/files/`));
          return { month: i.month, title: i.title, pdf: pdfLink?.href ?? '' };
        } catch {
          return { month: i.month, title: i.title, pdf: '' };
        }
      }),
    );
    return json({ ok: true, label, issues: out });
  } catch (e) {
    console.error('admin/kouhou: 町のサイトを読めない', e);
    return json({ ok: false, error: `上郡町のサイトを読めませんでした（${(e as Error).message}）。しばらくしてから、もう一度お試しください。` }, 502);
  }
};
