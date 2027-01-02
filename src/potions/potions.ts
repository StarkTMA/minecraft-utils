import {
	type Dimension,
	type Entity,
	EntityTypeFamilyComponent,
	MolangVariableMap,
	type RGBA,
	type StartupEvent,
	system,
	type Vector3,
	world,
} from "@minecraft/server";
import {
	customEffects,
	type Effect,
	type EffectConfig,
	type EffectObject,
} from "../custom-effects";
import { hexToRgba } from "../math";
import { namespaced } from "../namespace";

export interface Landing {
	readonly dimension: Dimension;
	readonly location: Vector3;
	readonly color: string;
	readonly effect: EffectObject;
	readonly radius: number;
	readonly lifetime: number;
}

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

function splash({
	dimension,
	location,
	color,
	effect,
	radius,
}: Landing): void {
	emitParticle(dimension, "minecraft:splash_spell_emitter", location, color, [
		["splash_range", radius],
		["splash_power", 1],
	]);
	customEffects.addEffectInRadius(dimension, location, radius, effect);
}

function linger(landing: Landing): void {
	const { dimension, location, color, effect } = landing;
	let { radius, lifetime } = landing;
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
				["particle_multiplier", currentRadius / landing.radius],
			],
		);
		if (age < 20) return;

		for (const entity of customEffects.getTargetsInRadius(
			dimension,
			location,
			currentRadius + 1,
		)) {
			if (cooldown.has(entity.id)) continue;
			customEffects.addEffect(entity, effect);
			radius = Math.max(0, radius - 0.5);
			lifetime = Math.max(1, lifetime - 100);
			cooldown.add(entity.id);
			system.runTimeout(() => cooldown.delete(entity.id), 60);
		}
	}, 1);
}

export class Potions {
	private readonly byId = new Map<string, Effect>();
	private readonly landings = new Map<string, (landing: Landing) => void>([
		["splash", splash],
		["lingering", linger],
	]);

	onLand(type: string, land: (landing: Landing) => void): void {
		this.landings.set(type, land);
	}

	add(...effects: Effect[]): this {
		for (const effect of effects) {
			this.byId.set(effect.id, effect);
		}
		return this;
	}

	register(
		startup: StartupEvent,
		effects: Iterable<Effect | EffectConfig> = [],
	): void {
		let hasConfigs = false;
		for (const effect of effects) {
			if ("add" in effect) {
				this.add(effect);
			} else {
				this.add(customEffects.registerEffect(effect));
				hasConfigs = true;
			}
		}
		if (hasConfigs) {
			customEffects.registerCommand(startup);
			customEffects.start();
		}

		const map = this.byId;
		startup.itemComponentRegistry.registerCustomComponent(
			namespaced("potion_effect"),
			{
				onConsume(event, { params }) {
					const effect = params as EffectObject;
					const handler = map.get(effect.id);
					if (handler) handler.add(event.source, effect);
					else
						console.warn(
							`Potion effect "${effect.id}" is not registered.`,
						);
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

	private onHit(projectile: Entity): void {
		if (
			!projectile.isValid ||
			projectile.typeId !== namespaced("potion_projectile")
		) {
			return;
		}
		const families =
			projectile
				.getComponent(EntityTypeFamilyComponent.componentId)
				?.getTypeFamilies() ?? [];
		const handler = [...this.byId.values()].find(({ id }) =>
			families.includes(id),
		);
		const land = [...this.landings].find(([type]) =>
			families.includes(type),
		)?.[1];
		if (!handler || !land) {
			console.warn(
				`Thrown potion "${families.join(", ")}" is not registered.`,
			);
			return;
		}

		const landing: Landing = {
			dimension: projectile.dimension,
			location: {
				...projectile.location,
				y: projectile.location.y + 0.1,
			},
			color: handler.color ?? "#ffffff",
			effect: {
				id: handler.id,
				amplifier: readNumber(projectile, "amplifier"),
				duration: readNumber(projectile, "duration"),
			},
			radius: readNumber(projectile, "radius"),
			lifetime: readNumber(projectile, "lifetime"),
		};
		projectile.remove();
		land(landing);
	}
}

export const potions = new Potions();
