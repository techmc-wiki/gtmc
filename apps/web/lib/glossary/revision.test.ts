import { expect, test } from "vite-plus/test"

import { findLineChange } from "@/lib/glossary/revision"

test("locates a single corrected line without its CRLF ending", () => {
  const source = "Term,Text\r\nA,old\r\nB,same\r\n"
  expect(findLineChange(source, source.replace("old", "new"))).toEqual({
    line: 2,
    before: "A,old",
    after: "A,new",
  })
})

test("counts lines inside quoted cells, as GitHub's editor does", () => {
  const source = 'Term,Text\nA,"one\ntwo"\nB,old'
  expect(findLineChange(source, source.replace("old", "new"))).toEqual({
    line: 4,
    before: "B,old",
    after: "B,new",
  })
})

test.each([
  ["two edited lines", "H\nA,new\nB,new\n"],
  ["an added line", "H\nA,old\nB,old\nC,new\n"],
  ["a deleted line", "H\nB,old\n"],
  ["a moved line", "H\nB,old\nA,old\n"],
  ["a value that now spans two lines", 'H\nA,"new\ntext"\nB,old\n'],
])("does not offer a one-line replacement for %s", (_name, csv) => {
  expect(findLineChange("H\nA,old\nB,old\n", csv)).toBeUndefined()
})
