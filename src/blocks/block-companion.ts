import {
	Block,
	BlockCustomComponent,
	BlockDynamicPropertiesComponent,
	Dimension,
	DimensionTypes,
	Entity,
	StartupEvent,
	system,
	Vector3,
	world,
} from "@minecraft/server";
import { Vector } from "../math";
import { namespaced } from "../namespace";

const CARDINAL_YAW: Readonly<Record<string, number>> = {
	south: 0,
	west: 90,
	north: 180,
	east: -90,
};

export interface BlockCompanionOptions {
	blockId: string;
	entityId: string;
	componentId: string;
	/** Self-heals missing companions on random ticks. Defaults to `true`. */
	ensureOnRandomTick?: boolean;
	/** Aligns companion yaw to `minecraft:cardinal_direction` (`south: 0, west: 90, north: 180, east: -90`). */
	alignToCardinalDirection?: boolean;
	/** Called when a companion is placed, validated on load, or respawned after death. */
	onReady?: (block: Block, entity: Entity) => void;
}

/**
 * Keeps a self-healing 1-to-1 link between a custom block and a companion entity.
 * Pass any native `BlockCustomComponent` hooks to `register(startup, component)`.
 */
export class BlockCompanion {
	private static readonly VALIDATION_RETRY_DELAY_TICKS = 5;
	private static readonly MAX_VALIDATION_RETRIES = 4;

	readonly blockId: string;
	readonly entityId: string;
	readonly componentId: string;

	private readonly ensureOnRandomTick: boolean;
	private readonly alignToCardinalDirection: boolean;
	private readonly onReady?: (block: Block, entity: Entity) => void;

	constructor(options: BlockCompanionOptions) {
		this.blockId = options.blockId;
		this.entityId = options.entityId;
		this.componentId = options.componentId;
		this.ensureOnRandomTick = options.ensureOnRandomTick ?? true;
		this.alignToCardinalDirection = options.alignToCardinalDirection ?? false;
		this.onReady = options.onReady;
	}

	private get ownerKey(): string {
		return namespaced("ownerBlockLocation");
	}

	private get entityIdKey(): string {
		return namespaced("companionEntityId");
	}

	register(
		startupEvent: StartupEvent,
		component: BlockCustomComponent = {},
	): void {
		const merged: BlockCustomComponent = {
			...component,
			onPlace: (event, params): void => {
				const entity = this.ensure(event.block);
				if (entity) this.notifyReady(event.block, entity);
				component.onPlace?.(event, params);
			},
			onBreak: (event, params): void => {
				this.removeAt(event.dimension, event.block.location);
				component.onBreak?.(event, params);
			},
		};

		if (this.ensureOnRandomTick || component.onRandomTick) {
			merged.onRandomTick = (event, params): void => {
				this.ensure(event.block);
				component.onRandomTick?.(event, params);
			};
		}

		startupEvent.blockComponentRegistry.registerCustomComponent(
			this.componentId,
			merged,
		);

		world.afterEvents.worldLoad.subscribe((): void => {
			const onSpawnOrLoad = ({ entity }: { entity: Entity }): void => {
				if (entity.isValid && entity.typeId === this.entityId) {
					this.scheduleValidation(entity);
				}
			};
			world.afterEvents.entitySpawn.subscribe(onSpawnOrLoad);
			world.afterEvents.entityLoad.subscribe(onSpawnOrLoad);
			world.afterEvents.entityDie.subscribe(
				({ deadEntity }) => this.onEntityDie(deadEntity),
				{ entityTypes: [this.entityId] },
			);
			for (const dimType of DimensionTypes.getAll()) {
				for (const entity of world
					.getDimension(dimType.typeId)
					.getEntities({ type: this.entityId })) {
					this.scheduleValidation(entity);
				}
			}
		});
	}

	getEntity(block: Block): Entity | undefined {
		if (!block.isValid || block.typeId !== this.blockId) return undefined;
		const entityId = block
			.getComponent(BlockDynamicPropertiesComponent.componentId)
			?.get(this.entityIdKey) as string | undefined;
		if (!entityId) return undefined;
		const entity = world.getEntity(entityId);
		if (
			!entity?.isValid ||
			entity.typeId !== this.entityId ||
			entity.dimension.id !== block.dimension.id
		) {
			return undefined;
		}
		const owner = entity.getDynamicProperty(this.ownerKey) as
			| Vector3
			| undefined;
		return owner &&
			Vector.distance(
				Vector.apply(owner, Math.floor),
				Vector.apply(block.location, Math.floor),
			) === 0
			? entity
			: undefined;
	}

	ensure(block: Block): Entity | undefined {
		const existing = this.getEntity(block);
		if (existing) return existing;
		if (!block.isValid || block.typeId !== this.blockId) return undefined;
		const props = block.getComponent(
			BlockDynamicPropertiesComponent.componentId,
		);
		if (!props) return undefined;

		const location = Vector.apply(block.location, Math.floor);
		const entity = block.dimension.spawnEntity(
			this.entityId,
			block.bottomCenter(),
		);
		entity.setDynamicProperty(this.ownerKey, location);
		props.set(this.entityIdKey, entity.id);
		this.align(block, entity);
		this.removeAt(block.dimension, location, entity.id);
		return entity;
	}

	private align(block: Block, entity: Entity): void {
		if (!block.isValid || !entity.isValid) return;
		const target = block.bottomCenter();
		if (!this.alignToCardinalDirection) {
			entity.teleport(target);
			return;
		}
		const dir = block.permutation.getState("minecraft:cardinal_direction");
		const yaw = dir ? (CARDINAL_YAW[dir] ?? 0) : 0;
		entity.teleport(target, { rotation: { x: 0, y: yaw } });
	}

	private notifyReady(block: Block, entity: Entity): void {
		this.align(block, entity);
		this.onReady?.(block, entity);
	}

	private removeAt(
		dimension: Dimension,
		blockLocation: Vector3,
		keepEntityId?: string,
	): void {
		const loc = Vector.apply(blockLocation, Math.floor);
		if (!dimension.isChunkLoaded(loc)) return;
		const nearby = dimension.getEntities({
			type: this.entityId,
			location: { x: loc.x + 0.5, y: loc.y, z: loc.z + 0.5 },
			maxDistance: 0.75,
		});
		for (const entity of nearby) {
			if (!entity.isValid || entity.id === keepEntityId) continue;
			const owner = entity.getDynamicProperty(this.ownerKey) as
				| Vector3
				| undefined;
			if (!owner || Vector.distance(Vector.apply(owner, Math.floor), loc) === 0)
				entity.remove();
		}
	}

	private validate(entity: Entity): void {
		if (!entity.isValid || entity.typeId !== this.entityId) return;
		const owner = entity.getDynamicProperty(this.ownerKey) as
			| Vector3
			| undefined;
		const { min, max } = entity.dimension.heightRange;
		if (!owner || owner.y < min || owner.y >= max) {
			entity.remove();
			return;
		}
		if (!entity.dimension.isChunkLoaded(owner)) return;
		const block = entity.dimension.getBlock(owner);
		if (!block?.isValid) return;
		if (block.typeId !== this.blockId) {
			entity.remove();
			return;
		}
		const storedId = block
			.getComponent(BlockDynamicPropertiesComponent.componentId)
			?.get(this.entityIdKey) as string | undefined;
		if (storedId !== entity.id) {
			entity.remove();
			const replacement = this.ensure(block);
			if (replacement) this.notifyReady(block, replacement);
			return;
		}
		this.notifyReady(block, entity);
	}

	private scheduleValidation(
		entity: Entity,
		retries = BlockCompanion.MAX_VALIDATION_RETRIES,
	): void {
		const run = (): void => {
			if (!entity.isValid) return;
			const owner = entity.getDynamicProperty(this.ownerKey) as
				| Vector3
				| undefined;
			if (owner && !entity.dimension.isChunkLoaded(owner) && retries > 0) {
				retries--;
				system.runTimeout(run, BlockCompanion.VALIDATION_RETRY_DELAY_TICKS);
				return;
			}
			this.validate(entity);
		};
		// Defer 1 tick so dynamic properties and the owning block finish initializing.
		system.run(run);
	}

	private onEntityDie(deadEntity: Entity): void {
		if (!deadEntity.isValid) return;
		const dimension = deadEntity.dimension;
		const owner = deadEntity.getDynamicProperty(this.ownerKey) as
			| Vector3
			| undefined;
		deadEntity.remove();
		if (!owner) return;
		system.run((): void => {
			if (!dimension.isChunkLoaded(owner)) return;
			const block = dimension.getBlock(owner);
			if (block?.isValid && block.typeId === this.blockId) {
				const respawned = this.ensure(block);
				if (respawned) this.notifyReady(block, respawned);
			}
		});
	}
}
