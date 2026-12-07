# Minecraft 1.20.1 material dump

With JDK 17 (`JAVA_HOME`) and [Gradle 8.7](https://gradle.org/releases/) on `PATH`, run from this directory:

```sh
gradle --no-daemon runServer
```

Loom starts the named Minecraft runtime. The Fabric entrypoint writes `../../src/rules/data/materials-1.20.1.json` after vanilla bootstrap and exits before loading a world. No EULA file or Fabric API is needed. If you need a proxy to download dependencies, set Gradle's `systemProp.http.*` and `systemProp.https.*` proxy settings in a local `gradle.properties`.

`blockTags` contains the resolved members of the six vanilla tags used by shape rules. `wallCoverage` has one bit per `WallBlock` probe covered by a state's underside collision face, ordered post, north, east, south, west.

`itemMaxCounts` reads the stack limits from the registry populated by vanilla `Items.java`. `specialDispenseItems` lists the item IDs with explicit entries in the vanilla dispenser behavior registry after bootstrap.

The table is plain JSON, with one entry per block ID. Within each entry:

- `properties` lists the property names and their vanilla value order. Take their Cartesian product in object-key order, with the last property varying fastest. An empty object describes one state.
- `states[i]` gives the palette index for vanilla state ID `firstStateId + i`. `defaultState` is the index into `states` for the block's default state.
- `paletteFields` names the values in each palette row. Bit `i` in `flags` refers to the `i`th name in the top-level `flags` array. Bit `i` in each face mask refers to `directions[i]`. The `collision…Faces` masks apply the same face tests to the collision shape instead of the standing support shape. The piston behavior is the raw enum name, not the result of a piston move; the instrument is the built-in note-block instrument, not a note block's `instrument` property.
- `overrides` maps each overridden hook to its nearest declaring Yarn class, including inherited implementations. For `getTicker`, `BlockEntityProvider`'s default is not an override.

Predicates that take a block view are evaluated at the origin in vanilla's `EmptyBlockView` (only air, no fluid or block entities). Values may differ in a populated world.

State enumeration and the mock-view approach were informed by [Joa Mama](https://github.com/bldhf/joa-mama/tree/74a7812505f9788802dcb1a657f354a3178eb605).
