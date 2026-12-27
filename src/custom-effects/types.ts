import { Entity } from "@minecraft/server";
import { SimpleObject } from "../database";

export interface EffectObject extends SimpleObject {
	amplifier: number;
	duration: number;
}

export interface EffectConfig {
	id: string;
	color: string;
	sounds?: { ambient?: string; start?: string; end?: string };
	particleType?: string;
	excludedTypes?: string[];
	onTick?: (entity: Entity, effect: EffectObject) => void;
	onAdd?: (entity: Entity, amplifier: number, duration: number) => void;
	onRemove?: (entity: Entity) => void;
}

export interface Effect {
	readonly id: string;
	add(entity: Entity, amplifier: number, duration: number): void;
	remove(entity: Entity): void;
	has(entity: Entity): boolean;
}

export interface EffectMessage {
	entity: string;
	effect?: string;
	amplifier?: number;
	duration?: number;
	origin?: string;
	ticks?: number;
	except?: string[];
}
