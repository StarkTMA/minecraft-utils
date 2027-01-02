import { Entity } from "@minecraft/server";
import { SimpleDatabase } from "../database";
import { getNamespace } from "../namespace";
import { EffectObject } from "./types";

export class EffectDatabase extends SimpleDatabase<EffectObject> {
	static hasStoredEffects(entity: Entity): boolean {
		if (!entity.isValid) return false;
		try {
			return (
				entity.getDynamicProperty(`${getNamespace()}:effects`) !== undefined
			);
		} catch {
			return false;
		}
	}

	constructor(entity: Entity) {
		super("effects", entity, 1, 1);
	}
}
