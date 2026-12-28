import {
	Block,
	BlockCustomComponent,
	BlockDynamicPropertiesComponent,
	Dimension,
	DimensionTypes,
	Entity,
	EntityDieAfterEvent,
	EntityLoadAfterEvent,
	EntitySpawnAfterEvent,
	StartupEvent,
	system,
	Vector3,
	world,
} from "@minecraft/server";
import { getNamespace } from "../namespace";

export interface BlockCompanionOptions {
	blockId: string;
	entityId: string;
	componentId: string;
	/**
	 * Registers `onRandomTick` on the custom block component so blocks self-heal missing
	 * companion entities without requiring extra block JSON components.
	 * Defaults to `true`.
	 */
	ensureOnRandomTick?: boolean;
	/**
	 * Registers `onTick` on the custom block component to ensure the block has a valid
	 * companion entity on scheduled ticks (useful for deterministic intervals or maps with
	 * `randomTickSpeed = 0`).
	 * Enabling this without declaring `"minecraft:tick"` in the block JSON causes a Bedrock content error.
	 * Defaults to `false`.
	 */
	ensureOnTick?: boolean;
}

/**
 * Keeps a self-healing 1-to-1 link between a custom block and a companion entity.
 * Breaking the block removes the entity; companions validate their owning block on spawn, load
 * (with brief retries while chunks finish loading), and world load; blocks self-heal missing
 * companions on random ticks (and optionally on scheduled ticks), and killed entities respawn.
 */
export class BlockCompanion {
	private static readonly VALIDATION_RETRY_DELAY_TICKS = 5;
	private static readonly MAX_VALIDATION_RETRIES = 4;

	readonly blockId: string;
	readonly entityId: string;
	readonly componentId: string;

	private readonly ensureOnRandomTick: boolean;
	private readonly ensureOnTick: boolean;
	private ownerKey = "";
	private entityIdKey = "";

	constructor(options: BlockCompanionOptions) {
		this.blockId = options.blockId;
		this.entityId = options.entityId;
		this.componentId = options.componentId;
		this.ensureOnRandomTick = options.ensureOnRandomTick ?? true;
		this.ensureOnTick = options.ensureOnTick ?? false;
	}

	register(startupEvent: StartupEvent): void {
		const namespace = getNamespace();
		this.ownerKey = `${namespace}:ownerBlockLocation`;
		this.entityIdKey = `${namespace}:companionEntityId`;

		const blockComponent: BlockCustomComponent = {
			onPlace: (event): void => {
				this.ensure(event.block);
			},
			onBreak: (event): void => {
				this.removeAt(event.dimension, event.block.location);
			},
		};
		if (this.ensureOnRandomTick) {
			blockComponent.onRandomTick = (event): void => {
				this.ensure(event.block);
			};
		}
		if (this.ensureOnTick) {
			blockComponent.onTick = (event): void => {
				this.ensure(event.block);
			};
		}
		startupEvent.blockComponentRegistry.registerCustomComponent(this.componentId, blockComponent);

		world.afterEvents.worldLoad.subscribe((): void => {
			const onSpawnOrLoad = this.onEntitySpawnOrLoad.bind(this);
			world.afterEvents.entitySpawn.subscribe(onSpawnOrLoad);
			world.afterEvents.entityLoad.subscribe(onSpawnOrLoad);
			world.afterEvents.entityDie.subscribe(this.onEntityDie.bind(this), {
				entityTypes: [this.entityId],
			});
			this.validateLoadedEntities();
		});
	}

	getEntity(block: Block): Entity | undefined {
		if (!block.isValid || block.typeId !== this.blockId) {
			return undefined;
		}
		const dynamicProperties = block.getComponent(BlockDynamicPropertiesComponent.componentId);
		const entityId = dynamicProperties?.get(this.getEntityIdKey()) as string | undefined;
		if (!entityId) {
			return undefined;
		}
		const entity = world.getEntity(entityId);
		if (
			!entity?.isValid ||
			entity.typeId !== this.entityId ||
			entity.dimension.id !== block.dimension.id
		) {
			return undefined;
		}
		const owner = entity.getDynamicProperty(this.getOwnerKey()) as Vector3 | undefined;
		if (
			!owner ||
			Math.floor(owner.x) !== Math.floor(block.location.x) ||
			Math.floor(owner.y) !== Math.floor(block.location.y) ||
			Math.floor(owner.z) !== Math.floor(block.location.z)
		) {
			return undefined;
		}
		return entity;
	}

	getBlock(entity: Entity): Block | undefined {
		if (!entity.isValid || entity.typeId !== this.entityId) {
			return undefined;
		}
		const owner = entity.getDynamicProperty(this.getOwnerKey()) as Vector3 | undefined;
		if (!owner || !entity.dimension.isChunkLoaded(owner)) {
			return undefined;
		}
		const block = entity.dimension.getBlock(owner);
		if (!block?.isValid || block.typeId !== this.blockId) {
			return undefined;
		}
		return block;
	}

	ensure(block: Block): Entity | undefined {
		const existing = this.getEntity(block);
		if (existing) {
			return existing;
		}
		if (!block.isValid || block.typeId !== this.blockId) {
			return undefined;
		}
		const dynamicProperties = block.getComponent(BlockDynamicPropertiesComponent.componentId);
		if (!dynamicProperties) {
			return undefined;
		}

		const blockLocation: Vector3 = {
			x: Math.floor(block.location.x),
			y: Math.floor(block.location.y),
			z: Math.floor(block.location.z),
		};
		const entity = block.dimension.spawnEntity(this.entityId, block.bottomCenter());
		entity.setDynamicProperty(this.getOwnerKey(), blockLocation);
		dynamicProperties.set(this.getEntityIdKey(), entity.id);

		this.removeAt(block.dimension, blockLocation, entity.id);
		return entity;
	}

	private getOwnerKey(): string {
		if (!this.ownerKey) {
			this.ownerKey = `${getNamespace()}:ownerBlockLocation`;
		}
		return this.ownerKey;
	}

	private getEntityIdKey(): string {
		if (!this.entityIdKey) {
			this.entityIdKey = `${getNamespace()}:companionEntityId`;
		}
		return this.entityIdKey;
	}

	private removeAt(dimension: Dimension, blockLocation: Vector3, keepEntityId?: string): void {
		const flooredX = Math.floor(blockLocation.x);
		const flooredY = Math.floor(blockLocation.y);
		const flooredZ = Math.floor(blockLocation.z);
		if (!dimension.isChunkLoaded({ x: flooredX, y: flooredY, z: flooredZ })) {
			return;
		}
		const nearbyEntities = dimension.getEntities({
			type: this.entityId,
			location: { x: flooredX + 0.5, y: flooredY, z: flooredZ + 0.5 },
			maxDistance: 0.75,
		});

		const ownerKey = this.getOwnerKey();
		for (const entity of nearbyEntities) {
			if (!entity.isValid || entity.id === keepEntityId) {
				continue;
			}
			const owner = entity.getDynamicProperty(ownerKey) as Vector3 | undefined;
			const belongsHere =
				!owner ||
				(Math.floor(owner.x) === flooredX &&
					Math.floor(owner.y) === flooredY &&
					Math.floor(owner.z) === flooredZ);
			if (belongsHere) {
				entity.remove();
			}
		}
	}

	private validateLoadedEntities(): void {
		for (const dimensionType of DimensionTypes.getAll()) {
			const dimension = world.getDimension(dimensionType.typeId);
			for (const entity of dimension.getEntities({ type: this.entityId })) {
				this.scheduleValidation(entity);
			}
		}
	}

	private validate(entity: Entity): void {
		if (!entity.isValid || entity.typeId !== this.entityId) {
			return;
		}
		const owner = entity.getDynamicProperty(this.getOwnerKey()) as Vector3 | undefined;
		const { min, max } = entity.dimension.heightRange;
		if (!owner || owner.y < min || owner.y >= max) {
			entity.remove();
			return;
		}
		if (!entity.dimension.isChunkLoaded(owner)) {
			return;
		}
		const block = entity.dimension.getBlock(owner);
		if (!block?.isValid) {
			return;
		}
		if (block.typeId !== this.blockId) {
			entity.remove();
			return;
		}
		const dynamicProperties = block.getComponent(BlockDynamicPropertiesComponent.componentId);
		const storedId = dynamicProperties?.get(this.getEntityIdKey()) as string | undefined;
		if (storedId !== entity.id) {
			entity.remove();
			this.ensure(block);
		}
	}

	private scheduleValidation(
		entity: Entity,
		retriesRemaining: number = BlockCompanion.MAX_VALIDATION_RETRIES,
	): void {
		const ownerKey = this.getOwnerKey();
		const runValidation = (): void => {
			if (!entity.isValid) {
				return;
			}
			const owner = entity.getDynamicProperty(ownerKey) as Vector3 | undefined;
			if (owner && !entity.dimension.isChunkLoaded(owner) && retriesRemaining > 0) {
				retriesRemaining--;
				system.runTimeout(runValidation, BlockCompanion.VALIDATION_RETRY_DELAY_TICKS);
				return;
			}
			this.validate(entity);
		};
		// Defer 1 tick so dynamic properties and the owning block finish initializing.
		system.run(runValidation);
	}

	private onEntitySpawnOrLoad(event: EntitySpawnAfterEvent | EntityLoadAfterEvent): void {
		const entity = event.entity;
		if (!entity.isValid || entity.typeId !== this.entityId) {
			return;
		}
		this.scheduleValidation(entity);
	}

	private onEntityDie(event: EntityDieAfterEvent): void {
		const deadEntity = event.deadEntity;
		if (!deadEntity.isValid) {
			return;
		}
		const dimension = deadEntity.dimension;
		const owner = deadEntity.getDynamicProperty(this.getOwnerKey()) as Vector3 | undefined;
		deadEntity.remove();
		if (!owner) {
			return;
		}
		system.run((): void => {
			if (!dimension.isChunkLoaded(owner)) {
				return;
			}
			const block = dimension.getBlock(owner);
			if (block?.isValid && block.typeId === this.blockId) {
				this.ensure(block);
			}
		});
	}
}
