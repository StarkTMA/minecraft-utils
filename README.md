# @starktma/minecraft-utils

TypeScript utilities for the Minecraft Bedrock Script API. Each module is its own import path.

| Import path                                    | Contents                                                                                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@starktma/minecraft-utils`                    | `setNamespace`, `getNamespace`, `namespaced`                                                                                                            |
| `@starktma/minecraft-utils/math`               | `Vector`, `Trigonometry`, `clamp`, `inRange`, `hexToRgba`, `Perlin2D`                                                                                   |
| `@starktma/minecraft-utils/spatial`            | `GraphSearch`, `BFSScanner`, `VolumeScanResult`, `AStarPathfinder`, `getBlocksInASphere`, `getBlocksInRadius`                                           |
| `@starktma/minecraft-utils/blocks`             | `BlockCompanion`                                                                                                                                        |
| `@starktma/minecraft-utils/helpers`            | `ContainerItems`, `StructuresManager`, entity-relative positions, grid snapping, `displayActionbar`, `TickLock`                                         |
| `@starktma/minecraft-utils/custom-effects`     | `CustomEffects`, `customEffects`, `DEFAULT_EXCLUDED_TYPES`                                                                                              |
| `@starktma/minecraft-utils/potions`            | `Potions`, `potions`                                                                                                                                    |
| `@starktma/minecraft-utils/database`           | `SimpleDatabase`, `SimpleObject`                                                                                                                        |
| `@starktma/minecraft-utils/entity-system`      | `EntityWrapper`, `PlayerWrapper`, `EntityManager`, `PlayerManager`, `AIGoal`, `AIGoalSystem`, `EventGroup`, `SpatialTracker`, `EntityAttributeDatabase` |
| `@starktma/minecraft-utils/game-state-machine` | `stateMachine`, `mainBranch`, `mainLevel0`                                                                                                              |

## Modules

### `@starktma/minecraft-utils` (namespace)

Global namespace configuration used to prefix database keys, dynamic properties, script events, and registered commands so multiple add-ons do not collide. Defaults to `starktma`; call `setNamespace` once at startup before anything else from the package runs, and read the active prefix with `getNamespace`.

### `@starktma/minecraft-utils/math`

Stateless math helpers for 2D/3D Bedrock development. Includes `Vector` operations, `Trigonometry` angle/direction conversions, numeric range helpers (`clamp`, `inRange`), `hexToRgba` color conversion, and a seeded `Perlin2D` generator supporting raw noise and fractal Brownian motion (fBm).

### `@starktma/minecraft-utils/spatial`

Generic and voxel-oriented spatial algorithms. `GraphSearch` supports breadth-first, depth-first, Dijkstra, and A\* search over arbitrary graphs with configurable depth/node limits and expansion predicates. `BFSScanner` is a low-allocation flood fill over a bounded block volume designed to run inside `system.runJob`, writing into `VolumeScanResult` (a chunked 16×16×16 bitmask grid that implements `PathfindingGrid` for `AStarPathfinder`). Also exports `getBlocksInASphere` and `getBlocksInRadius` for simple region block queries.

### `@starktma/minecraft-utils/blocks`

Lifecycle management for custom blocks paired with backing entities (requires `@minecraft/server` 2.12+). `BlockCompanion` maintains a self-healing 1-to-1 link between a custom block and a companion entity with optional cardinal-direction yaw alignment and an `onReady` callback. Pass any native `BlockCustomComponent` hooks to `register(startup, component?)` to handle interactions, ticks, redstone, stepping, and more on the same component.

### `@starktma/minecraft-utils/helpers`

Small, mostly stateless Bedrock utility helpers. Includes `StructuresManager` for structure rotation enum mapping and center-offset rotation math, `ContainerItems` for everything to do with items and inventories, `TickLock` for leak-free expiring cooldown maps, `getPositionRelative` / `getRelativeMovementDirection` for entity-facing coordinate math, `snapYawToGrid` / `snapLocationToGrid`, and `displayActionbar`.

`count`, `take`, `takeOne` and `replace` work on any `Container`. `match` is an item ID, or a function such as `(item) => item.hasTag("minecraft:planks")`:

- `count(container, match)` returns how many items match.
- `take(container, match, amount)` takes up to `amount` across stacks and returns how many it took.
- `takeOne(container, match, replacementId?)` takes one and returns it. The replacement, such as an empty bucket, goes in its slot, or elsewhere in the container if the stack has more left. A stack is skipped if its replacement has no room.
- `replace(container, match, replacement)` swaps the first matching stack for `replacement` and returns the old one.
- `giveOrDrop(entity, item)` adds the item to the entity's inventory and drops what doesn't fit.
- `exchangeHeld(player, held, give?, { giveInCreative }?)` uses up one held item and gives `give` in return. Creative players keep theirs, and only get `give` with `giveInCreative`.
- `saveInventory(entity, id, clear?)` saves the inventory, armor and offhand under `id`, and empties them if `clear` is true. `restoreInventory(entity, id)` puts everything back in the same slots and deletes the save. Both briefly place two chests in the world, and return `false` without changing anything if they can't.

### `@starktma/minecraft-utils/custom-effects`

Runtime system for defining and managing custom status effects on entities. `CustomEffects` (exported as the `customEffects` singleton) registers effect definitions with `onAdd`, `onTick`, and `onRemove` hooks, global `beforeAdd` and `afterAdd` event hooks, optional start/ambient/end sounds, and colored particles. Active effects are persisted per entity via `SimpleDatabase`, cleared when drinking a milk bucket, inspectable with an optional actionbar debug HUD, controllable via `customEffects.registerCommand(startup)` (`/<namespace>:custom_effect`), and synchronized across packs through script events under `<namespace>_effects`.

### `@starktma/minecraft-utils/potions`

Standalone delivery runtime for custom drinkable, splash, and lingering potions. `potions.register(startup, effects?)` wires the `<namespace>:potion_effect` item component (matched by `id`) and `<namespace>:potion_projectile` hit handling (matched by entity family: the effect's `id`, then the thrown type; uses `effect.color`), reusing `Effect` and `EffectObject` from `custom-effects`. `splash` and `lingering` are built in, and `potions.onLand(type, land)` adds another thrown type. Also provides `potions.add(...effects)`.

### `@starktma/minecraft-utils/database`

Persistent JSON storage backed by world or entity dynamic properties. `SimpleDatabase<T>` stores records with an `id` (`SimpleObject`), caches them in memory, provides CRUD operations, initializes lazily without writing empty data, and batches writes via `saveThreshold` / `saveInterval` using a one-shot timeout and an auto-unsubscribed shutdown listener. `DatabaseManager` handles serialization and transparently splits payloads that exceed Minecraft's 32,767-character dynamic property limit. Because the constructor reads the world, instantiate subclasses after the world has loaded.

### `@starktma/minecraft-utils/entity-system`

Object-oriented entity and player lifecycle framework. `EntityWrapper` / `PlayerWrapper` wrap Bedrock entities with delegated properties, attribute persistence (`EntityAttributeDatabase`), and lifecycle hooks driven by `EntityManager` / `PlayerManager` and `EventGroup`. Also includes priority-based generator AI (`AIGoal`, `AIGoalSystem`) scheduled with `system.runJob`, and an opt-in grid-bucketed `SpatialTracker` supporting distance, range, and field-of-view queries.

### `@starktma/minecraft-utils/game-state-machine`

Branch, level, and player state orchestration for maps and add-ons (still under development). Exports `stateMachine`, `mainBranch`, and `mainLevel0`, along with internal `Branch` pathways, `Level` lifecycle hooks, player join/leave/respawn/death transitions, and persistent `BranchDatabase` / `PlayerDatabase` storage. Registers a `<namespace>:gamestate` custom command supporting `reset` and `jump_level <level>`.

## Source layout

```
src/
  namespace.ts            namespace configuration
  math/                   vector, trigonometry, numbers, color, perlin-2d
  spatial/                graph-search, bfs-scanner, volume-scan-result, a-star-pathfinder, block-queries
  blocks/                 block-companion
  helpers/                structures-manager, container-items, display, entity-relative, grid, tick-lock
  custom-effects/         custom-effects, effect-command, effect-database, types
  potions/                potions
  database/               database-manager, simple-database, types
  entity-system/          core/ (wrappers, managers, event-group, entity-attribute-database), ai/ (ai-goal, ai-goal-system), spatial-tracker
  game-state-machine/     state-machine, state-machine-events, state-machine-player-manager, branch, level, branch-database, player-database, types
```

Naming conventions (enforced via `npm run lint` / Biome):

- Files and directories: `kebab-case` (use `types.ts` for shared interfaces/enums)
- Classes, interfaces, type aliases, enums, enum members, type parameters: `PascalCase`
- Functions, methods, properties, parameters, variables: `camelCase`
- Constants (`static readonly` class properties and module-level primitives/tables): `UPPER_SNAKE_CASE`

Each module's `index.ts` only re-exports explicitly.
