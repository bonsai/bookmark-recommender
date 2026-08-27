/**
 * ontology — タグオントロジー + エンベディングによる関心空間
 */
import { embed, embedOne, cosine } from "./lmstudio.js";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

// ── タグオントロジー定義 ─────────────────────────────────────
export interface TagNode {
  id: string;
  label: string;        // 表示名
  labelJa: string;      // 日本語名
  keywords: string[];   // マッチング用キーワード
  searchTerms: string[]; // API検索用クエリ
  subtags?: string[];   // 子タグID
}

export const ONTOLOGY: TagNode[] = [
  // ── AI / ML ───────────────────────────────────────
  {
    id: "ai",
    label: "AI / ML / LLM",
    labelJa: "人工知応能",
    keywords: ["ai", "machine learning", "llm", "gpt", "openai", "anthropic", "claude", "gemini", "model", "transformer", "neural", "deep learning", "training", "inference", "prompt", "agent", "rag", "embedding", "fine-tune"],
    searchTerms: ["AI", "LLM", "machine learning", "deep learning", "GPT", "transformer"],
    subtags: ["ai-agents", "ai-tools", "ai-theory"],
  },
  {
    id: "ai-agents",
    label: "AI Agents",
    labelJa: "AIエージェント",
    keywords: ["agent", "autonomous", "tool use", "function calling", "mcp", "agentic"],
    searchTerms: ["AI agent", "autonomous agent", "LLM agent", "MCP"],
  },
  {
    id: "ai-tools",
    label: "AI Developer Tools",
    labelJa: "AI開発ツール",
    keywords: ["copilot", "cursor", "code generation", "AI assistant", "coding"],
    searchTerms: ["AI coding", "copilot", "cursor IDE", "AI developer tools"],
  },
  // ── Programming ───────────────────────────────────
  {
    id: "prog",
    label: "Programming Languages",
    labelJa: "プログラミング言語",
    keywords: ["typescript", "javascript", "python", "rust", "go", "golang", "java", "kotlin", "swift", "c++", "ruby", "haskell", "elixir", "zig"],
    searchTerms: ["programming language", "TypeScript", "Rust", "Python", "Go"],
    subtags: ["prog-ts", "prog-rust", "prog-python"],
  },
  { id: "prog-ts", label: "TypeScript / JS", labelJa: "TypeScript", keywords: ["typescript", "javascript", "node", "deno", "bun"], searchTerms: ["TypeScript", "JavaScript", "Node.js"] },
  { id: "prog-rust", label: "Rust", labelJa: "Rust", keywords: ["rust", "cargo", "wasm"], searchTerms: ["Rust language", "cargo", "WebAssembly"] },
  { id: "prog-python", label: "Python", labelJa: "Python", keywords: ["python", "pip", "conda", "jupyter"], searchTerms: ["Python", "pip", "Jupyter"] },
  // ── Web ────────────────────────────────────────────
  {
    id: "web",
    label: "Web Development",
    labelJa: "ウェブ開発",
    keywords: ["react", "next", "nextjs", "vue", "svelte", "astro", "css", "tailwind", "html", "webpack", "vite", "remix", "nuxt"],
    searchTerms: ["web development", "React", "Next.js", "frontend", "CSS"],
    subtags: ["web-frontend", "web-fullstack"],
  },
  { id: "web-frontend", label: "Frontend", labelJa: "フロントエンド", keywords: ["react", "vue", "svelte", "css", "tailwind", "ui"], searchTerms: ["frontend", "React", "Vue", "Svelte", "CSS"] },
  { id: "web-fullstack", label: "Fullstack / SSR", labelJa: "フルスタック", keywords: ["next", "remix", "nuxt", "ssr", "ssg"], searchTerms: ["fullstack", "Next.js", "SSR", "server rendering"] },
  // ── Infra ──────────────────────────────────────────
  {
    id: "infra",
    label: "Data & Infrastructure",
    labelJa: "データ・インフラ",
    keywords: ["database", "sql", "postgres", "redis", "docker", "kubernetes", "aws", "cloud", "terraform", "devops", "linux", "nginx", "kafka"],
    searchTerms: ["infrastructure", "Docker", "Kubernetes", "database", "DevOps"],
    subtags: ["infra-db", "infra-cloud"],
  },
  { id: "infra-db", label: "Databases", labelJa: "データベース", keywords: ["sql", "postgres", "mysql", "redis", "mongo", "sqlite"], searchTerms: ["database", "SQL", "PostgreSQL", "Redis"] },
  { id: "infra-cloud", label: "Cloud / DevOps", labelJa: "クラウド", keywords: ["aws", "gcp", "azure", "docker", "kubernetes", "terraform", "ci", "cd"], searchTerms: ["cloud", "AWS", "Docker", "Kubernetes", "DevOps"] },
  // ── Game ───────────────────────────────────────────
  {
    id: "game",
    label: "Game Development",
    labelJa: "ゲーム開発",
    keywords: ["game", "unity", "unreal", "godot", "pixel", "sprite", "fps", "rpg", "indie", "shader"],
    searchTerms: ["game development", "Unity", "Godot", "indie game"],
  },
  // ── Audio ──────────────────────────────────────────
  {
    id: "audio",
    label: "Music & Audio",
    labelJa: "音楽・オーディオ",
    keywords: ["music", "audio", "sound", "synth", "rekordbox", "daw", "mp3", "midi", "mixer", "dj", "compose"],
    searchTerms: ["music production", "audio", "synthesizer", "DJ", "DAW"],
  },
  // ── Design ─────────────────────────────────────────
  {
    id: "design",
    label: "Design & UX",
    labelJa: "デザイン",
    keywords: ["design", "figma", "ui", "ux", "prototype", "wireframe", "accessibility", "typography"],
    searchTerms: ["UI design", "UX", "Figma", "design system"],
  },
  // ── Academic ───────────────────────────────────────
  {
    id: "academic",
    label: "Academic & Research",
    labelJa: "学術研究",
    keywords: ["paper", "arxiv", "research", "study", "university", "journal", "thesis", "survey", "benchmark"],
    searchTerms: ["research paper", "arxiv", "academic", "study"],
  },
  // ── Mobile ─────────────────────────────────────────
  {
    id: "mobile",
    label: "Mobile Development",
    labelJa: "モバイル開発",
    keywords: ["android", "ios", "mobile", "flutter", "react-native", "swiftui", "jetpack"],
    searchTerms: ["mobile development", "Flutter", "React Native", "Android", "iOS"],
  },
  // ── Tools ──────────────────────────────────────────
  {
    id: "tools",
    label: "Developer Tools",
    labelJa: "開発ツール",
    keywords: ["github", "vscode", "editor", "cli", "terminal", "git", "tool", "extension", "plugin", "ide"],
    searchTerms: ["developer tools", "VS Code", "CLI", "Git"],
  },
];

// ── オントロジーマネージャ ─────────────────────────────────
export class TagOntology {
  private nodes: TagNode[];
  private vectors: Map<string, number[]> = new Map();
  private dir: string;

  constructor(dir: string) {
    this.dir = dir;
    this.nodes = ONTOLOGY;
  }

  /** 全タグのエンベディングを計算して保存 */
  async build(): Promise<void> {
    mkdirSync(this.dir, { recursive: true });

    // テキスト化: label + labelJa + keywords.join(" ")
    const texts = this.nodes.map(
      (n) => `${n.label} ${n.labelJa} ${n.keywords.join(" ")}`
    );

    console.log(`Embedding ${texts.length} tags...`);
    const vectors = await embed(texts);

    for (let i = 0; i < this.nodes.length; i++) {
      this.vectors.set(this.nodes[i].id, vectors[i]);
    }

    // 保存
    const data: Record<string, { node: TagNode; vector: number[] }> = {};
    for (const n of this.nodes) {
      data[n.id] = { node: n, vector: this.vectors.get(n.id)! };
    }
    writeFileSync(join(this.dir, "tag-ontology.json"), JSON.stringify(data, null, 2), "utf-8");
    console.log(`Saved tag-ontology.json (${this.nodes.length} tags)`);
  }

  /** 保存されたオントロジーを読み込み */
  load(): void {
    const path = join(this.dir, "tag-ontology.json");
    if (!existsSync(path)) throw new Error("Run 'build' first");
    const raw: Record<string, { node: TagNode; vector: number[] }> = JSON.parse(readFileSync(path, "utf-8"));
    this.nodes = [];
    for (const [id, { node, vector }] of Object.entries(raw)) {
      this.nodes.push(node);
      this.vectors.set(id, vector);
    }
  }

  /** テキストから最も関連するタグを返す */
  async findRelated(text: string, topK = 5): Promise<{ id: string; label: string; score: number }[]> {
    const q = await embedOne(text);
    const results = this.nodes.map((n) => ({
      id: n.id,
      label: n.label,
      score: cosine(q, this.vectors.get(n.id) ?? []),
    }));
    return results.sort((a, b) => b.score - a.score).slice(0, topK);
  }

  /** ブックマーク群をエンベディングでクラスタリング */
  async clusterBookmarks(bookmarks: { url: string; title: string }[]): Promise<Map<string, typeof bookmarks>> {
    const texts = bookmarks.map((b) => `${b.title} ${b.url}`);
    const vectors = await embed(texts);

    // 各ブックマークを最近接タグに割り当て
    const clusters = new Map<string, typeof bookmarks>();
    for (const n of this.nodes) clusters.set(n.id, []);

    for (let i = 0; i < bookmarks.length; i++) {
      let bestId = "tools"; // fallback
      let bestScore = -1;
      for (const n of this.nodes) {
        const s = cosine(vectors[i], this.vectors.get(n.id) ?? []);
        if (s > bestScore) {
          bestScore = s;
          bestId = n.id;
        }
      }
      clusters.get(bestId)!.push(bookmarks[i]);
    }

    // 空クラスタ削除
    for (const [k, v] of clusters) {
      if (v.length === 0) clusters.delete(k);
    }
    return clusters;
  }

  /** ノード取得 */
  getNode(id: string): TagNode | undefined {
    return this.nodes.find((n) => n.id === id);
  }

  /** 全ノード取得 */
  getAllNodes(): TagNode[] {
    return this.nodes;
  }

  /** 検索クエリを生成 */
  getSearchQueries(tagId: string): string[] {
    const node = this.getNode(tagId);
    return node?.searchTerms ?? [];
  }
}
