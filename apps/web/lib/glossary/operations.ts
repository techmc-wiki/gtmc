import { z } from "zod"

import { GLOSSARY_COLUMNS } from "@/lib/glossary/csv"

const rowSchema = z.record(z.enum(GLOSSARY_COLUMNS), z.string())

export const glossaryOperationsSchema = z.array(
  z.object({
    kind: z.enum(["edit", "add", "delete"]),
    slug: z.string(),
    before: rowSchema.optional(),
    after: rowSchema.optional(),
  }),
)
