import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const home = process.env.HOME ?? process.env.USERPROFILE ?? ".";
const defaultDir = join(home, "wiki", "bookmarks");

interface Bookmark {
  url: string;
  title: string;
  folder?: string;
}

export const bookmarkReaderTool = createTool({
  id: "bookmark-reader",
  description:
    "Read parsed bookmark data from bookmarks.json. Returns bookmarks with URL, title, and folder. Use 'mode' to control output size.",
  inputSchema: z.object({
    mode: z
      .enum(["summary", "full", "by-folder", "by-domain"])
      .describe("summary: counts only, full: all bookmarks, by-folder: grouped, by-domain: grouped by hostname"),
    folder: z.string().optional().describe("Filter by folder name (substring match)"),
    limit: z.number().optional().default(100).describe("Max bookmarks to return"),
    dir: z.string().optional().describe("Directory containing bookmarks.json"),
  }),
  outputSchema: z.any(),
  execute: async ({ context }) => {
    const dir = context.dir || defaultDir;
    const filePath = join(dir, "bookmarks.json");

    if (!existsSync(filePath)) {
      return { error: `bookmarks.json not found at ${filePath}. Run parser first.` };
    }

    const all: Bookmark[] = JSON.parse(readFileSync(filePath, "utf-8"));
    let bookmarks = all;

    // folder filter
    if (context.folder) {
      const q = context.folder.toLowerCase();
      bookmarks = bookmarks.filter((b) => b.folder?.toLowerCase().includes(q));
    }

    if (context.mode === "summary") {
      const folderCounts = new Map<string, number>();
      const domainCounts = new Map<string, number>();
      for (const b of bookmarks) {
        folderCounts.set(b.folder ?? "(root)", (folderCounts.get(b.folder ?? "(root)") ?? 0) + 1);
        try {
          const host = new URL(b.url).hostname;
          domainCounts.set(host, (domainCounts.get(host) ?? 0) + 1);
        } catch { /* skip */ }
      }
      return {
        total: bookmarks.length,
        folders: Object.fromEntries(folderCounts),
        topDomains: [...domainCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20),
      };
    }

    if (context.mode === "by-folder") {
      const grouped = new Map<string, Bookmark[]>();
      for (const b of bookmarks) {
        const key = b.folder ?? "(root)";
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key)!.push(b);
      }
      return Object.fromEntries(grouped);
    }

    if (context.mode === "by-domain") {
      const grouped = new Map<string, Bookmark[]>();
      for (const b of bookmarks) {
        let host = "(invalid)";
        try { host = new URL(b.url).hostname; } catch { /* skip */ }
        if (!grouped.has(host)) grouped.set(host, []);
        grouped.get(host)!.push(b);
      }
      // sort by count desc
      return Object.fromEntries(
        [...grouped.entries()].sort((a, b) => b[1].length - a[1].length)
      );
    }

    // full
    return bookmarks.slice(0, context.limit);
  },
});
