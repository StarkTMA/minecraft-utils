import {
	type Dimension,
	Entity,
	EntityHealthComponent,
	EntityItemComponent,
	MolangVariableMap,
	RGBA,
	type StartupEvent,
	system,
	type Vector3,
	world,
} from "@minecraft/server";
import { hexToRgba } from "../math";
import { getNamespace } from "../namespace";
import { registerEffectCommand } from "./effect-command";
import { EffectDatabase } from "./effect-database";
import { Effect, EffectConfig, EffectMessage, EffectObject } from "./types";

export const DEFAULT_EXCLUDED_TYPES = [
	"minecraft:item",
	"minecraft:arrow",
	"minecraft:xp_orb",
];
function eventNamespace(): string {
	return `${getNamespace()}_effects`;
}
const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

export class CustomEffects {
	private static instance: CustomEffects;
	private configs = new Map<string, EffectConfig>();
	private tracked = new Map<string, Entity>();
	private databases = new Map<string, EffectDatabase>();
	private beforeAddEvents: ((
		entity: Entity,
		effect: EffectObject,
	) => boolean | void)[] = [];
	private afterAddEvents: ((entity: Entity, effect: EffectObject) => void)[] =
		[];
	private started = false;
	private commandRegistered = false;
	private readonly origin = Math.random().toString(36).slice(2);

	static getInstance(): CustomEffects {
		return (CustomEffects.instance ??= new CustomEffects());
	}

	private constructor() {}

	registerEffect(config: EffectConfig): Effect {
		const id = config.id;
		this.configs.set(id, config);
		return {
			id,
			color: config.color,
			add: (entity, effect) => this.addEffect(entity, { id, ...effect }),
			remove: (entity) => this.removeEffect(entity, id),
			has: (entity) => this.hasEffect(entity, id),
		};
	}

	beforeAdd(
		event: (entity: Entity, effect: EffectObject) => boolean | void,
	): void {
		this.beforeAddEvents.push(event);
	}

	afterAdd(event: (entity: Entity, effect: EffectObject) => void): void {
		this.afterAddEvents.push(event);
	}

	addEffect(
		entity: Entity,
		{ id, amplifier, duration, hideParticles }: EffectObject,
	): void {
		const effect = { id, amplifier, duration, hideParticles };
		const config = this.configs.get(effect.id);
		if (!config) {
			this.send("add", { entity: entity.id, effect });
			return;
		}
		if (
			(config.excludedTypes ?? DEFAULT_EXCLUDED_TYPES).includes(
				entity.typeId,
			)
		)
			return;
		const health = entity.getComponent(EntityHealthComponent.componentId);
		if (health?.currentValue === 0) return;
		if (this.isPrevented(entity, effect.id)) return;
		if (
			this.beforeAddEvents.some(
				(event) => event(entity, effect) === false,
			)
		)
			return;
		const db = this.database(entity);
		const existing = db.getObject(effect.id);
		const stronger =
			!existing ||
			effect.amplifier > existing.amplifier ||
			(effect.amplifier === existing.amplifier &&
				effect.duration > existing.duration);

		this.tracked.set(entity.id, entity);
		if (stronger) {
			db.updateObject(effect);
			db.forceSave();
			config.onAdd?.(entity, effect);
			if (!existing) this.playSound(entity, config.sounds?.start);
			for (const event of this.afterAddEvents) event(entity, effect);
		}
	}

	addEffectInRadius(
		dimension: Dimension,
		location: Vector3,
		radius: number,
		effect: EffectObject,
	): void {
		for (const entity of this.getTargetsInRadius(
			dimension,
			location,
			radius,
		)) {
			this.addEffect(entity, effect);
		}
	}

	getTargetsInRadius(
		dimension: Dimension,
		location: Vector3,
		radius: number,
	): Entity[] {
		return dimension.getEntities({
			location,
			maxDistance: radius,
			excludeFamilies: ["inanimate"],
			excludeTypes: DEFAULT_EXCLUDED_TYPES,
		});
	}

	removeEffect(entity: Entity, id: string): void {
		const config = this.configs.get(id);
		if (!config) {
			this.send("remove", { entity: entity.id, id });
			return;
		}

		const db = this.database(entity);
		const had = db.hasObject(id);
		db.removeObject(id);
		db.forceSave();
		if (had) this.end(entity, config);
		if (db.getAllObjects().length === 0) this.untrack(entity.id);
	}

	removeAllEffects(entity: Entity): void {
		const effects = this.getEffects(entity);
		if (effects.length === 0) return;

		const db = this.database(entity);
		db.eraseAllObjects();
		db.forceSave();
		this.untrack(entity.id);
		for (const effect of effects)
			this.end(entity, this.configs.get(effect.id));
	}

	extendEffects(entity: Entity, ticks: number, except: string[] = []): void {
		this.extendLocal(entity, ticks, except);
		this.send("extend", {
			entity: entity.id,
			origin: this.origin,
			ticks,
			except,
		});
	}

	hasEffect(entity: Entity, id: string): boolean {
		if (
			!this.databases.has(entity.id) &&
			!EffectDatabase.hasStoredEffects(entity)
		) {
			return false;
		}
		return this.database(entity).hasObject(id);
	}

	getEffects(entity: Entity): EffectObject[] {
		if (
			!this.databases.has(entity.id) &&
			!EffectDatabase.hasStoredEffects(entity)
		) {
			return [];
		}
		return this.database(entity).getAllObjects();
	}

	registerCommand(startup: StartupEvent): void {
		if (this.commandRegistered) return;
		this.commandRegistered = true;
		registerEffectCommand(startup, this, [...this.configs.keys()]);
	}

	start(debug = false): void {
		if (this.started) return;
		this.started = true;
		system.afterEvents.scriptEventReceive.subscribe(
			(event) => this.receive(event.id, event.message),
			{
				namespaces: [eventNamespace()],
			},
		);

		world.afterEvents.entitySpawn.subscribe(({ entity }) =>
			this.track(entity),
		);
		world.afterEvents.entityLoad.subscribe(({ entity }) =>
			this.track(entity),
		);
		world.afterEvents.playerJoin.subscribe(({ playerId }) =>
			this.track(world.getEntity(playerId)),
		);
		world.afterEvents.worldLoad.subscribe(() =>
			world.getAllPlayers().forEach((player) => this.track(player)),
		);
		world.afterEvents.entityDie.subscribe(({ deadEntity }) => {
			this.removeAllEffects(deadEntity);
			this.forget(deadEntity.id);
		});
		world.afterEvents.entityRemove.subscribe(({ removedEntityId }) =>
			this.forget(removedEntityId),
		);
		world.afterEvents.playerLeave.subscribe(({ playerId }) =>
			this.forget(playerId),
		);
		world.beforeEvents.effectAdd.subscribe((event) => {
			const { entity, effectType } = event;
			const id = effectType.includes(":")
				? effectType
				: `minecraft:${effectType}`;
			if (this.isPrevented(entity, id)) event.cancel = true;
		});
		world.afterEvents.itemCompleteUse.subscribe((event) => {
			if (event.itemStack.typeId === "minecraft:milk_bucket")
				this.removeAllEffects(event.source);
		});

		system.runInterval(() => {
			if (debug) this.debug();
			for (const [id, entity] of this.tracked) {
				if (!entity.isValid) {
					this.untrack(id);
					continue;
				}
				this.tick(entity);
			}
		}, 1);
	}

	private tick(entity: Entity): void {
		const db = this.database(entity);
		const effects = db.getAllObjects();

		for (const effect of effects) {
			if (!db.hasObject(effect.id)) continue;
			const config = this.configs.get(effect.id);
			if (system.currentTick % (config?.tickInterval ?? 1) === 0) {
				try {
					config?.onTick?.(entity, effect);
				} catch (error) {
					console.error(
						`Custom effect "${effect.id}" failed:`,
						error,
					);
				}
			}

			const current = db.getObject(effect.id);
			if (!current) continue;

			if (system.currentTick % 40 === 0)
				this.playSound(entity, config?.sounds?.ambient, 0.5);
			if (
				system.currentTick % 20 === 0 &&
				config &&
				!current.hideParticles
			)
				this.spawnParticle(entity, config);

			if (current.duration > 1) {
				db.updateObject({ ...current, duration: current.duration - 1 });
			} else {
				db.removeObject(effect.id);
				db.forceSave();
				this.end(entity, config);
			}
		}

		if (db.getAllObjects().length === 0) this.untrack(entity.id);
	}

	private database(entity: Entity): EffectDatabase {
		let db = this.databases.get(entity.id);
		if (!db) {
			db = new EffectDatabase(entity);
			this.databases.set(entity.id, db);
		}
		return db;
	}

	private track(entity: Entity | undefined): void {
		if (
			!entity?.isValid ||
			entity.hasComponent(EntityItemComponent.componentId)
		)
			return;
		if (
			!this.databases.has(entity.id) &&
			!EffectDatabase.hasStoredEffects(entity)
		)
			return;
		if (this.database(entity).getAllObjects().length > 0) {
			this.tracked.set(entity.id, entity);
		} else {
			this.untrack(entity.id);
		}
	}

	private untrack(id: string): void {
		this.databases.get(id)?.dispose();
		this.databases.delete(id);
		this.tracked.delete(id);
	}

	private forget(entityId: string): void {
		this.untrack(entityId);
		for (const config of this.configs.values())
			config.onForget?.(entityId);
	}

	private isPrevented(entity: Entity, effectId: string): boolean {
		return this.getEffects(entity).some(({ id }) =>
			this.configs.get(id)?.prevents?.includes(effectId),
		);
	}

	private end(entity: Entity, config: EffectConfig | undefined): void {
		this.playSound(entity, config?.sounds?.end);
		config?.onRemove?.(entity);
	}

	private playSound(
		entity: Entity,
		sound: string | undefined,
		volume?: number,
	): void {
		if (!sound) return;
		try {
			entity.dimension.playSound(
				sound,
				entity.location,
				volume === undefined ? undefined : { volume },
			);
		} catch {}
	}

	private spawnParticle(entity: Entity, config: EffectConfig): void {
		const variables = new MolangVariableMap();
		variables.setColorRGBA("color", hexToRgba(config.color) as RGBA);
		try {
			entity.dimension.spawnParticle(
				config.particleType ?? "minecraft:mobspell_emitter",
				{ ...entity.location, y: entity.location.y + 1 },
				variables,
			);
		} catch {}
	}

	private extendLocal(entity: Entity, ticks: number, except: string[]): void {
		if (!this.tracked.has(entity.id)) return;
		const db = this.database(entity);
		for (const effect of db.getAllObjects()) {
			const duration = effect.duration + ticks;
			if (!except.includes(effect.id) && duration > 0) {
				db.updateObject({ ...effect, duration });
			}
		}
	}

	private send(
		action: "add" | "remove" | "extend",
		message: EffectMessage,
	): void {
		system.sendScriptEvent(
			`${eventNamespace()}:${action}`,
			JSON.stringify(message),
		);
	}

	private receive(eventId: string, raw: string): void {
		let message: EffectMessage;
		try {
			message = JSON.parse(raw);
		} catch {
			return;
		}
		const entity = world.getEntity(message.entity);
		if (!entity?.isValid) return;

		const ns = eventNamespace();
		if (eventId === `${ns}:extend`) {
			if (message.origin !== this.origin) {
				this.extendLocal(
					entity,
					message.ticks ?? 0,
					message.except ?? [],
				);
			}
			return;
		}
		if (eventId === `${ns}:add`) {
			if (message.effect && this.configs.has(message.effect.id)) {
				this.addEffect(entity, message.effect);
			}
		} else if (eventId === `${ns}:remove`) {
			if (message.id && this.configs.has(message.id)) {
				this.removeEffect(entity, message.id);
			}
		}
	}

	private debug(): void {
		for (const player of world.getAllPlayers()) {
			const effects = this.getEffects(player).sort(
				(a, b) => b.duration - a.duration,
			);
			if (effects.length === 0) {
				player.onScreenDisplay.setActionBar(
					"§8[§7Effects§8] §7No active effects",
				);
				continue;
			}

			const lines = effects.map((effect) => {
				const seconds = Math.ceil(effect.duration / 20);
				const time =
					seconds > 60
						? `§a${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, "0")}`
						: seconds > 10
							? `§e${seconds}s`
							: `§c${seconds}s`;
				const name = effect.id
					.split("_")
					.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
					.join(" ");
				const amplifier =
					NUMERALS[effect.amplifier] ?? effect.amplifier + 1;
				return `§6${name}§r §7${amplifier}§r §8(${time}§8)§r`;
			});
			player.onScreenDisplay.setActionBar(
				`§8[§bActive Effects§8]§r\n${lines.join("\n")}`,
			);
		}
	}
}

export const customEffects = CustomEffects.getInstance();
