import type * as Nucleation from "nucleation"

type NucleationModule = typeof Nucleation
type Schematic = InstanceType<NucleationModule["Schematic"]>

type SchematicLoader = (nuc: NucleationModule, data: Array<number>) => Schematic

/** Nucleation exposes loaders only as constructor names, so extensions map explicitly. */
const SCHEMATIC_LOADERS: Record<string, SchematicLoader> = {
  litematic: (nuc, data) => nuc.Schematic.fromLitematic(data),
  schem: (nuc, data) => nuc.Schematic.fromSchematic(data),
  schematic: (nuc, data) => nuc.Schematic.fromSchematic(data),
  nbt: (nuc, data) => nuc.Schematic.fromStructureNbt(data),
  mcstructure: (nuc, data) => nuc.Schematic.fromMcstructure(data),
  mca: (nuc, data) => nuc.Schematic.fromMca(data),
  zip: (nuc, data) => nuc.Schematic.fromWorldZip(data),
}

/** Whether the build should mirror this file for the viewer. */
export function isSchematicFileName(fileName: string): boolean {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? ""
  return extension in SCHEMATIC_LOADERS
}

export function loadSchematicByFileName(
  nuc: NucleationModule,
  fileName: string,
  data: Array<number>,
): Schematic {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? ""
  const loader = SCHEMATIC_LOADERS[extension]
  return loader ? loader(nuc, data) : nuc.Schematic.fromData(data)
}
