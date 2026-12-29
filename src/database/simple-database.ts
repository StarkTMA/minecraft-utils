import { Entity, system } from "@minecraft/server";
import { namespaced } from "../namespace";
import { DatabaseManager } from "./database-manager";
import { SimpleObject } from "./types";

/**
 * SimpleDatabase stores an array of `SimpleObject` records in a world or entity
 * dynamic property, batching writes with `saveThreshold` and `saveInterval`
 * using a one-shot timeout and an auto-unsubscribed shutdown listener.
 */
export class SimpleDatabase<T extends SimpleObject> {
	private mainDb: DatabaseManager;
	private localDb: T[];
	private targetEntity?: Entity;

	private pendingChanges = 0;
	private saveTimer?: number;
	private shutdownSubscribed = false;
	private readonly onShutdown = (): void => {
		this.pendingChanges = 0;
		this.saveTimer = undefined;
		this.shutdownSubscribed = false;
		this.write();
	};

	protected saveInterval = 20 * 5;
	protected saveThreshold = 20;

	protected databaseName: string;

	protected constructor(
		databaseName: string,
		target?: Entity,
		saveThreshold?: number,
		saveInterval?: number,
	) {
		this.databaseName = namespaced(databaseName);
		this.mainDb = new DatabaseManager(target);
		if (target instanceof Entity) {
			this.targetEntity = target;
		}
		if (saveThreshold !== undefined) {
			this.saveThreshold = saveThreshold;
		}
		if (saveInterval !== undefined) {
			this.saveInterval = saveInterval;
		}
		this.localDb = this.mainDb.hasJsonDatabase(this.databaseName)
			? this.getMainDb()
			: [];
	}

	private clearPending(): void {
		this.pendingChanges = 0;
		if (this.saveTimer !== undefined) {
			system.clearRun(this.saveTimer);
			this.saveTimer = undefined;
		}
		if (this.shutdownSubscribed) {
			system.beforeEvents.shutdown.unsubscribe(this.onShutdown);
			this.shutdownSubscribed = false;
		}
	}

	private write(): void {
		if (this.targetEntity && !this.targetEntity.isValid) return;
		try {
			this.mainDb.addJsonDatabase(this.databaseName, this.localDb);
		} catch {}
	}

	private save(): void {
		this.clearPending();
		this.write();
	}

	private scheduleSave(): void {
		this.pendingChanges++;
		if (!this.shutdownSubscribed) {
			system.beforeEvents.shutdown.subscribe(this.onShutdown);
			this.shutdownSubscribed = true;
		}
		if (
			this.pendingChanges >= this.saveThreshold &&
			this.saveTimer === undefined
		) {
			this.saveTimer = system.runTimeout(
				() => this.save(),
				this.saveInterval,
			);
		}
	}

	private getMainDb(): T[] {
		return this.mainDb.getJsonDatabase(this.databaseName);
	}

	forceSave(): void {
		this.save();
	}

	dispose(flush = true): void {
		if (flush && this.pendingChanges > 0) {
			this.save();
		} else {
			this.clearPending();
		}
	}

	addObject(object: T): void {
		this.localDb.push(object);
		this.scheduleSave();
	}

	updateObject(object: T): void {
		this.localDb = this.localDb.filter((o) => o.id !== object.id);
		this.localDb.push(object);
		this.scheduleSave();
	}

	hasObject(id: string): boolean {
		return this.localDb.some((object) => object.id === id);
	}

	getObject(id: string): T | undefined {
		return this.localDb.find((object) => object.id === id);
	}

	removeObject(id: string): void {
		this.localDb = this.localDb.filter((object) => object.id !== id);
		this.scheduleSave();
	}

	getAllObjects(): T[] {
		return this.localDb;
	}

	eraseAllObjects(): void {
		this.localDb = [];
		this.scheduleSave();
	}

	forEach(callback: (object: SimpleObject, index: number) => void): void {
		this.localDb.forEach((object, index) => callback(object, index));
	}
}
