import { expect, test } from "vite-plus/test"

import type { ChapterNavNode } from "./chapter-nav-types"
import { getNavigationBreadcrumbs } from "./navigation-data"

test("a chapter represents the current page only on its own introduction", () => {
  const chapter: ChapterNavNode = {
    id: "timing",
    title: "Timing",
    slug: "timing",
    isFolder: true,
    parentId: null,
    children: [
      {
        id: "ticks",
        title: "Ticks",
        slug: "timing/ticks",
        isFolder: false,
        parentId: "timing",
        children: [],
      },
    ],
  }
  expect(getNavigationBreadcrumbs([chapter], "timing/ticks")).toEqual([
    { title: "Timing", slug: "timing/ticks", isCurrentPage: false },
  ])

  chapter.children.unshift({
    id: "timing/readme-intro",
    title: "Timing",
    slug: "timing",
    isFolder: false,
    isReadmeIntro: true,
    parentId: "timing",
    children: [],
  })
  expect(getNavigationBreadcrumbs([chapter], "timing")).toEqual([
    { title: "Timing", slug: "timing", isCurrentPage: true },
  ])
  expect(getNavigationBreadcrumbs([chapter], "timing/ticks")).toEqual([
    { title: "Timing", slug: "timing", isCurrentPage: false },
  ])
})
