import { flowchart } from "@mermaid-js/diagram-flowchart"
import { createMermaid } from "mermaid/slim"

const renderer = createMermaid()
export const flowchartRenderer = renderer.registerPlugins([flowchart]).then(() => renderer)
