#!/usr/bin/env node
/**
 * bookmark-parser — Netscape Bookmark HTML → JSON + 分析
 *
 * Usage:
 *   npx tsx src/index.ts [bookmarks.html] [output_dir]
 *   bun run src/index.ts [bookmarks.html] [output_dir]
 *   node dist/index.js [bookmarks.html] [output_dir]
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";

// ── Types ────────────────────────────────────────────────────
interface Bookmark {
  url: string;
  title: string;
  folder?: string;
}

interface ParseResult {
  bookmarks: Bookmark[];
  folders: string[];
  domains: [string, number][];
  keywords: [string, number][];
  summary: {
    totalBookmarks: number;
    totalFolders: number;
    totalDomains: number;
    uniqueKeywords: number;
  };
}

// ── Stopwords ────────────────────────────────────────────────
const STOPWORDS = new Set([
  "the","and","for","that","this","with","you","are","was","have","has","can",
  "will","from","your","more","also","how","what","when","make","like","just",
  "over","such","take","than","them","some","very","been","did","get","may",
  "new","now","old","see","way","who","its","let","say","she","too","use",
  "but","not","all","any","our","out","day","had","her","one","own","said",
  "each","which","their","time","about","many","then","these","other","into",
  "year","come","could","after","back","only","made","find","here","thing",
  "well","being","there","still","should","because","through","before","those",
  "first","going","where","think","every","under","between","while","might",
  "since","keep","does","used","read","best","part","look","help","show",
  "try","need","work","life","live","play","move","want","give","tell",
]);

// ── Parse HTML ───────────────────────────────────────────────
function parseBookmarks(html: string): { bookmarks: Bookmark[]; folders: string[] } {
  const bookmarks: Bookmark[] = [];
  const folders: string[] = [];
  let currentFolder = "";

  // Netscape形式は入れ子DLだが、簡易パースで十分
  const lines = html.split(/\n/);
  const folderStack: string[] = [];

  for (const line of lines) {
    // フォルダ開始
    const fm = /<DT><H3[^>]*>([^<]+)<\/H3>/.exec(line);
    if (fm) {
      const name = decodeHtml(fm[1]);
      folderStack.push(name);
      currentFolder = folderStack.join("/");
      folders.push(currentFolder);
    }
    // フォルダ終了</DL>
    if (line.includes("</DL>")) {
      folderStack.pop();
      currentFolder = folderStack.join("/");
    }
    // リンク
    const lm = /<DT><A\s+HREF="([^"]*)"[^>]*>([^<]+)<\/A>/.exec(line);
    if (lm) {
      bookmarks.push({
        url: decodeHtml(lm[1]),
        title: decodeHtml(lm[2]),
        folder: currentFolder || undefined,
      });
    }
  }

  // フォルダなしでもリンクを拾う（単純パースfallback）
  if (bookmarks.length === 0) {
    let m: RegExpExecArray | null;
    const re = /<DT><A\s+HREF="([^"]*)"[^>]*>([^<]+)<\/A>/g;
    while ((m = re.exec(html)) !== null) {
      bookmarks.push({ url: decodeHtml(m[1]), title: decodeHtml(m[2]) });
    }
  }

  return { bookmarks, folders: [...new Set(folders)] };
}

function decodeHtml(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)));
}

// ── Analyze ──────────────────────────────────────────────────
function analyze(bookmarks: Bookmark[]): Omit<ParseResult, "bookmarks" | "folders"> {
  // ドメイン集計
  const domainMap = new Map<string, number>();
  for (const b of bookmarks) {
    try {
      const host = new URL(b.url).hostname || "(local)";
      domainMap.set(host, (domainMap.get(host) ?? 0) + 1);
    } catch {
      domainMap.set("(invalid)", (domainMap.get("(invalid)") ?? 0) + 1);
    }
  }
  const domains: [string, number][] = [...domainMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 50);

  // キーワード抽出
  const wordMap = new Map<string, number>();
  for (const b of bookmarks) {
    const words = b.title.toLowerCase().match(/[a-z]{3,}/g) ?? [];
    for (const w of words) {
      if (!STOPWORDS.has(w)) {
        wordMap.set(w, (wordMap.get(w) ?? 0) + 1);
      }
    }
  }
  const keywords: [string, number][] = [...wordMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 50);

  return {
    domains,
    keywords,
    summary: {
      totalBookmarks: bookmarks.length,
      totalFolders: 0,
      totalDomains: domainMap.size,
      uniqueKeywords: wordMap.size,
    },
  };
}

// ── JSON pretty write ────────────────────────────────────────
function writeJson(path: string, data: unknown) {
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", "utf-8");
}

// ── Main ─────────────────────────────────────────────────────
function main() {
  const args = process.argv.slice(2);
  const home = process.env.HOME ?? process.env.USERPROFILE ?? ".";
  const defaultInput = join(home, "wiki", "bookmarks", "edge-bookmarks.html");
  const inputFile = args[0] || defaultInput;
  const outputDir = args[1] || join(home, "wiki", "bookmarks");

  if (!existsSync(inputFile)) {
    console.error(`Error: ${inputFile} not found`);
    console.error("Export bookmarks first:");
    console.error("  powershell -ExecutionPolicy Bypass -File \\\\wsl.localhost\\Ubuntu\\home\\bons\\bin\\fav.ps1");
    process.exit(1);
  }

  const html = readFileSync(inputFile, "utf-8");
  const { bookmarks, folders } = parseBookmarks(html);
  const analysis = analyze(bookmarks);

  mkdirSync(outputDir, { recursive: true });

  writeJson(join(outputDir, "bookmarks.json"), bookmarks);
  writeJson(join(outputDir, "domains.json"), analysis.domains);
  writeJson(join(outputDir, "keywords.json"), analysis.keywords);
  writeJson(join(outputDir, "folders.json"), folders);
  writeJson(join(outputDir, "summary.json"), { ...analysis.summary, totalFolders: folders.length });

  console.log(`Parsed ${bookmarks.length} bookmarks from ${folders.length} folders`);
  console.log(`\nOutput: ${outputDir}/`);
  console.log(`  bookmarks.json  — ${bookmarks.length} links`);
  console.log(`  domains.json    — ${analysis.domains.length} unique domains`);
  console.log(`  keywords.json   — ${analysis.keywords.length} top keywords`);
  console.log(`  folders.json    — ${folders.length} folder names`);
  console.log(`  summary.json    — summary stats`);

  console.log("\nTop 20 domains:");
  for (const [domain, count] of analysis.domains.slice(0, 20)) {
    console.log(`  ${String(count).padStart(3)}  ${domain}`);
  }

  console.log("\nTop 30 keywords:");
  for (const [word, count] of analysis.keywords.slice(0, 30)) {
    console.log(`  ${String(count).padStart(3)}  ${word}`);
  }
}

main();
