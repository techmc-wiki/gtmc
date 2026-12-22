package wiki.techmc.gamedata;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import it.unimi.dsi.fastutil.doubles.DoubleList;
import java.io.BufferedWriter;
import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import net.fabricmc.api.DedicatedServerModInitializer;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.SharedConstants;
import net.minecraft.block.Block;
import net.minecraft.block.BlockEntityProvider;
import net.minecraft.block.BlockState;
import net.minecraft.block.ComposterBlock;
import net.minecraft.block.DispenserBlock;
import net.minecraft.block.FallingBlock;
import net.minecraft.block.ShapeContext;
import net.minecraft.block.SideShapeType;
import net.minecraft.block.Waterloggable;
import net.minecraft.block.entity.AbstractFurnaceBlockEntity;
import net.minecraft.block.entity.BlockEntityType;
import net.minecraft.entity.player.PlayerEntity;
import net.minecraft.fluid.FlowableFluid;
import net.minecraft.fluid.Fluids;
import net.minecraft.item.Item;
import net.minecraft.loot.LootTables;
import net.minecraft.recipe.AbstractCookingRecipe;
import net.minecraft.recipe.RecipeSerializer;
import net.minecraft.registry.DynamicRegistryManager;
import net.minecraft.registry.Registries;
import net.minecraft.registry.RegistryKey;
import net.minecraft.registry.RegistryKeys;
import net.minecraft.registry.entry.RegistryEntry;
import net.minecraft.registry.tag.BlockTags;
import net.minecraft.registry.tag.TagGroupLoader;
import net.minecraft.registry.tag.TagKey;
import net.minecraft.resource.LifecycledResourceManagerImpl;
import net.minecraft.resource.ResourceFinder;
import net.minecraft.resource.ResourceManager;
import net.minecraft.resource.ResourceType;
import net.minecraft.resource.VanillaDataPackProvider;
import net.minecraft.server.world.ServerWorld;
import net.minecraft.state.property.Properties;
import net.minecraft.state.property.Property;
import net.minecraft.util.Hand;
import net.minecraft.util.Identifier;
import net.minecraft.util.function.BooleanBiFunction;
import net.minecraft.util.hit.BlockHitResult;
import net.minecraft.util.math.BlockPos;
import net.minecraft.util.math.Direction;
import net.minecraft.util.math.random.Random;
import net.minecraft.util.shape.VoxelSet;
import net.minecraft.util.shape.VoxelShape;
import net.minecraft.util.shape.VoxelShapes;
import net.minecraft.world.EmptyBlockView;
import net.minecraft.world.World;
import net.minecraft.world.WorldAccess;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class GameData implements DedicatedServerModInitializer {
    private static final Logger LOGGER = LoggerFactory.getLogger(GameData.class);
    private static final Gson GSON = new GsonBuilder().serializeNulls().create();
    private static final Direction[] DIRECTIONS = {
        Direction.DOWN, Direction.UP, Direction.NORTH, Direction.SOUTH, Direction.WEST, Direction.EAST
    };
    private static final List<String> PALETTE_FIELDS = List.of(
        "flags", "fullFaces", "centerFaces", "rigidFaces", "pistonBehavior", "hardness", "instrument",
        "collisionFullFaces", "collisionCenterFaces", "collisionRigidFaces", "wallCoverage", "collision", "fluid"
    );
    // The same target shapes SideShapeType.CENTER and RIGID use for standing faces.
    private static final VoxelShape CENTER = Block.createCuboidShape(7, 0, 7, 9, 10, 9);
    private static final VoxelShape RIGID = VoxelShapes.combineAndSimplify(
        VoxelShapes.fullCube(), Block.createCuboidShape(2, 0, 2, 14, 16, 14), BooleanBiFunction.ONLY_FIRST
    );
    // WallBlock's five TALL_* probes, in post / north / east / south / west order.
    private static final VoxelShape[] WALL_PROBES = {
        Block.createCuboidShape(7, 0, 7, 9, 16, 9),
        Block.createCuboidShape(7, 0, 0, 9, 16, 9),
        Block.createCuboidShape(7, 0, 7, 16, 16, 9),
        Block.createCuboidShape(7, 0, 7, 9, 16, 16),
        Block.createCuboidShape(0, 0, 7, 9, 16, 9)
    };

    private enum Flag {
        isSolidBlock,
        hasBlockEntity,
        isAir,
        emitsRedstonePower,
        hasComparatorOutput,
        hasRandomTicks,
        isFallingBlock,
        isWaterloggable,
        isWaterlogged,
        blocksMovement,
        isSolid,
        isReplaceable,
        isLiquid;

        int bitIf(boolean value) {
            return value ? 1 << ordinal() : 0;
        }
    }

    /** Rows shared by all blocks: a row's ID is its index in the written table. */
    private static final class Table {
        private final Map<List<?>, Integer> ids = new LinkedHashMap<>();

        int id(List<?> row) {
            Integer id = ids.putIfAbsent(row, ids.size());
            return id == null ? ids.size() - 1 : id;
        }

        void write(BufferedWriter writer, String name) throws IOException {
            String separator = "  \"" + name + "\": [\n    ";
            for (List<?> row : ids.keySet()) {
                writer.write(separator + GSON.toJson(row));
                separator = ",\n    ";
            }
            writer.write("\n  ],\n");
        }
    }

    @Override
    public void onInitializeServer() {
        try {
            if (!FabricLoader.getInstance().isDevelopmentEnvironment()) {
                throw new IllegalStateException("Run the extractor using Loom's runServer task (named Minecraft)");
            }
            dump(Path.of(System.getProperty("gtmc.gamedata.output")).toAbsolutePath());
        } catch (IOException | ReflectiveOperationException | RuntimeException e) {
            LOGGER.error("Game data dump failed", e);
            System.exit(1);
        }
        // This entrypoint runs after vanilla bootstrap, before loading a world or accepting connections.
        System.exit(0);
    }

    private static void dump(Path output) throws IOException, ReflectiveOperationException {
        List<Method> hooks = baseHooks();
        var voxels = VoxelShape.class.getDeclaredField("voxels");
        voxels.setAccessible(true);
        var points = VoxelShape.class.getDeclaredMethod("getPointPositions", Direction.Axis.class);
        points.setAccessible(true);
        var overridesByClass = new HashMap<Class<?>, Map<String, String>>();
        var blocks = new TreeMap<String, Block>();
        Registries.BLOCK.forEach(block -> blocks.put(Registries.BLOCK.getId(block).toString(), block));

        Files.createDirectories(output.getParent());
        Path temp = Files.createTempFile(output.getParent(), "materials-", ".tmp");
        int stateCount = 0;
        try {
            var pack = new VanillaDataPackProvider().getResourcePack();
            var loot = new TreeMap<String, JsonObject>();
            try (var resources = new LifecycledResourceManagerImpl(ResourceType.SERVER_DATA, List.of(pack));
                 BufferedWriter writer = Files.newBufferedWriter(temp)) {
                bindItemTags(resources);
                var finder = ResourceFinder.json("loot_tables");
                for (Block block : blocks.values()) {
                    Identifier id = block.getLootTableId();
                    if (id.equals(LootTables.EMPTY) || loot.containsKey(id.toString())) continue;
                    try (var reader = resources.openAsReader(finder.toResourcePath(id))) {
                        JsonObject table = JsonParser.parseReader(reader).getAsJsonObject();
                        table.remove("type");
                        table.remove("random_sequence");
                        validateLoot(table, "table", id);
                        loot.put(id.toString(), table);
                    }
                }
                writer.write("{\n");
                writer.write("  \"minecraftVersion\": " + GSON.toJson(SharedConstants.getGameVersion().getName()) + ",\n");
                writer.write("  \"directions\": " + GSON.toJson(Arrays.stream(DIRECTIONS).map(Direction::asString).toList()) + ",\n");
                writer.write("  \"flags\": " + GSON.toJson(Arrays.stream(Flag.values()).map(Flag::name).toList()) + ",\n");
                writer.write("  \"paletteFields\": " + GSON.toJson(PALETTE_FIELDS) + ",\n");
                writer.write("  \"blockTags\": " + GSON.toJson(blockTags(resources)) + ",\n");
                writer.write("  \"itemMaxCounts\": " + GSON.toJson(itemMaxCounts()) + ",\n");
                writer.write("  \"specialDispenseItems\": " + GSON.toJson(specialDispenseItems()) + ",\n");
                writer.write("  \"fireproofItems\": " + GSON.toJson(fireproofItems()) + ",\n");
                writer.write("  \"fuelTimes\": " + GSON.toJson(fuelTimes()) + ",\n");
                writer.write("  \"compostChances\": " + GSON.toJson(compostChances()) + ",\n");
                writer.write("  \"cookingRecipes\": " + GSON.toJson(cookingRecipes(resources)) + ",\n");
                var collisions = new Table();
                var materials = new Table();
                var blockLines = new ArrayList<String>();
                for (var entry : blocks.entrySet()) {
                    Block block = entry.getValue();
                    Class<?> type = block.getClass();
                    Map<String, String> overrides = overridesByClass.get(type);
                    if (overrides == null) {
                        overrides = overrides(type, hooks);
                        overridesByClass.put(type, overrides);
                    }
                    BlockData data = collect(block, overrides, materials, collisions, voxels, points);
                    blockLines.add("    " + GSON.toJson(entry.getKey()) + ": " + GSON.toJson(data));
                    stateCount += data.states().length;
                }
                collisions.write(writer, "collisions");
                materials.write(writer, "materials");
                writer.write("  \"blocks\": {\n" + String.join(",\n", blockLines) + "\n  }\n}\n");
            }
            try (BufferedWriter writer = Files.newBufferedWriter(output.resolveSibling("loot-1.20.1.json"))) {
                GSON.toJson(loot, writer);
                writer.newLine();
            }
            Files.move(temp, output, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(temp);
        }
        LOGGER.info("Wrote {} blocks and {} states to {}", blocks.size(), stateCount, output);
    }

    private static void validateLoot(JsonElement element, String kind, Identifier id) {
        validateLoot(element, kind, kind, id);
    }

    private static void validateLoot(JsonElement element, String kind, String variantHint, Identifier id) {
        if (kind.equals("count") && isNumber(element)) return;
        JsonObject node = element.getAsJsonObject();
        String variant = switch (kind) {
            case "entry", "count" -> node.get("type").getAsString();
            case "condition", "function" -> node.get(kind).getAsString();
            default -> variantHint;
        };
        List<String> keys = switch (kind + "/" + variant) {
            case "table/table" -> List.of("pools", "functions");
            case "pool/pool" -> List.of("rolls", "bonus_rolls", "entries", "functions", "conditions");
            case "entry/minecraft:item" -> List.of("type", "name", "functions", "conditions");
            case "entry/minecraft:alternatives" -> List.of("type", "children", "conditions");
            case "entry/minecraft:dynamic" -> List.of("type", "name", "conditions");
            case "condition/minecraft:any_of" -> List.of("condition", "terms");
            case "condition/minecraft:inverted" -> List.of("condition", "term");
            case "condition/minecraft:block_state_property" -> List.of("condition", "block", "properties");
            case "condition/minecraft:entity_properties" -> List.of("condition", "entity", "predicate");
            case "condition/minecraft:location_check" -> List.of("condition", "offsetY", "predicate");
            case "condition/minecraft:match_tool" -> List.of("condition", "predicate");
            case "condition/minecraft:random_chance" -> List.of("condition", "chance");
            case "condition/minecraft:survives_explosion" -> List.of("condition");
            case "condition/minecraft:table_bonus" -> List.of("condition", "chances", "enchantment");
            case "function/minecraft:apply_bonus" -> switch (node.get("formula").getAsString()) {
                case "minecraft:ore_drops" -> List.of("function", "conditions", "enchantment", "formula");
                case "minecraft:uniform_bonus_count", "minecraft:binomial_with_bonus_count" ->
                    List.of("function", "conditions", "enchantment", "formula", "parameters");
                default -> throw new IllegalStateException(id + ": unsupported loot formula " + node.get("formula"));
            };
            case "function/minecraft:copy_name" -> List.of("function", "conditions", "source");
            case "function/minecraft:copy_nbt" -> List.of("function", "conditions", "ops", "source");
            case "function/minecraft:copy_state" -> List.of("function", "conditions", "block", "properties");
            case "function/minecraft:explosion_decay" -> List.of("function", "conditions");
            case "function/minecraft:limit_count" -> List.of("function", "conditions", "limit");
            case "function/minecraft:set_contents" -> List.of("function", "conditions", "type", "entries");
            case "function/minecraft:set_count" -> List.of("function", "conditions", "count", "add");
            case "count/minecraft:uniform" -> List.of("type", "min", "max");
            case "limit/limit" -> List.of("min", "max");
            case "count/minecraft:binomial" -> List.of("type", "n", "p");
            case "emptyPredicate/emptyPredicate" -> List.of();
            case "locationPredicate/locationPredicate" -> List.of("block");
            case "locationBlock/locationBlock" -> List.of("blocks", "state");
            case "parameters/minecraft:uniform_bonus_count" -> List.of("bonusMultiplier");
            case "parameters/minecraft:binomial_with_bonus_count" -> List.of("extra", "probability");
            default -> throw new IllegalStateException(id + ": unsupported loot " + kind + " " + variant);
        };
        for (var entry : node.entrySet()) {
            String key = entry.getKey();
            JsonElement value = entry.getValue();
            if (!keys.contains(key)) throw new IllegalStateException(id + ": unsupported loot key " + variant + "." + key);
            switch (key) {
                case "pools" -> value.getAsJsonArray().forEach(child -> validateLoot(child, "pool", id));
                case "entries", "children" -> value.getAsJsonArray().forEach(child -> validateLoot(child, "entry", id));
                case "conditions", "terms" -> value.getAsJsonArray().forEach(child -> validateLoot(child, "condition", id));
                case "functions" -> value.getAsJsonArray().forEach(child -> validateLoot(child, "function", id));
                case "term" -> validateLoot(value, "condition", id);
                case "count", "limit" -> validateLoot(value, key, id);
                case "predicate" -> {
                    if (variant.equals("minecraft:entity_properties")) validateLoot(value, "emptyPredicate", id);
                    if (variant.equals("minecraft:location_check")) validateLoot(value, "locationPredicate", id);
                }
                case "block" -> {
                    if (kind.equals("locationPredicate")) validateLoot(value, "locationBlock", id);
                }
                case "entity" -> {
                    if (!value.getAsString().equals("this")) throw new IllegalStateException(id + ": unsupported loot entity " + value);
                }
                case "parameters" -> validateLoot(value, "parameters", node.get("formula").getAsString(), id);
                case "rolls", "bonus_rolls", "min", "max", "n", "p" -> {
                    if (!isNumber(value)) throw new IllegalStateException(id + ": expected a numeric loot " + key);
                }
            }
        }
    }

    private static boolean isNumber(JsonElement value) {
        return value.isJsonPrimitive() && value.getAsJsonPrimitive().isNumber();
    }

    private static Map<String, Integer> itemMaxCounts() {
        // Items.java populates the registry; getMaxCount includes the defaults set by item constructors.
        var result = new TreeMap<String, Integer>();
        Registries.ITEM.forEach(item -> result.put(Registries.ITEM.getId(item).toString(), item.getMaxCount()));
        return result;
    }

    private static List<String> specialDispenseItems() throws ReflectiveOperationException {
        var field = DispenserBlock.class.getDeclaredField("BEHAVIORS");
        field.setAccessible(true);
        var registered = (Map<?, ?>) field.get(null);
        return registered.keySet().stream().map(Item.class::cast)
            .map(Registries.ITEM::getId).map(Identifier::toString).sorted().toList();
    }

    private static List<String> fireproofItems() {
        return Registries.ITEM.stream().filter(Item::isFireproof)
            .map(Registries.ITEM::getId).map(Identifier::toString).sorted().toList();
    }

    private static Map<String, List<String>> blockTags(ResourceManager resources) {
        var tags = new TagGroupLoader<Block>(Registries.BLOCK::getOrEmpty, "tags/blocks").load(resources);
        var result = new TreeMap<String, List<String>>();
        for (var tag : List.of(BlockTags.FENCES, BlockTags.WOODEN_FENCES, BlockTags.WALLS,
                               BlockTags.WALL_POST_OVERRIDE, BlockTags.LOGS, BlockTags.SHULKER_BOXES,
                               BlockTags.DIRT, BlockTags.REPLACEABLE_BY_TREES, BlockTags.FLOWERS,
                               BlockTags.LEAVES, BlockTags.SAPLINGS, BlockTags.FALL_DAMAGE_RESETTING,
                               BlockTags.SNOW, BlockTags.SOUL_FIRE_BASE_BLOCKS, BlockTags.FIRE)) {
            Identifier id = tag.id();
            result.put(id.toString(), tags.get(id).stream().map(Registries.BLOCK::getId).map(Identifier::toString).sorted().toList());
        }
        return result;
    }

    private static void bindItemTags(ResourceManager resources) {
        var tags = new TagGroupLoader<RegistryEntry<Item>>(
            id -> Registries.ITEM.getEntry(RegistryKey.of(RegistryKeys.ITEM, id)), "tags/items"
        ).load(resources);
        var entries = new HashMap<TagKey<Item>, List<RegistryEntry<Item>>>();
        tags.forEach((id, items) -> entries.put(TagKey.of(RegistryKeys.ITEM, id), List.copyOf(items)));
        Registries.ITEM.populateTags(entries);
    }

    private static Map<String, Integer> fuelTimes() {
        var result = new TreeMap<String, Integer>();
        AbstractFurnaceBlockEntity.createFuelTimeMap().forEach(
            (item, ticks) -> result.put(Registries.ITEM.getId(item).toString(), ticks)
        );
        return result;
    }

    private static Map<String, Double> compostChances() {
        var result = new TreeMap<String, Double>();
        for (var entry : ComposterBlock.ITEM_TO_LEVEL_INCREASE_CHANCE.object2FloatEntrySet()) {
            result.put(Registries.ITEM.getId(entry.getKey().asItem()).toString(), (double) entry.getFloatValue());
        }
        return result;
    }

    private static Map<String, Map<String, CookingRecipe>> cookingRecipes(ResourceManager resources) throws IOException {
        var serializers = Map.of(
            "smelting", RecipeSerializer.SMELTING,
            "smoking", RecipeSerializer.SMOKING,
            "blasting", RecipeSerializer.BLASTING
        );
        var result = new TreeMap<String, Map<String, CookingRecipe>>();
        serializers.keySet().forEach(type -> result.put(type, new TreeMap<>()));
        var finder = ResourceFinder.json("recipes");
        for (var entry : finder.findResources(resources).entrySet()) {
            JsonObject json;
            try (var reader = entry.getValue().getReader()) {
                json = JsonParser.parseReader(reader).getAsJsonObject();
            }
            Identifier type = new Identifier(json.get("type").getAsString());
            if (!type.getNamespace().equals("minecraft")) continue;
            var serializer = serializers.get(type.getPath());
            if (serializer == null) continue;

            Identifier id = finder.toResourceId(entry.getKey());
            AbstractCookingRecipe recipe = serializer.read(id, json);
            var output = recipe.getOutput(DynamicRegistryManager.EMPTY).getItem();
            var data = new CookingRecipe(Registries.ITEM.getId(output).toString(), recipe.getCookTime());
            var byInput = result.get(type.getPath());
            var inputs = new HashSet<Item>();
            for (var stack : recipe.getIngredients().get(0).getMatchingStacks()) {
                if (!inputs.add(stack.getItem())) continue;
                String input = Registries.ITEM.getId(stack.getItem()).toString();
                if (byInput.putIfAbsent(input, data) != null) {
                    throw new IllegalStateException("Multiple " + type + " recipes for " + input + ": " + id);
                }
            }
        }
        return result;
    }

    private record CookingRecipe(String result, int cookTime) {}

    private static BlockData collect(
        Block block, Map<String, String> overrides, Table materials, Table collisions, Field voxels, Method points
    ) throws ReflectiveOperationException {
        var manager = block.getStateManager();
        var properties = new LinkedHashMap<String, List<String>>();
        for (Property<?> property : manager.getProperties()) {
            properties.put(property.getName(), values(property));
        }

        // Vanilla assigns IDs by walking each block's state manager in its existing order.
        var states = manager.getStates();
        int firstStateId = Block.STATE_IDS.getRawId(states.get(0));
        int defaultState = Block.STATE_IDS.getRawId(block.getDefaultState()) - firstStateId;
        var palette = new ArrayList<Integer>();
        int[] indices = new int[states.size()];
        for (int i = 0; i < indices.length; i++) {
            var state = states.get(i);
            int material = materials.id(predicates(state, collisions, voxels, points));
            int index = palette.indexOf(material);
            if (index < 0) {
                index = palette.size();
                palette.add(material);
            }
            indices[i] = index;
        }
        Identifier lootTable = block.getLootTableId();
        return new BlockData(firstStateId, defaultState, properties, palette, indices, overrides,
            block.getSlipperiness(), block.getVelocityMultiplier(), block.getBlastResistance(),
            lootTable.equals(LootTables.EMPTY) ? null : lootTable.toString());
    }

    private static <T extends Comparable<T>> List<String> values(Property<T> property) {
        return property.getValues().stream().map(property::name).toList();
    }

    private static List<Object> predicates(BlockState state, Table collisions, Field voxels, Method points)
        throws ReflectiveOperationException {
        var view = EmptyBlockView.INSTANCE;
        var pos = BlockPos.ORIGIN;
        Block block = state.getBlock();
        int flags = Flag.isSolidBlock.bitIf(state.isSolidBlock(view, pos))
            | Flag.hasBlockEntity.bitIf(state.hasBlockEntity())
            | Flag.isAir.bitIf(state.isAir())
            | Flag.emitsRedstonePower.bitIf(state.emitsRedstonePower())
            | Flag.hasComparatorOutput.bitIf(state.hasComparatorOutput())
            | Flag.hasRandomTicks.bitIf(block.hasRandomTicks(state))
            | Flag.isFallingBlock.bitIf(block instanceof FallingBlock)
            | Flag.isWaterloggable.bitIf(block instanceof Waterloggable)
            | Flag.isWaterlogged.bitIf(state.contains(Properties.WATERLOGGED) && state.get(Properties.WATERLOGGED))
            | Flag.blocksMovement.bitIf(state.blocksMovement())
            | Flag.isSolid.bitIf(state.isSolid())
            | Flag.isReplaceable.bitIf(state.isReplaceable())
            | Flag.isLiquid.bitIf(state.isLiquid());

        int full = 0;
        int center = 0;
        int rigid = 0;
        int collisionFull = 0;
        int collisionCenter = 0;
        int collisionRigid = 0;
        VoxelShape collision = state.getCollisionShape(view, pos);
        for (int i = 0; i < DIRECTIONS.length; i++) {
            Direction direction = DIRECTIONS[i];
            int bit = 1 << i;
            if (state.isSideSolidFullSquare(view, pos, direction)) full |= bit;
            if (state.isSideSolid(view, pos, direction, SideShapeType.CENTER)) center |= bit;
            if (state.isSideSolid(view, pos, direction, SideShapeType.RIGID)) rigid |= bit;
            VoxelShape face = collision.getFace(direction);
            if (Block.isShapeFullCube(face)) collisionFull |= bit;
            if (!VoxelShapes.matchesAnywhere(face, CENTER, BooleanBiFunction.ONLY_SECOND)) collisionCenter |= bit;
            if (!VoxelShapes.matchesAnywhere(face, RIGID, BooleanBiFunction.ONLY_SECOND)) collisionRigid |= bit;
        }
        int wallCoverage = 0;
        VoxelShape bottom = collision.getFace(Direction.DOWN);
        for (int i = 0; i < WALL_PROBES.length; i++) {
            if (!VoxelShapes.matchesAnywhere(WALL_PROBES[i], bottom, BooleanBiFunction.ONLY_FIRST)) wallCoverage |= 1 << i;
        }
        var boxes = collisionCells(state.getCollisionShape(view, pos, ShapeContext.absent()), voxels, points);
        var fluidState = state.getFluidState();
        var fluid = Fluids.WATER.matchesType(fluidState.getFluid())
            ? List.of(fluidState.getLevel(), fluidState.get(FlowableFluid.FALLING))
            : null;
        return Arrays.asList(
            flags, full, center, rigid, state.getPistonBehavior().name(), state.getHardness(view, pos),
            state.getInstrument().asString(), collisionFull, collisionCenter, collisionRigid, wallCoverage, collisions.id(boxes), fluid
        );
    }

    private static List<List<Double>> collisionCells(VoxelShape shape, Field voxels, Method points)
        throws ReflectiveOperationException {
        if (shape.isEmpty()) return List.of();

        // Merging adjacent cells would lose planes vanilla uses when moving from inside a shape.
        var grid = (VoxelSet) voxels.get(shape);
        var px = (DoubleList) points.invoke(shape, Direction.Axis.X);
        var py = (DoubleList) points.invoke(shape, Direction.Axis.Y);
        var pz = (DoubleList) points.invoke(shape, Direction.Axis.Z);
        var boxes = new ArrayList<List<Double>>();
        for (int x = 0; x < grid.getXSize(); x++) {
            for (int y = 0; y < grid.getYSize(); y++) {
                for (int z = 0; z < grid.getZSize(); z++) {
                    if (grid.inBoundsAndContains(x, y, z)) {
                        boxes.add(List.of(px.getDouble(x), py.getDouble(y), pz.getDouble(z),
                            px.getDouble(x + 1), py.getDouble(y + 1), pz.getDouble(z + 1)));
                    }
                }
            }
        }
        return boxes;
    }

    private static List<Method> baseHooks() throws NoSuchMethodException {
        return List.of(
            Block.class.getMethod("getStateForNeighborUpdate", BlockState.class, Direction.class, BlockState.class, WorldAccess.class, BlockPos.class, BlockPos.class),
            Block.class.getMethod("neighborUpdate", BlockState.class, World.class, BlockPos.class, Block.class, BlockPos.class, boolean.class),
            Block.class.getMethod("scheduledTick", BlockState.class, ServerWorld.class, BlockPos.class, Random.class),
            Block.class.getMethod("randomTick", BlockState.class, ServerWorld.class, BlockPos.class, Random.class),
            Block.class.getMethod("onSyncedBlockEvent", BlockState.class, World.class, BlockPos.class, int.class, int.class),
            Block.class.getMethod("onBlockAdded", BlockState.class, World.class, BlockPos.class, BlockState.class, boolean.class),
            Block.class.getMethod("onStateReplaced", BlockState.class, World.class, BlockPos.class, BlockState.class, boolean.class),
            Block.class.getMethod("prepare", BlockState.class, WorldAccess.class, BlockPos.class, int.class, int.class),
            Block.class.getMethod("onUse", BlockState.class, World.class, BlockPos.class, PlayerEntity.class, Hand.class, BlockHitResult.class),
            BlockEntityProvider.class.getMethod("getTicker", World.class, BlockState.class, BlockEntityType.class)
        );
    }

    private static Map<String, String> overrides(Class<?> type, List<Method> hooks) throws NoSuchMethodException {
        var overrides = new LinkedHashMap<String, String>();
        for (Method hook : hooks) {
            Class<?> base = hook.getDeclaringClass();
            if (!base.isAssignableFrom(type)) continue;
            Class<?> owner = type.getMethod(hook.getName(), hook.getParameterTypes()).getDeclaringClass();
            if (owner != base) {
                overrides.put(hook.getName(), owner.getName());
            }
        }
        return overrides;
    }

    private record BlockData(
        int firstStateId,
        int defaultState,
        Map<String, List<String>> properties,
        List<Integer> palette,
        int[] states,
        Map<String, String> overrides,
        float slipperiness,
        float velocityMultiplier,
        float blastResistance,
        String lootTable
    ) {}
}
