#!/usr/bin/env node
/**
 * discovery — タグオントロジー + エンベディングで関心空間を構築し
 *             はてブ / Reddit から関連記事を発見する
 *
 * Usage:
 *   npx tsx src/discovery.ts                        # フルパイプライン
 *   npx tsx src/discovery.ts --build                # オントロジー再構築
 *   npx tsx src/discovery.ts --query "AI agent"     # 特定テーマ
 *   npx tsx src/discovery.ts --hatena-only          # はてブのみ
 *   npx tsx src/discovery.ts --reddit-only          # Redditのみ
 *   npx tsx src/discovery.ts --no-embed             # エンベディングスキップ（高速）
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { TagOntology, ONTOLOGY } from "./ontology.js";
import { health } from "./lmstudio.js";
import * as hatena from "./hatena.js";
import * as reddit from "./reddit.js";

const home = process.env.HOME ?? process.env.USERPROFILE ?? ".";
const BOOKMARKS_DIR = join(home, "wiki", "bookmarks");
const ONTOLOGY_DIR = join(home, "wiki", "bookmarks", "ontology");

// ── Parse args ───────────────────────────────────────────────
const args = process.argv.slice(2);
let buildOnly = false;
let query = "";
let hatenaOnly = false;
let redditOnly = false;
let noEmbed = false;
let dir = BOOKMARKS_DIR;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--build") buildOnly = true;
  if (args[i] === "--query" && args[i + 1]) query = args[++i];
  if (args[i] === "--hatena-only") hatenaOnly = true;
  if (args[i] === "--reddit-only") redditOnly = true;
  if (args[i] === "--no-embed") noEmbed = true;
  if (args[i] === "--dir" && args[i + 1]) dir = args[++i];
}

// ── Types ────────────────────────────────────────────────────
interface Bookmark {
  url: string;
  title: string;
  folder?: string;
}

interface DiscoveryResult {
  tag: string;
  tagJa: string;
  score: number;
  hatena: { title: string; url: string; count: number }[];
  reddit: { title: string; permalink: string; score: number; subreddit: string; comments: number }[];
}

// ── Main ─────────────────────────────────────────────────────
async function main() {
  // 1. LM Studio health check
  const lmstudio = await health();
  console.log(`LM Studio: ${lmstudio.ok ? "connected" : "NOT reachable"}`);
  if (lmstudio.ok) console.log(`  Models: ${lmstudio.models.join(", ")}`);
  console.log("");

  // 2. Ontology build or load
  const ont = new TagOntology(ONTOLOGY_DIR);

  if (buildOnly || !existsSync(join(ONTOLOGY_DIR, "tag-ontology.json"))) {
    if (!lmstudio.ok) {
      console.error("LM Studio required for --build (embedding). Start LM Studio first.");
      process.exit(1);
    }
    await ont.build();
    if (buildOnly) return;
  } else {
    ont.load();
  }

  // 3. Load bookmarks
  const bmPath = join(dir, "bookmarks.json");
  if (!existsSync(bmPath)) {
    console.error(`Error: ${bmPath} not found. Run parser first.`);
    process.exit(1);
  }
  const bookmarks: Bookmark[] = JSON.parse(readFileSync(bmPath, "utf-8"));
  console.log(`Loaded ${bookmarks.length} bookmarks\n`);

  // 4. Cluster bookmarks by embedding
  let clusters: Map<string, Bookmark[]>;

  if (!noEmbed && lmstudio.ok) {
    console.log("Clustering bookmarks by embedding...");
    clusters = await ont.clusterBookmarks(bookmarks);
    console.log(`Found ${clusters.size} clusters\n`);
  } else {
    // Fallback: keyword-based clustering
    console.log("Clustering bookmarks by keywords (no-embed mode)...");
    clusters = new Map();
    for (const n of ONTOLOGY) clusters.set(n.id, []);
    for (const b of bookmarks) {
      const text = `${b.title} ${b.folder ?? ""}`.toLowerCase();
      let assigned = false;
      for (const n of ONTOLOGY) {
        if (n.keywords.some((k) => text.includes(k))) {
          clusters.get(n.id)!.push(b);
          assigned = true;
          break;
        }
      }
      if (!assigned) clusters.get("tools")!.push(b);
    }
    // 空削除
    for (const [k, v] of clusters) if (v.length === 0) clusters.delete(k);
    console.log(`Found ${clusters.size} clusters\n`);
  }

  // 5. Search Hatena + Reddit for each cluster
  const results: DiscoveryResult[] = [];
  const targetTags = query
    ? [...clusters.keys()].filter((id) => {
        const node = ont.getNode(id);
        return node?.label.toLowerCase().includes(query.toLowerCase()) ||
               node?.labelJa.includes(query) ||
               node?.searchTerms.some((s) => s.toLowerCase().includes(query.toLowerCase()));
      })
    : [...clusters.keys()];

  const searchTags = targetTags.length > 0 ? targetTags : [...clusters.keys()].slice(0, 8);

  for (const tagId of searchTags) {
    const node = ont.getNode(tagId);
    if (!node) continue;
    const count = clusters.get(tagId)?.length ?? 0;
    console.log(`[${node.label}] (${count} bookmarks) searching...`);

    const result: DiscoveryResult = {
      tag: node.label,
      tagJa: node.labelJa,
      score: count,
      hatena: [],
      reddit: [],
    };

    // Hatena search
    if (!redditOnly) {
      for (const term of node.searchTerms.slice(0, 2)) {
        try {
          const entries = await hatena.searchByTag(term, 5);
          result.hatena.push(...entries);
          console.log(`  Hatena "${term}": ${entries.length} entries`);
        } catch (e: any) {
          console.error(`  Hatena error: ${e.message}`);
        }
        await sleep(300);
      }
      // 重複除去
      result.hatena = dedupeByUrl(result.hatena);
    }

    // Reddit search
    if (!hatenaOnly) {
      try {
        const posts = await reddit.searchPosts(node.searchTerms[0], { limit: 5, time: "month" });
        result.reddit = posts.map((p) => ({
          title: p.title,
          permalink: p.permalink,
          score: p.score,
          subreddit: p.subreddit,
          comments: p.num_comments,
        }));
        console.log(`  Reddit: ${posts.length} posts`);
      } catch (e: any) {
        console.error(`  Reddit error: ${e.message}`);
      }
    }

    results.push(result);
    await sleep(500);
  }

  // 6. Generate HTML report
  const html = generateHtml(results, bookmarks.length);

  // 7. Save
  mkdirSync(dir, { recursive: true });
  const outPath = join(dir, "discovery.html");
  writeFileSync(outPath, html, "utf-8");

  const jsonPath = join(dir, "discovery.json");
  writeFileSync(jsonPath, JSON.stringify(results, null, 2), "utf-8");

  console.log(`\nSaved: ${outPath}`);
  console.log(`Saved: ${jsonPath}`);
}

// ── HTML Report generator ─────────────────────────────────────
function generateHtml(results: DiscoveryResult[], totalBookmarks: number): string {
  const now = new Date().toISOString().slice(0, 16).replace("T", " ");

  const themeCards = results
    .filter((r) => r.hatena.length + r.reddit.length > 0)
    .map((r) => {
      const hatenaItems = r.hatena
        .slice(0, 5)
        .map(
          (h) => `
        <li class="entry">
          <a href="${esc(h.url)}" target="_blank">${esc(h.title)}</a>
          <span class="count">${h.count} Bk</span>
        </li>`
        )
        .join("");

      const redditItems = r.reddit
        .slice(0, 5)
        .map(
          (p) => `
        <li class="entry">
          <a href="${esc(p.permalink)}" target="_blank">${esc(p.title)}</a>
          <span class="meta">↑${p.score} 💬${p.comments} ${esc(p.subreddit)}</span>
        </li>`
        )
        .join("");

      return `
      <section class="theme-card">
        <div class="theme-header">
          <h2>${esc(r.tagJa)} <small>${esc(r.tag)}</small></h2>
          <div class="badges">
            <span class="badge bm">${r.score} bookmarks</span>
            <span class="badge hatena">${r.hatena.length} entries</span>
            <span class="badge reddit">${r.reddit.length} posts</span>
          </div>
        </div>
        ${
          hatenaItems
            ? `<div class="source">
            <h3>Hatena Bookmark</h3>
            <ul>${hatenaItems}</ul>
          </div>`
            : ""
        }
        ${
          redditItems
            ? `<div class="source">
            <h3>Reddit</h3>
            <ul>${redditItems}</ul>
          </div>`
            : ""
        }
      </section>`;
    })
    .join("\n");

  const summaryRows = results
    .map(
      (r) => `
      <tr>
        <td>${esc(r.tagJa)}</td>
        <td>${r.score}</td>
        <td>${r.hatena.length}</td>
        <td>${r.reddit.length}</td>
      </tr>`
    )
    .join("\n");

  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>関心空間ディスカバリー</title>
<style>
  :root {
    --bg: #0f1117;
    --card: #1a1d27;
    --border: #2a2d3a;
    --text: #e0e0e6;
    --dim: #8888a0;
    --accent: #6c8cff;
    --hatena: #00a4de;
    --reddit: #ff4500;
    --bm: #7c5cff;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: "Inter", -apple-system, BlinkMacSystemFont, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.6;
    padding: 2rem;
  }
  .container { max-width: 960px; margin: 0 auto; }
  header { text-align: center; margin-bottom: 3rem; }
  header h1 {
    font-size: 1.8rem;
    font-weight: 700;
    margin-bottom: 0.5rem;
    background: linear-gradient(135deg, var(--accent), var(--hatena));
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  header .meta { color: var(--dim); font-size: 0.85rem; }
  .theme-card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 1.5rem;
    margin-bottom: 1.5rem;
  }
  .theme-header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem; }
  .theme-header h2 { font-size: 1.2rem; font-weight: 600; }
  .theme-header h2 small { color: var(--dim); font-weight: 400; margin-left: 0.4rem; }
  .badges { display: flex; gap: 0.4rem; }
  .badge {
    font-size: 0.7rem;
    padding: 0.2rem 0.5rem;
    border-radius: 9999px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .badge.bm { background: rgba(124,92,255,0.15); color: var(--bm); }
  .badge.hatena { background: rgba(0,164,222,0.15); color: var(--hatena); }
  .badge.reddit { background: rgba(255,69,0,0.15); color: var(--reddit); }
  .source { margin-bottom: 0.8rem; }
  .source h3 { font-size: 0.8rem; color: var(--dim); margin-bottom: 0.4rem; text-transform: uppercase; letter-spacing: 0.05em; }
  .source ul { list-style: none; }
  .entry {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.45rem 0;
    border-bottom: 1px solid var(--border);
    gap: 1rem;
  }
  .entry:last-child { border-bottom: none; }
  .entry a {
    color: var(--text);
    text-decoration: none;
    font-size: 0.9rem;
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .entry a:hover { color: var(--accent); }
  .count, .meta {
    font-size: 0.7rem;
    color: var(--dim);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .summary-table {
    width: 100%;
    border-collapse: collapse;
    background: var(--card);
    border-radius: 12px;
    overflow: hidden;
    border: 1px solid var(--border);
  }
  .summary-table th, .summary-table td {
    padding: 0.6rem 1rem;
    text-align: left;
    font-size: 0.85rem;
  }
  .summary-table th {
    background: rgba(108,140,255,0.08);
    color: var(--dim);
    font-weight: 600;
    text-transform: uppercase;
    font-size: 0.7rem;
    letter-spacing: 0.05em;
  }
  .summary-table tr:not(:last-child) td { border-bottom: 1px solid var(--border); }
</style>
</head>
<body>
<div class="container">
  <header>
    <h1>関心空間ディスカバリー</h1>
    <div class="meta">${esc(now)} &middot; ${totalBookmarks} bookmarks &middot; Hatena Bookmark</div>
  </header>

  ${themeCards}

  <h2 style="font-size:1rem;margin:2rem 0 1rem;color:var(--dim);">サマリー</h2>
  <table class="summary-table">
    <thead>
      <tr><th>テーマ</th><th>ブクマ</th><th>はてブ</th><th>Reddit</th></tr>
    </thead>
    <tbody>
      ${summaryRows}
    </tbody>
  </table>
</div>
</body>
</html>`;
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ── Utilities ────────────────────────────────────────────────
function dedupeByUrl<T extends { url: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    if (seen.has(i.url)) return false;
    seen.add(i.url);
    return true;
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
