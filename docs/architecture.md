# ブックマーク解析エンジン — 技術解説

## 概要

このエンジンは、ブラウザのブックマークを解析し、**関心空間（Interest Space）** を自動構築して、はてなブックマーク上の関連記事を発見するシステムです。

単なるキーワードマッチングではなく、**ローカルLLMのエンベディングモデル** を活用した意味的分類を採用しています。

---

## アーキテクチャ

```
┌─────────────────────────────────────────────────────────┐
│  Edge ブックマーク HTML                                   │
│  (Netscape Bookmark Format)                              │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────────────┐
│  パーサー (src/index.ts)                                 │
│  - URL, タイトル, フォルダ, ドメイン, キーワード抽出       │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────────────┐
│  タグオントロジー (src/ontology.ts)                       │
│  - 20個の関心カテゴリを定義                               │
│  - 各タグに nomic-embed-text でベクトル化                │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────────────┐
│  エンベディングクラスタリング                             │
│  - 各ブックマークを 768次元ベクトルに変換                 │
│  - コサイン類似度で最近接タグに割り当て                   │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────────────┐
│  はてなブックマーク検索 (src/hatena.ts)                   │
│  - 各クラスタの searchTerms で関連記事を検索             │
│  - search/text RSS（認証不要）                           │
└──────────────────────┬──────────────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────────────┐
│  HTML レポート生成 (src/discovery.ts)                     │
│  - テーマカード + バッジ + サマリーテーブル               │
│  - 出力: ~/wiki/bookmarks/discovery.html                 │
└─────────────────────────────────────────────────────────┘
```

---

## コア技術: エンベディングによる意味的分類

### 従来のキーワード方式との違い

| 項目 | キーワード方式 | エンベディング方式 |
|------|---------------|-------------------|
| 分類手法 | `title.includes("AI")` | ベクトルのコサイン類似度 |
| 意味理解 | なし（文字列一致のみ） | あり（語義ベクトル） |
| 多言語 | 日英別扱い | 多言語ベクトル化可能 |
| 柔軟性 | キーワード漏れで分類失敗 | 語義的に近ければ自動分類 |
| 例 | 「LLM」→「AI」とは別扱い | 「LLM」≈「AI」≈「GPT」が同一クラスタ |

### 具体例

```
入力: "CursorでAIコード補完の実装方法"
         ↓
    embed() → [0.12, -0.34, 0.56, ...]  (768次元ベクトル)
         ↓
    cosine() vs 各タグベクトル
         ↓
    ┌────────────────────────────────┐
    │ ai-tools:   0.82 ← 最大        │
    │ ai-agents:  0.71               │
    │ prog-ts:    0.45               │
    │ web:        0.23               │
    └────────────────────────────────┘
         ↓
    → ai-tools クラスタに自動分類
```

**「Cursor」「AI」「コード補完」というキーワードがタグ定義になくても、意味的に近い `ai-tools` に分類される。**

---

## タグオントロジー

### 定義構造

```typescript
interface TagNode {
  id: string;           // "ai"
  label: string;        // "AI / ML / LLM"
  labelJa: string;      // "人工知応能"
  keywords: string[];   // ローカルマッチング用
  searchTerms: string[];// Hatena検索用クエリ
  subtags?: string[];   // 子タグID
}
```

### カテゴリ一覧

| ID | ラベル | 子タグ |
|----|--------|--------|
| `ai` | AI / ML / LLM | `ai-agents`, `ai-tools` |
| `prog` | Programming Languages | `prog-ts`, `prog-rust`, `prog-python` |
| `web` | Web Development | `web-frontend`, `web-fullstack` |
| `infra` | Data & Infrastructure | `infra-db`, `infra-cloud` |
| `game` | Game Development | — |
| `audio` | Music & Audio | — |
| `design` | Design & UX | — |
| `academic` | Academic & Research | — |
| `mobile` | Mobile Development | — |
| `tools` | Developer Tools | — |

### タグベクトルの構築

各タグの `label` + `labelJa` + `keywords` を結合してエンベディング:

```typescript
const text = `${n.label} ${n.labelJa} ${n.keywords.join(" ")}`;
// → "AI / ML / LLM 人工知応能 ai machine learning llm gpt ..."
const vector = await embedOne(text);
```

これにより、タグ自体が **意味的ベクトル空間上のポイント** 成为。

---

## ワークフロー

### 1. ブックマークパース

Edge のHTMLファイルを解析:
- `<a>` タグから URL・タイトルを抽出
- `<dt><h3>` からフォルダ構造を取得
- URL からドメインを抽出
- タイトルからキーワードを分割

### 2. オントロジー構築 (`--build`)

```bash
npx tsx src/discovery.ts --build
```

- 全20タグのベクトルを `nomic-embed-text` で計算
- `tag-ontology.json` に保存
- 初回のみ必要（以後はキャッシュを読み込み）

### 3. クラスタリング

```typescript
// 各ブックマークをエンベディング
const vectors = await embed(bookmarks.map(b => `${b.title} ${b.url}`));

// 最近接タグに割り当て
for (let i = 0; i < bookmarks.length; i++) {
  let bestId = "tools"; // fallback
  let bestScore = -1;
  for (const tag of tags) {
    const score = cosine(vectors[i], tag.vector);
    if (score > bestScore) {
      bestScore = score;
      bestId = tag.id;
    }
  }
  clusters.get(bestId)!.push(bookmarks[i]);
}
```

### 4. はてなブックマーク検索

各クラスタの `searchTerms` で `search/text` RSS を叩く:

```typescript
// searchTerms: ["AI", "LLM", "machine learning"]
for (const term of tag.searchTerms) {
  const entries = await hatena.searchByText(term, 5);
  // → [{ title, url, count }, ...]
}
```

### 5. HTML レポート生成

ダークテーマのレスポンシブHTMLを生成:
- 各テーマごとにカード表示
- ブックマーク数・はてブ数のバッジ
- 関連記事のリンクリスト
- サマリーテーブル

---

## 使用ツール

| ツール | 用途 | 備考 |
|--------|------|------|
| `nomic-embed-text` | エンベディング | LM Studio (ローカル) |
| `gemma-4-e4b` | チャット生成 | LM Studio (ローカル) |
| `curl.exe` | WSL→Windows API呼び出し | LM Studio/Reddit接続用 |
| `search/text` RSS | はてなブックマーク検索 | 認証不要 |

---

## 利点

1. **ローカル完結**: エンベディングもチャットも全てLM Studio上で実行、外部APIキー不要
2. **意味的理解**: キーワード一致ではなく語義で分類するため、分類の精度が高い
3. **自動洗練**: ブックマークが増えるたびに関心空間が詳細になる
4. **可視化**: HTMLレポートで直感的に関心パターンを把握できる
5. **拡張性**: タグ定義を追加するだけで新しい関心軸を追加可能

---

## 今後の拡張案

- **Gemma 4 による高度な分析**: クラスタごとの深掘り解説を生成
- **時系列分析**: ブックマークの追加時期から関心の変遷を追跡
- **重複検出**: 似たブックマークの自動検出と整理
- **Reddit統合**: OAuth認証でReddit検索を有効化
- **定期実行**: cronで自動的にレポートを更新
