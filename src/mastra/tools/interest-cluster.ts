import { createTool } from "@mastra/core/tools";
import { z } from "zod";

export const interestClusterTool = createTool({
  id: "interest-cluster",
  description:
    "Given a list of bookmarks (from bookmark-reader), cluster them into thematic interest groups. Returns clusters with theme name, description, bookmark count, and representative bookmarks.",
  inputSchema: z.object({
    bookmarks: z.array(
      z.object({
        url: z.string(),
        title: z.string(),
        folder: z.string().optional(),
      })
    ).describe("Bookmarks to cluster"),
    maxClusters: z.number().optional().default(10).describe("Max number of clusters"),
  }),
  outputSchema: z.any(),
  execute: async ({ context }) => {
    // Keyword-based clustering (deterministic, no LLM needed for this step)
    const THEME_KEYWORDS: Record<string, string[]> = {
      "AI / ML": ["ai", "machine", "learning", "neural", "llm", "gpt", "openai", "anthropic", "model", "transformer", "embedding", "rag", "agent", "deep", "training"],
      "Programming": ["typescript", "javascript", "python", "rust", "go", "golang", "java", "kotlin", "swift", "c++", "ruby", "php", "language", "compiler", "runtime"],
      "Web Dev": ["react", "next", "nextjs", "vue", "svelte", "astro", "css", "tailwind", "html", "webpack", "vite", "deno", "bun", "node"],
      "Data / Infra": ["database", "sql", "postgres", "redis", "docker", "kubernetes", "aws", "cloud", "terraform", "ci", "cd", "deploy", "devops"],
      "Game Dev": ["game", "unity", "unreal", "godot", "pixel", "sprite", "fps", "rpg", "godzilla"],
      "Music / Audio": ["music", "audio", "sound", "synth", " rekordbox", "daw", "mp3", "midi"],
      "Design / UX": ["design", "figma", "ui", "ux", "prototype", "wireframe", "accessibility"],
      "Academic": ["paper", "arxiv", "research", "study", "university", "journal", "thesis"],
      "Tools": ["github", "vscode", "editor", "cli", "terminal", "git", "tool", "extension", "plugin"],
      "Mobile": ["android", "ios", "mobile", "flutter", "react-native", "app"],
    };

    const clusters: Map<string, { description: string; bookmarks: typeof context.bookmarks }> = new Map();

    // Initialize clusters
    for (const [theme, _keywords] of Object.entries(THEME_KEYWORDS)) {
      clusters.set(theme, { description: theme, bookmarks: [] });
    }
    clusters.set("Other", { description: "Uncategorized", bookmarks: [] });

    // Assign bookmarks to clusters by keyword matching
    for (const b of context.bookmarks) {
      const text = `${b.title} ${b.folder ?? ""}`.toLowerCase();
      let assigned = false;

      for (const [theme, keywords] of Object.entries(THEME_KEYWORDS)) {
        if (keywords.some((k) => text.includes(k))) {
          clusters.get(theme)!.bookmarks.push(b);
          assigned = true;
          break; // first match wins
        }
      }

      if (!assigned) {
        clusters.get("Other")!.bookmarks.push(b);
      }
    }

    // Remove empty clusters and sort by count
    const result = [...clusters.entries()]
      .filter(([, c]) => c.bookmarks.length > 0)
      .sort((a, b) => b[1].bookmarks.length - a[1].bookmarks.length)
      .slice(0, context.maxClusters)
      .map(([theme, c]) => ({
        theme,
        count: c.bookmarks.length,
        representative: c.bookmarks.slice(0, 5).map((b) => ({ title: b.title, url: b.url })),
      }));

    return result;
  },
});
