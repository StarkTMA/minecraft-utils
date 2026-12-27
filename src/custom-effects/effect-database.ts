import { Entity } from "@minecraft/server";
import { SimpleDatabase } from "../database";
import { EffectObject } from "./types";

export class EffectDatabase extends SimpleDatabase<EffectObject> {
	constructor(entity: Entity) {
		super("effects", entity, 1, 1);
	}
}
