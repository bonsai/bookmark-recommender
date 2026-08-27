/**
 * reddit — Reddit search via public JSON (OAuth不要)
 * curl.exe経由でアクセス（WSL2から直接403になるため）
 */

import { execSync } from "node:child_process";

export interface RedditPost {
  title: string;
  url: string;
  permalink: string;
  subreddit: string;
  score: number;
  num_comments: number;
  created_utc: number;
  selftext?: string;
  author: string;
}

function curlGet(url: string): any {
  const cmd = `curl.exe -s -H "User-Agent: bookmark-parser/1.0 (test)" "${url}"`;
  const out = execSync(cmd, { encoding: "utf-8", timeout: 15000 });
  return JSON.parse(out);
}

// ── 検索 ────────────────────────────────────────────────────
export async function searchPosts(
  query: string,
  opts?: { subreddit?: string; sort?: "relevance" | "new" | "top" | "hot"; limit?: number; time?: "day" | "week" | "month" | "year" }
): Promise<RedditPost[]> {
  const params = new URLSearchParams({
    q: query,
    sort: opts?.sort ?? "relevance",
    limit: String(opts?.limit ?? 25),
    t: opts?.time ?? "month",
    restrict_sr: opts?.subreddit ? "1" : "off",
  });
  if (opts?.subreddit) params.set("restrict_sr", "1");

  const base = opts?.subreddit
    ? `https://www.reddit.com/r/${opts.subreddit}/search.json`
    : "https://www.reddit.com/search.json";

  try {
    const data = curlGet(`${base}?${params}`);
    return (data.data?.children ?? []).map((c: any) => ({
      title: c.data.title,
      url: c.data.url_overridden_by_dest ?? c.data.url,
      permalink: `https://reddit.com${c.data.permalink}`,
      subreddit: c.data.subreddit_name_prefixed ?? `r/${c.data.subreddit}`,
      score: c.data.score ?? 0,
      num_comments: c.data.num_comments ?? 0,
      created_utc: c.data.created_utc ?? 0,
      selftext: c.data.selftext?.slice(0, 200),
      author: c.data.author ?? "",
    }));
  } catch {
    return [];
  }
}

// ── ホット投稿取得 ──────────────────────────────────────────
export async function getHot(subreddit: string, limit = 10): Promise<RedditPost[]> {
  try {
    const data = curlGet(`https://www.reddit.com/r/${subreddit}/hot.json?limit=${limit}`);
    return (data.data?.children ?? []).map((c: any) => ({
      title: c.data.title,
      url: c.data.url_overridden_by_dest ?? c.data.url,
      permalink: `https://reddit.com${c.data.permalink}`,
      subreddit: c.data.subreddit_name_prefixed ?? `r/${c.data.subreddit}`,
      score: c.data.score ?? 0,
      num_comments: c.data.num_comments ?? 0,
      created_utc: c.data.created_utc ?? 0,
      selftext: c.data.selftext?.slice(0, 200),
      author: c.data.author ?? "",
    }));
  } catch {
    return [];
  }
}
