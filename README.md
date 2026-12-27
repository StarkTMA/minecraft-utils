# @starktma/minecraft-utils

TypeScript utilities for the Minecraft Bedrock Script API. Each module is its own import path.

| Import path | Contents |
| --- | --- |
| `@starktma/minecraft-utils` | `setNamespace`, `getNamespace` |
| `@starktma/minecraft-utils/math` | `Vector`, `Trigonometry`, `clamp`, `inRange`, `hexToRgba`, `Perlin2D` |
| `@starktma/minecraft-utils/spatial` | `GraphSearch`, `BFSScanner`, `VolumeScanResult`, `AStarPathfinder`, `getBlocksInASphere`, `getBlocksInRadius` |
| `@starktma/minecraft-utils/blocks` | `BlockCompanion` |
| `@starktma/minecraft-utils/helpers` | `StructuresManager`, inventory save/restore, entity-relative positions, grid snapping, `displayActionbar` |
| `@starktma/minecraft-utils/custom-effects` | `CustomEffects`, `customEffects` |
| `@starktma/minecraft-utils/database` | `SimpleDatabase`, `SimpleObject` |
| `@starktma/minecraft-utils/entity-system` | `EntityWrapper`, `PlayerWrapper`, `EntityManager`, `PlayerManager`, `AIGoal`, `AIGoalSystem`, `EventGroup`, `SpatialTracker`, `EntityAttributeDatabase` |
| `@starktma/minecraft-utils/game-state-machine` | `stateMachine`, `mainBranch`, `mainLevel0` |

## Source layout

```
src/
  namespace.ts            namespace configuration
  math/                   vector, trigonometry, numbers, color, perlin-2d
  spatial/                graph-search, bfs-scanner, volume-scan-result, a-star-pathfinder, block-queries
  blocks/                 block-companion
  helpers/                structures-manager, display, entity-relative, grid, inventory
  custom-effects/         custom-effects, effect-database, types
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

## Namespace

Identifiers, database keys and event names are prefixed with a namespace, `starktma` by default. Set yours once, before anything else from the package runs:

```typescript
import { setNamespace } from "@starktma/minecraft-utils";

setNamespace("myproject");
```

## database

`SimpleDatabase<T>` stores objects with an `id` in a dynamic property of the world, or of an entity. `DatabaseManager` handles the JSON serialisation and splits values that exceed the dynamic property size limit.

```typescript
import { Vector3 } from "@minecraft/server";
import { SimpleDatabase, SimpleObject } from "@starktma/minecraft-utils/database";

interface Home extends SimpleObject {
	location: Vector3;
}

class Homes extends SimpleDatabase<Home> {
	private static instance: Homes | undefined;

	private constructor() {
		super("homes");
	}

	static get(): Homes {
		return (Homes.instance ??= new Homes());
	}
}
```

The constructor reads the world, so create the instance after the world has loaded.

## spatial

`GraphSearch` supports breadth-first, depth-first, Dijkstra, and A* search over any graph. You give it how to find a node's neighbours and how to tell nodes apart, and each visit carries its depth, cost, and the visit it came from.

```typescript
import { GraphSearch } from "@starktma/minecraft-utils/spatial";

const search = new GraphSearch<Pipe>(
	(pipe) => pipe.connectedPipes,
	(pipe) => Vector.stringify(pipe.location),
);
for (const visit of search.breadthFirst(start, 512)) {
	visit.node;
	visit.depth;
	GraphSearch.pathTo(visit);
}
```

`BFSScanner` is a low-level flood fill over a bounded block volume, written to avoid allocations, and meant to run inside `system.runJob`.

## game-state-machine

Manages branches, levels and player states for maps and add-ons. It is still under development.

```typescript
import { stateMachine } from "@starktma/minecraft-utils/game-state-machine";

const branch = stateMachine.createBranch("myCustomBranch");
const level1 = branch.addLevel("level1", true);

level1.events.onPlayerJoinLevel((player) => {
	// ...
});
```

- **StateMachine:** branches, levels and player states.
- **Branch:** a pathway holding several levels.
- **Level:** one level with its own lifecycle and events.
- **BranchDatabase, PlayerDatabase:** persistent branch and player data.
