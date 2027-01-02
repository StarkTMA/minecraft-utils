import { Entity } from "@minecraft/server";
import { SimpleObject } from "../database";

export interface EffectObject extends SimpleObject {
	amplifier: number;
	duration: number;
	hideParticles?: boolean;
}

export interface EffectConfig {
	id: string;
	color: string;
	sounds?: { ambient?: string; start?: string; end?: string };
	particleType?: string;
	excludedTypes?: string[];
	prevents?: string[];
	tickInterval?: number;
	onTick?: (entity: Entity, effect: EffectObject) => void;
	onAdd?: (entity: Entity, effect: EffectObject) => void;
	onRemove?: (entity: Entity) => void;
	onForget?: (entityId: string) => void;
}

export interface Effect {
	readonly id: string;
	readonly color?: string;
	add(entity: Entity, effect: Omit<EffectObject, "id">): void;
	remove(entity: Entity): void;
	has(entity: Entity): boolean;
}

export interface EffectMessage {
	entity: string;
	id?: string;
	effect?: EffectObject;
	origin?: string;
	ticks?: number;
	except?: string[];
}
