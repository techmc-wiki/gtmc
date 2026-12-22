// Browser entry: simulates graphs in memory. `index.ts` adds hashing and serialization on top.
export type { GraphProjection, Run } from "./artifacts/project"
export { SimError } from "./errors"
export { type CompileInput, simulateGraph } from "./graph/simulate"
export { parseGraphSidecar } from "./import/sidecar"
