# Minecraft 1.20.1 game data dump

With JDK 17 (`JAVA_HOME`) and [Gradle 8.7](https://gradle.org/releases/) on `PATH`, run from this directory:

```sh
gradle --no-daemon runServer
```

Loom starts the named Minecraft runtime. The Fabric entrypoint writes `packages/microtiming/src/rules/data/materials-1.20.1.json` after vanilla bootstrap and exits before loading a world. No EULA file or Fabric API is needed. If you need a proxy to download dependencies, set Gradle's `systemProp.http.*` and `systemProp.https.*` proxy settings in a local `gradle.properties`.

`blockTags` contains the resolved members of the vanilla tags used by shape, tree, and entity rules, plus `minecraft:snow`, `minecraft:soul_fire_base_blocks`, and `minecraft:fire`. `wallCoverage` has one bit per `WallBlock` probe covered by a state's underside collision face, ordered post, north, east, south, west.

`itemMaxCounts` reads the stack limits from the registry populated by vanilla `Items.java`. `specialDispenseItems` lists the item IDs with explicit entries in the vanilla dispenser behavior registry after bootstrap. `fireproofItems` lists the sorted IDs of items for which `Item#isFireproof()` returns true.

`fuelTimes` maps item IDs to burn times in game ticks from the vanilla furnace fuel table, with the bundled item tags applied. `compostChances` maps item IDs to composter probabilities, preserving the exact value of each Java `float` as a double.

`cookingRecipes` maps each recipe type (`smelting`, `smoking`, `blasting`) to its input items and their `{ result, cookTime }` values, in game ticks. The dump reads the bundled vanilla data pack and expands tag ingredients to individual items. It fails if two recipes of the same type accept the same item.

The table is plain JSON, with one entry per block ID. Within each entry:

- `properties` lists the property names and their vanilla value order. Take their Cartesian product in object-key order, with the last property varying fastest. An empty object describes one state.
- `states[i]` gives the palette index for vanilla state ID `firstStateId + i`. `defaultState` is the index into `states` for the block's default state.
- `palette` lists the block's distinct materials as indices into the top-level `materials` table, whose rows all blocks share. `paletteFields` names the values in each row. Bit `i` in `flags` refers to the `i`th name in the top-level `flags` array. Bit `i` in each face mask refers to `directions[i]`. The `collision…Faces` masks apply the same face tests to the collision shape instead of the standing support shape. The piston behavior is the raw enum name, not the result of a piston move; the instrument is the built-in note-block instrument, not a note block's `instrument` property.
- `isSolid` reads the legacy `solid` field via `AbstractBlockState#isSolid()`. `isReplaceable` comes from `AbstractBlockState#isReplaceable()`. `isLiquid` comes from `AbstractBlockState#isLiquid()`.
- `collision` is an index into the top-level `collisions` table. Each entry there lists one block-local box `[minX, minY, minZ, maxX, maxY, maxZ]` per occupied cell in the vanilla collision shape's grid, ordered by ascending X, then Y, then Z index. The dump uses `ShapeContext.absent()` and preserves interior grid planes and exact double coordinates.
- `fluid` is `[level, falling]` for water, including waterlogged states, and `null` for everything else. `level` is the fluid state's level, not the block's `level` property.
- `overrides` maps each overridden hook to its nearest declaring Yarn class, including inherited implementations. For `getTicker`, `BlockEntityProvider`'s default is not an override.
- `slipperiness` and `velocityMultiplier` are block-wide coefficients written with Java's `float` decimal representation.

Predicates that take a block view are evaluated at the origin in vanilla's `EmptyBlockView` (only air, no fluid or block entities). Values may differ in a populated world.

State enumeration and the mock-view approach were informed by [Joa Mama](https://github.com/bldhf/joa-mama/tree/74a7812505f9788802dcb1a657f354a3178eb605).
