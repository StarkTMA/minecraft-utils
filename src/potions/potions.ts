import {
	type Dimension,
	type Entity,
	MolangVariableMap,
	type RGBA,
	type StartupEvent,
	system,
	type Vector3,
	world,
} from "@minecraft/server";
import type { Effect, EffectObject } from "../custom-effects";
import { hexToRgba } from "../math";
import { namespaced } from "../namespace";

const EXCLUDED = ["minecraft:item", "minecraft:arrow", "minecraft:xp_orb"];

function readNumber(entity: Entity, name: string): number {
	return entity.getProperty(namespaced(name)) as number;
}

function emitParticle(
	dimension: Dimension,
	particle: string,
	location: Vector3,
	color: string,
	floats: readonly [string, number][],
): void {
	const variables = new MolangVariableMap();
	variables.setColorRGBA("color", hexToRgba(color) as RGBA);
	for (const [name, value] of floats) variables.setFloat(name, value);
	dimension.spawnParticle(particle, location, variables);
}

function spawnCloud(
	dimension: Dimension,
	location: Vector3,
	color: string,
	effect: EffectObject,
	startRadius: number,
	startLifetime: number,
	handler: Effect,
): void {
	let radius = startRadius;
	let lifetime = startLifetime;
	let age = 0;
	const cooldown = new Set<string>();

	const handle = system.runInterval(() => {
		age++;
		const currentRadius = radius * (1 - age / lifetime);
		if (currentRadius <= 0 || !dimension.isChunkLoaded(location)) {
			system.clearRun(handle);
			return;
		}
		emitParticle(
			dimension,
			"minecraft:mobspell_lingering",
			location,
			color,
			[
				["cloud_lifetime", lifetime / 20],
				["cloud_radius", currentRadius],
				["particle_multiplier", currentRadius / startRadius],
			],
		);
		if (age < 20) return;

		for (const entity of dimension.getEntities({
			location,
			maxDistance: currentRadius + 1,
			excludeTypes: EXCLUDED,
		})) {
			if (cooldown.has(entity.id)) continue;
			handler.add(entity, effect);
			radius = Math.max(0, radius - 0.5);
			lifetime = Math.max(1, lifetime - 100);
			cooldown.add(entity.id);
			system.runTimeout(() => cooldown.delete(entity.id), 60);
		}
	}, 1);
}

export class Potions {
	private readonly byId = new Map<string, Effect>();
	private readonly byIndex: Effect[] = [];

	add(...effects: Effect[]): this {
		for (const effect of effects) {
			this.byId.set(effect.id, effect);
			this.byIndex.push(effect);
		}
		return this;
	}

	register(startup: StartupEvent, effects?: Iterable<Effect>): void {
		if (effects) this.add(...effects);

		const map = this.byId;
		startup.itemComponentRegistry.registerCustomComponent(
			namespaced("potion_effect"),
			{
				onConsume(event, { params }) {
					const effect = params as EffectObject;
					map.get(effect.id)?.add(event.source, effect);
				},
			},
		);
		world.afterEvents.worldLoad.subscribe(() => {
			world.afterEvents.projectileHitBlock.subscribe((event) =>
				this.onHit(event.projectile),
			);
			world.afterEvents.projectileHitEntity.subscribe((event) =>
				this.onHit(event.projectile),
			);
		});
	}

	splash(
		dimension: Dimension,
		location: Vector3,
		effect: EffectObject,
		range: number,
		color?: string,
	): void {
		const handler = this.byId.get(effect.id);
		emitParticle(
			dimension,
			"minecraft:splash_spell_emitter",
			location,
			color ?? handler?.color ?? "#ffffff",
			[
				["splash_range", range],
				["splash_power", 1],
			],
		);
		if (!handler) return;
		for (const entity of dimension.getEntities({
			location,
			maxDistance: range,
			excludeTypes: EXCLUDED,
		})) {
			handler.add(entity, effect);
		}
	}

	private onHit(projectile: Entity): void {
		if (
			!projectile.isValid ||
			projectile.typeId !== namespaced("potion_projectile")
		) {
			return;
		}
		const handler = this.byIndex[readNumber(projectile, "effect_id")];
		if (!handler) return;

		const type = readNumber(projectile, "type");
		const color = handler.color ?? "#ffffff";
		const { dimension } = projectile;
		const location = {
			...projectile.location,
			y: projectile.location.y + 0.1,
		};
		const effect: EffectObject = {
			id: handler.id,
			amplifier: readNumber(projectile, "amplifier"),
			duration: readNumber(projectile, "duration"),
		};

		if (type === 1) {
			const range = readNumber(projectile, "splash_range");
			projectile.remove();
			this.splash(dimension, location, effect, range, color);
		} else if (type === 2) {
			const radius = readNumber(projectile, "lingering_radius");
			const lifetime = readNumber(projectile, "lingering_lifetime");
			projectile.remove();
			spawnCloud(
				dimension,
				location,
				color,
				effect,
				radius,
				lifetime,
				handler,
			);
		}
	}
}

export const potions = new Potions();
