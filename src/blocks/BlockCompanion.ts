import {
	Block,
	BlockDynamicPropertiesComponent,
	Dimension,
	Entity,
	EntityDieAfterEvent,
	EntityLoadAfterEvent,
	EntitySpawnAfterEvent,
	StartupEvent,
	system,
	Vector3,
	world,
} from "@minecraft/server";
import { Vector } from "../math";
import { getNamespace } from "../namespace";

export type CompanionRemovedListener = (entityId: string, entity?: Entity) => void;

export interface BlockCompanionOptions<TState = undefined> {
	blockId: string;
	entityId: string;
	componentId: string;
	onSpawn?: (block: Block, entity: Entity, restoredState?: TState) => void;
	captureState?: (deadEntity: Entity) => TState;
}

function ownerBlockProperty(): string {
	return `${getNamespace()}:ownerBlockLocation`;
}

function blockEntityIdProperty(): string {
	return `${getNamespace()}:companionEntityId`;
}

/**
 * Keeps a 1-to-1 link between a custom block and a companion entity.
 * Breaking the block removes the entity; orphans are cleaned up and killed entities respawn.
 */
export class BlockCompanion<TState = undefined> {
	readonly blockId: string;
	readonly entityId: string;
	readonly componentId: string;

	private readonly onSpawn?: (block: Block, entity: Entity, restoredState?: TState) => void;
	private readonly captureState?: (deadEntity: Entity) => TState;
	private readonly removalListeners = new Set<CompanionRemovedListener>();

	constructor(options: BlockCompanionOptions<TState>) {
		this.blockId = options.blockId;
		this.entityId = options.entityId;
		this.componentId = options.componentId;
		this.onSpawn = options.onSpawn;
		this.captureState = options.captureState;
	}

	register(startupEvent: StartupEvent): void {
		const companion = this;
		startupEvent.blockComponentRegistry.registerCustomComponent(this.componentId, {
			onPlace(event): void {
				companion.ensure(event.block);
			},
			onBreak(event): void {
				companion.removeAt(event.dimension, event.block.location);
			},
		});

		function bindWorldEvents(): void {
			world.afterEvents.entitySpawn.subscribe(companion.onEntitySpawnOrLoad.bind(companion));
			world.afterEvents.entityLoad.subscribe(companion.onEntitySpawnOrLoad.bind(companion));
			world.afterEvents.entityDie.subscribe(companion.onEntityDie.bind(companion), {
				entityTypes: [companion.entityId],
			});
		}
		world.afterEvents.worldLoad.subscribe(bindWorldEvents);
	}

	onRemove(listener: CompanionRemovedListener): void {
		this.removalListeners.add(listener);
	}

	getEntity(block: Block): Entity | undefined {
		if (!block.isValid || block.typeId !== this.blockId) {
			return undefined;
		}
		const dynamicProperties = block.getComponent(BlockDynamicPropertiesComponent.componentId);
		const entityId = dynamicProperties?.get(blockEntityIdProperty()) as string | undefined;
		if (!entityId) {
			return undefined;
		}
		const entity = world.getEntity(entityId);
		if (!entity?.isValid || entity.dimension.id !== block.dimension.id) {
			return undefined;
		}
		const owner = entity.getDynamicProperty(ownerBlockProperty()) as Vector3 | undefined;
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
		if (!entity.isValid) {
			return undefined;
		}
		const owner = entity.getDynamicProperty(ownerBlockProperty()) as Vector3 | undefined;
		if (!owner || !entity.dimension.isChunkLoaded(owner)) {
			return undefined;
		}
		const block = entity.dimension.getBlock(owner);
		if (!block?.isValid || block.typeId !== this.blockId) {
			return undefined;
		}
		return block;
	}

	ensure(block: Block, restoredState?: TState): Entity | undefined {
		const existing = this.getEntity(block);
		if (existing) {
			this.removeAt(block.dimension, block.location, existing.id);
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
		entity.setDynamicProperty(ownerBlockProperty(), blockLocation);
		dynamicProperties.set(blockEntityIdProperty(), entity.id);

		this.removeAt(block.dimension, blockLocation, entity.id);
		if (this.onSpawn) {
			this.onSpawn(block, entity, restoredState);
		}
		return entity;
	}

	removeEntity(entity: Entity): void {
		for (const listener of this.removalListeners) {
			listener(entity.id, entity);
		}
		if (entity.isValid) {
			entity.remove();
		}
	}

	removeAt(dimension: Dimension, blockLocation: Vector3, keepEntityId?: string): void {
		// On block break the block entity may already be gone, so search spatially.
		const floored: Vector3 = {
			x: Math.floor(blockLocation.x),
			y: Math.floor(blockLocation.y),
			z: Math.floor(blockLocation.z),
		};
		const nearbyEntities = dimension.getEntities({
			type: this.entityId,
			location: Vector.add(floored, { x: 0.5, y: 0, z: 0.5 }),
			maxDistance: 0.75,
		});

		for (const entity of nearbyEntities) {
			if (!entity.isValid || entity.id === keepEntityId) {
				continue;
			}
			const owner = entity.getDynamicProperty(ownerBlockProperty()) as Vector3 | undefined;
			const belongsHere =
				!owner ||
				(Math.floor(owner.x) === floored.x &&
					Math.floor(owner.y) === floored.y &&
					Math.floor(owner.z) === floored.z);
			if (belongsHere) {
				this.removeEntity(entity);
			}
		}
	}

	validate(entity: Entity): void {
		if (!entity.isValid || entity.typeId !== this.entityId) {
			return;
		}
		const owner = entity.getDynamicProperty(ownerBlockProperty()) as Vector3 | undefined;
		if (!owner) {
			this.removeEntity(entity);
			return;
		}
		if (!entity.dimension.isChunkLoaded(owner)) {
			return;
		}
		const block = entity.dimension.getBlock(owner);
		if (!block?.isValid) {
			return;
		}
		const dynamicProperties = block.getComponent(BlockDynamicPropertiesComponent.componentId);
		const storedId = dynamicProperties?.get(blockEntityIdProperty()) as string | undefined;
		if (block.typeId !== this.blockId || storedId !== entity.id) {
			this.removeEntity(entity);
		}
	}

	private onEntitySpawnOrLoad(event: EntitySpawnAfterEvent | EntityLoadAfterEvent): void {
		const entity = event.entity;
		if (entity.typeId !== this.entityId) {
			return;
		}
		// Defer 1 tick so dynamic properties and the owning block finish initializing.
		const companion = this;
		function validateNextTick(): void {
			companion.validate(entity);
		}
		system.run(validateNextTick);
	}

	private onEntityDie(event: EntityDieAfterEvent): void {
		const deadEntity = event.deadEntity;
		const dimension = deadEntity.dimension;
		const owner = deadEntity.getDynamicProperty(ownerBlockProperty()) as Vector3 | undefined;
		const preservedState = this.captureState ? this.captureState(deadEntity) : undefined;

		this.removeEntity(deadEntity);
		if (!owner) {
			return;
		}
		const companion = this;
		const blockLocation = owner;
		function respawnNextTick(): void {
			if (!dimension.isChunkLoaded(blockLocation)) {
				return;
			}
			const block = dimension.getBlock(blockLocation);
			if (block?.isValid && block.typeId === companion.blockId) {
				companion.ensure(block, preservedState);
			}
		}
		system.run(respawnNextTick);
	}
}
