import type { ArticleSearchDocument } from "@gtmc/preprocess/articles/search"
import type { ArticleLocale } from "@gtmc/preprocess/articles/types"
import MiniSearch from "minisearch"

import enSearchDocuments from "@/data/search/en.json" with { type: "json" }
import zhSearchDocuments from "@/data/search/zh.json" with { type: "json" }
import { CJK_TOKENIZER } from "@/lib/search/cjk-tokenizer"

const SEARCH_DOCUMENTS: Record<ArticleLocale, ArticleSearchDocument[]> = {
  zh: zhSearchDocuments,
  en: enSearchDocuments,
}

const cachedIndexes = new Map<ArticleLocale, MiniSearch<ArticleSearchDocument>>()

function createMiniSearchIndex(
  documents: ArticleSearchDocument[],
): MiniSearch<ArticleSearchDocument> {
  const miniSearch = new MiniSearch<ArticleSearchDocument>({
    fields: ["title", "content"],
    storeFields: ["title", "slug", "content"],
    tokenize: CJK_TOKENIZER,
    searchOptions: {
      boost: { title: 2 },
      fuzzy: 0.2,
      prefix: true,
      tokenize: CJK_TOKENIZER,
    },
  })

  miniSearch.addAll(documents)
  return miniSearch
}

export async function getSearchIndex(
  locale: ArticleLocale,
): Promise<MiniSearch<ArticleSearchDocument>> {
  const cachedIndex = cachedIndexes.get(locale)
  if (cachedIndex) return cachedIndex

  const index = createMiniSearchIndex(SEARCH_DOCUMENTS[locale])
  cachedIndexes.set(locale, index)
  return index
}
