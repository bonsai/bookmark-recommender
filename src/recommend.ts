#!/usr/bin/env node
/**
 * recommend — ブックマークから関心空間を構築し、読むべき記事をレコメンド
 *
 * Usage:
 *   npx tsx src/recommend.ts                         # 関心空間マップを生成
 *   npx tsx src/recommend.ts --query "AI"             # 特定テーマに焦点
 *   npx tsx src/recommend.ts --llm                    # LLMで深掘り分析（APIキー必要）
 *   npx tsx src/recommend.ts --dir ~/wiki/bookmarks   # データディレクトリ指定
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const home = process.env.HOME ?? process.env.USERPROFILE ?? ".";

// ── Parse args ───────────────────────────────────────────────
const args = process.argv.slice(2);
let dir = join(home, "wiki", "bookmarks");
let query = "";
let useLlm = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--dir" && args[i + 1]) dir = args[++i];
  if (args[i] === "--query" && args[i + 1]) query = args[++i];
  if (args[i] === "--llm") useLlm = true;
}

// ── Types ────────────────────────────────────────────────────
interface Bookmark {
  url: string;
  title: string;
  folder?: string;
}

interface Cluster {
  theme: string;
  count: number;
  bookmarks: Bookmark[];
  interestLevel: number; // 1-5
  knowledgeGuess: "初級" | "中級" | "上級";
}

// ── Theme definitions ────────────────────────────────────────
const THEMES: Record<string, string[]> = {
  "AI / ML / LLM": [
    "ai", "machine learning", "llm", "gpt", "openai", "anthropic", "claude",
    "gemini", "model", "transformer", "embedding", "rag", "agent", "neural",
    "deep learning", "training", "inference", "fine-tune", "prompt", "token",
  ],
  "Programming Languages": [
    "typescript", "javascript", "python", "rust", "go", "golang", "java",
    "kotlin", "swift", "c++", "ruby", "php", "language", "compiler", "runtime",
    "haskell", "elixir", "zig", "nim",
  ],
  "Web Development": [
    "react", "next", "nextjs", "vue", "svelte", "astro", "css", "tailwind",
    "html", "webpack", "vite", "deno", "bun", "node", "express", "hono",
    "remix", "nuxt", "angular",
  ],
  "Data & Infrastructure": [
    "database", "sql", "postgres", "redis", "docker", "kubernetes", "aws",
    "cloud", "terraform", "ci", "cd", "deploy", "devops", "linux", "nginx",
    "grafana", "prometheus", "kafka",
  ],
  "Game Development": [
    "game", "unity", "unreal", "godot", "pixel", "sprite", "fps", "rpg",
    "gamedev", "indie",
  ],
  "Music & Audio": [
    "music", "audio", "sound", "synth", "rekordbox", "daw", "mp3", "midi",
    "mixer", "dj", "compose",
  ],
  "Design & UX": [
    "design", "figma", "ui", "ux", "prototype", "wireframe", "accessibility",
    "typography", "color", "layout",
  ],
  "Academic & Research": [
    "paper", "arxiv", "research", "study", "university", "journal", "thesis",
    "survey", "benchmark", "experiment",
  ],
  "Developer Tools": [
    "github", "vscode", "editor", "cli", "terminal", "git", "tool",
    "extension", "plugin", "ide", "debug", "lint",
  ],
  "Mobile Development": [
    "android", "ios", "mobile", "flutter", "react-native", "app",
    "swiftui", "jetpack", "compose",
  ],
};

// ── Cluster bookmarks ────────────────────────────────────────
function clusterBookmarks(bookmarks: Bookmark[]): Cluster[] {
  const clusters: Map<string, Bookmark[]> = new Map();
  for (const theme of Object.keys(THEMES)) {
    clusters.set(theme, []);
  }
  clusters.set("Other", []);

  for (const b of bookmarks) {
    const text = `${b.title} ${b.folder ?? ""}`.toLowerCase();
    let assigned = false;

    for (const [theme, keywords] of Object.entries(THEMES)) {
      if (keywords.some((k) => text.includes(k))) {
        clusters.get(theme)!.push(b);
        assigned = true;
        break;
      }
    }
    if (!assigned) {
      clusters.get("Other")!.push(b);
    }
  }

  return [...clusters.entries()]
    .filter(([, bms]) => bms.length > 0)
    .sort((a, b) => b[1].length - a[1].length)
    .map(([theme, bms]) => ({
      theme,
      count: bms.length,
      bookmarks: bms,
      interestLevel: Math.min(5, Math.ceil(bms.length / 2)),
      knowledgeGuess: (bms.length >= 5 ? "上級" : bms.length >= 3 ? "中級" : "初級") as "初級" | "中級" | "上級",
    }));
}

// ── Generate recommendations ─────────────────────────────────
function generateRecommendations(clusters: Cluster[], queryFilter?: string): string {
  const now = new Date().toISOString().slice(0, 16).replace("T", " ");
  const lines: string[] = [
    `# 関心空間マップ`,
    "",
    `> 生成日時: ${now}`,
    `> ブックマーク総数: ${clusters.reduce((s, c) => s + c.count, 0)}件`,
    "",
    "---",
    "",
  ];

  const filtered = queryFilter
    ? clusters.filter((c) => c.theme.toLowerCase().includes(queryFilter.toLowerCase()))
    : clusters;

  for (const c of filtered) {
    const stars = "★".repeat(c.interestLevel) + "☆".repeat(5 - c.interestLevel);
    lines.push(`## ${c.theme} — ${c.count}件のブックマーク`);
    lines.push("");
    lines.push(`**関心度**: ${stars}`);
    lines.push(`**知識推定**: ${c.knowledgeGuess}`);
    lines.push("");

    // Representative bookmarks
    lines.push("### 保存済みブックマーク");
    for (const b of c.bookmarks.slice(0, 8)) {
      lines.push(`- [${b.title}](${b.url})`);
    }
    if (c.bookmarks.length > 8) {
      lines.push(`- ...他${c.bookmarks.length - 8}件`);
    }
    lines.push("");

    // Suggested next reads based on theme
    lines.push("### 次に読むべき記事");
    const suggestions = getThemeSuggestions(c.theme);
    for (const s of suggestions) {
      lines.push(`- **${s.title}** — ${s.url}`);
      lines.push(`  理由: ${s.reason}`);
    }
    lines.push("");

    // Research topics
    lines.push("### 探究すべきトピック");
    const topics = getThemeTopics(c.theme);
    for (const t of topics) {
      lines.push(`- ${t}`);
    }
    lines.push("");
    lines.push("---");
    lines.push("");
  }

  // Summary
  lines.push("## まとめ");
  lines.push("");
  lines.push("| テーマ | 件数 | 関心度 | 知識レベル |");
  lines.push("|--------|------|--------|------------|");
  for (const c of filtered) {
    lines.push(`| ${c.theme} | ${c.count} | ${"★".repeat(c.interestLevel)} | ${c.knowledgeGuess} |`);
  }
  lines.push("");

  return lines.join("\n");
}

// ── Theme-specific suggestions ───────────────────────────────
function getThemeSuggestions(theme: string): { title: string; url: string; reason: string }[] {
  const suggestions: Record<string, { title: string; url: string; reason: string }[]> = {
    "AI / ML / LLM": [
      { title: "Attention Is All You Need (原論文)", url: "https://arxiv.org/abs/1706.03762", reason: "Transformerの基礎。現代AIの起点" },
      { title: "LangChain Documentation", url: "https://docs.langchain.com", reason: "LLMアプリ開発の実践的フレームワーク" },
      { title: "Hugging Face Papers", url: "https://huggingface.co/papers", reason: "最新のML論文を日次でフィード" },
    ],
    "Programming Languages": [
      { title: "TypeScript Handbook", url: "https://www.typescriptlang.org/docs/handbook/", reason: "型システムの深い理解" },
      { title: "Rust Book", url: "https://doc.rust-lang.org/book/", reason: "メモリ安全性とパフォーマンス" },
      { title: "Go by Example", url: "https://gobyexample.com", reason: "実践的なGo学習" },
    ],
    "Web Development": [
      { title: "Next.js Documentation", url: "https://nextjs.org/docs", reason: "React SSR/SSGの第一人者" },
      { title: "Web.dev", url: "https://web.dev", reason: "パフォーマンス・アクセシビリティ" },
      { title: "CSS Tricks", url: "https://css-tricks.com", reason: "CSSの実践テクニック" },
    ],
    "Data & Infrastructure": [
      { title: "The Twelve-Factor App", url: "https://12factor.net", reason: "クラウドネイティブ設計原則" },
      { title: "PostgreSQL Tutorial", url: "https://www.postgresqltutorial.com", reason: "RDBの定番" },
      { title: "Docker Getting Started", url: "https://docs.docker.com/get-started/", reason: "コンテナ化の第一歩" },
    ],
    "Game Development": [
      { title: "Godot Documentation", url: "https://docs.godotengine.org", reason: "オープンソースゲームエンジン" },
      { title: "Game Programming Patterns", url: "https://gameprogrammingpatterns.com", reason: "ゲーム設計パターン" },
      { title: "LDJAM (Ludum Dare)", url: "https://ldjam.com", reason: "ゲームジャムで実践" },
    ],
    "Music & Audio": [
      { title: "Web Audio API Documentation", url: "https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API", reason: "ブラウザ内オーディオ処理" },
      { title: "Tone.js", url: "https://tonejs.github.io", reason: "WebAudioフレームワーク" },
      { title: "Sonic Pi", url: "https://sonic-pi.net", reason: "コードで音楽を創造" },
    ],
    "Design & UX": [
      { title: "Nielsen Norman Group Articles", url: "https://www.nngroup.com/articles/", reason: "UXリサーチの権威" },
      { title: "Refactoring UI", url: "https://www.refactoringui.com", reason: "実践的UIデザイン" },
      { title: "A11y Project", url: "https://www.a11yproject.com", reason: "アクセシビリティ" },
    ],
    "Academic & Research": [
      { title: "arXiv daily", url: "https://arxiv.org/list/cs.AI/recent", reason: "AI分野の最新論文" },
      { title: "Papers With Code", url: "https://paperswithcode.com", reason: "論文+実装コード" },
      { title: "Semantic Scholar", url: "https://www.semanticscholar.org", reason: "論文検索・引用関係" },
    ],
    "Developer Tools": [
      { title: "GitHub Skills", url: "https://skills.github.com", reason: "Gitの実践スキル" },
      { title: "Oh My Zsh", url: "https://ohmyz.sh", reason: "ターミナル生産性" },
      { title: "DevHints", url: "https://devhints.io", reason: " cheatsheet集" },
    ],
    "Mobile Development": [
      { title: "Flutter Documentation", url: "https://docs.flutter.dev", reason: "クロスプラットフォーム" },
      { title: "Android Developers", url: "https://developer.android.com", reason: "Android公式" },
      { title: "SwiftUI Tutorials", url: "https://developer.apple.com/tutorials/swiftui", reason: "iOS公式" },
    ],
    "Other": [
      { title: "Hacker News", url: "https://news.ycombinator.com", reason: "テックコミュニティ" },
      { title: "GitHub Trending", url: "https://github.com/trending", reason: "ホットなリポジトリ" },
    ],
  };
  return suggestions[theme] ?? suggestions["Other"];
}

function getThemeTopics(theme: string): string[] {
  const topics: Record<string, string[]> = {
    "AI / ML / LLM": ["エージェント設計パターン", "RAG vs Fine-tuning", "マルチモーダルAI", "ローカルLLM最適化"],
    "Programming Languages": ["メタプログラミング", "型システム理論", "並行処理パターン", "コンパイラ設計"],
    "Web Development": ["エッジコンピューティング", "WebAssembly", "マイクロフロントエンド", "ISR/SSG最適化"],
    "Data & Infrastructure": ["分散システム", "CRDT", "イベントソーシング", "Observability"],
    "Game Development": ["プロシージャル生成", "物理エンジン", "マルチプレイヤー", "シェーダープログラミング"],
    "Music & Audio": ["音響物理学", "MIDI2.0", "自動採譜", "サウンドデザイン"],
    "Design & UX": ["デザインシステム", "ジェスチャーインターフェース", "ダークパターン", "認知負荷"],
    "Academic & Research": ["研究方法論", "ピアレビュー", "オープンサイエンス", "統計的有意性"],
    "Developer Tools": ["AIコーディングアシスタント", "LSP", "ビルドシステム", "テスト戦略"],
    "Mobile Development": ["ネイティブブリッジ", "バックグラウンド処理", "プッシュ通知", "オフライン対応"],
    "Other": ["コミュニティ構築", "ドキュメント設計", "OSSコントリビュート"],
  };
  return topics[theme] ?? topics["Other"];
}

// ── Main ─────────────────────────────────────────────────────
function main() {
  const bookmarksPath = join(dir, "bookmarks.json");
  if (!existsSync(bookmarksPath)) {
    console.error(`Error: ${bookmarksPath} not found`);
    console.error("Run parser first: npx tsx src/index.ts");
    process.exit(1);
  }

  const bookmarks: Bookmark[] = JSON.parse(readFileSync(bookmarksPath, "utf-8"));
  console.log(`Loaded ${bookmarks.length} bookmarks from ${dir}`);

  const clusters = clusterBookmarks(bookmarks);
  console.log(`Found ${clusters.length} interest clusters\n`);

  const analysis = generateRecommendations(clusters, query || undefined);

  // Output
  mkdirSync(dir, { recursive: true });
  const outPath = join(dir, "research-analysis.md");
  writeFileSync(outPath, analysis, "utf-8");
  console.log(analysis);
  console.log(`\nSaved: ${outPath}`);
}

main();
