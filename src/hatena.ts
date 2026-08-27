/**
 * hatena — Hatena Bookmark API client
 * - jsonlite: 認証不要 /entry/jsonlite
 * - 検索: b.hatena.ne.jp/search/text RSS（認証不要）
 */

export interface HatenaEntry {
  title: string;
  url: string;
  count: number;
  eid: string;
  tags?: string[];
  related?: { title: string; url: string; count: number }[];
}

// ── jsonlite: URLのブックマーク情報取得（認証不要）────────
export async function getEntry(url: string, count = 5): Promise<HatenaEntry | null> {
  const encoded = encodeURIComponent(url);
  const res = await fetch(`https://b.hatena.ne.jp/entry/jsonlite?url=${encoded}&count=${count}`, {
    headers: { "User-Agent": "bookmark-parser/1.0" },
  });
  if (!res.ok) return null;
  const data = await res.json() as any[];
  if (!data.length) return null;
  const e = data[0];
  return {
    title: e.title ?? "",
    url: e.url ?? url,
    count: e.count ?? 0,
    eid: e.eid ?? "",
    tags: e.tags ?? [],
    related: (e.related_entries ?? []).map((r: any) => ({
      title: r.title ?? "",
      url: r.url ?? "",
      count: r.count ?? 0,
    })),
  };
}

// ── テキスト検索（RSS経由、認証不要）───────────────────────
export async function searchByText(query: string, limit = 10): Promise<{ title: string; url: string; count: number }[]> {
  const res = await fetch(
    `https://b.hatena.ne.jp/search/text?q=${encodeURIComponent(query)}&mode=rss`,
    { headers: { "User-Agent": "bookmark-parser/1.0" } }
  );
  if (!res.ok) return [];

  const xml = await res.text();
  const items: { title: string; url: string; count: number }[] = [];

  // RDF形式: <item rdf:about="URL"> ... <title>...</title> ... </item>
  const itemRegex = /<item\s+rdf:about="([^"]*)">([\s\S]*?)<\/item>/g;
  let match;
  while ((match = itemRegex.exec(xml)) && items.length < limit) {
    const url = decodeXml(match[1]);
    const block = match[2];
    const title = extractTag(block, "title");
    // bookmark:countは属性 or タグ
    const countM = block.match(/bookmark:count[^>]*>(\d+)/);
    const count = countM ? parseInt(countM[1], 10) : 0;
    if (title && url) {
      items.push({ title, url, count });
    }
  }
  return items;
}

// ── タグで検索（search/text + タグクエリ）───────────────────
export async function searchByTag(tag: string, limit = 10): Promise<{ title: string; url: string; count: number }[]> {
  return searchByText(tag, limit);
}

// ── キーワード検索 ──────────────────────────────────────────
export async function searchByKeyword(keyword: string, limit = 10): Promise<{ title: string; url: string; count: number }[]> {
  return searchByText(keyword, limit);
}

// ── 複数URLのブックマーク数を一括取得 ──────────────────────
export async function countBookmarks(urls: string[]): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  for (const url of urls.slice(0, 10)) {
    const entry = await getEntry(url, 0);
    result.set(url, entry?.count ?? 0);
    await sleep(200);
  }
  return result;
}

// ── ユーティリティ ─────────────────────────────────────────
function extractTag(xml: string, tag: string): string | null {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
  return m ? decodeXml(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/, "$1").trim()) : null;
}

function decodeXml(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
