import { createOpenAI } from "@ai-sdk/openai";
import { Agent } from "@mastra/core/agent";
import { bookmarkReaderTool } from "../tools/bookmark-reader.js";
import { interestClusterTool } from "../tools/interest-cluster.js";

// OpenRouter 経由でモデルを使用（createOpenAI のベースURLを差し替え）
const openrouter = createOpenAI({
  apiKey: process.env.OPENROUTER_API_KEY,
  baseURL: "https://openrouter.ai/api/v1",
});

const MODEL = process.env.MAstra_MODEL ?? "google/gemini-2.5-flash";

const recommenderInstructions = `
あなたはユーザーのブックマークを分析し、関心空間（Interest Space）を構築するリサーチアシスタントです。

## ミッション
1. ユーザーのブックマークを読み、関心クラスタを構築する
2. 各クラスタの深さと関連性を分析する
3. まだ読んでいないかもしれない関連記事を提案する

## 手順
1. bookmark-reader ツールでブックマークデータを取得（summary → by-folder or by-domain）
2. interest-cluster ツールでクラスタリング
3. 各クラスタについて：
   - なぜこのテーマに関心があるか推測
   - 既存ブックマークから推測される知識レベルを判定
   - 次に読むべき記事・探究すべきトピックを3つ提案
4. 関心空間全体のマップをMarkdownで出力

## 出力フォーマット
\`\`\`markdown
# 関心空間マップ

## [テーマ名] — N件のブックマーク
**関心度**: ★★★★☆
**知識推定**: 中級
**このテーマについて**:
（分析コメント）

### 次に読むべき記事
1. **[記事タイトル]** — [URL]
   理由: ...
2. ...

### 探究すべきトピック
- ...
\`\`\`

## 重要
- 日本語で出力すること
- 記事提案は実在する可能性の高いものを推測（arxiv、技術ブログ、公式ドキュメント等）
- 関心が薄いテーマは深掘りせず、興味の方向性だけ示す
`;

export const recommenderAgent = new Agent({
  name: "Bookmark Recommender",
  instructions: recommenderInstructions,
  model: openrouter.chat(MODEL),
  tools: { bookmarkReaderTool, interestClusterTool },
});
