import { Entity, system } from "@minecraft/server";
import { getNamespace } from "../namespace";
import { DatabaseManager } from "./database-manager";
import { SimpleObject } from "./types";

/**
 * SimpleDatabase is a base class for databases that store custom objects with an id property.
 * It provides methods for adding, updating, removing and retrieving objects from the database.
 * A singleton pattern is used to ensure that only one instance of the database exists.
 *
 * @example
 * class MyDatabase extends SimpleDatabase<PlayerObject> {
 * 	protected static instance: MyDatabase;
 * 	constructor() {
 * 		super("myDatabase", undefined);
 * 	}
 *
 * 	static getInstance(): MyDatabase {
 * 		if (!MyDatabase.instance) {
 * 			MyDatabase.instance = new MyDatabase();
 * 		}
 * 		return MyDatabase.instance;
 * 	}
 */
export class SimpleDatabase<T extends SimpleObject> {
	private mainDb: DatabaseManager;
	private localDb: T[];
	private targetEntity?: Entity;

	private pendingChanges = 0;

	protected saveInterval = 20 * 5;
	protected saveThreshold = 20;

	protected databaseName: string;

	/**
	 * The constructor initializes the local database and syncs it with the main database.
	 * @param databaseName The name of the database.
	 * @param target The target entity to store the database in. If undefined, the database is stored in the world.
	 */
	protected constructor(
		databaseName: string,
		target?: Entity | undefined,
		saveThreshold?: number,
		saveInterval?: number,
	) {
		this.databaseName = `${getNamespace()}:${databaseName}`;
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

		if (this.mainDb.hasJsonDatabase(this.databaseName)) {
			this.localDb = this.getMainDb();
		} else {
			this.localDb = [];
			this.save();
		}

		system.runInterval(() => {
			if (this.targetEntity && !this.targetEntity.isValid) return;
			if (this.pendingChanges >= this.saveThreshold) {
				this.save();
			}
		}, this.saveInterval);

		system.beforeEvents.shutdown.subscribe(() => {
			if (this.targetEntity && !this.targetEntity.isValid) return;
			this.save();
		});
	}

	/**
	 * Immediately saves the local database to the main database.
	 */
	private save() {
		this.pendingChanges = 0;
		if (this.targetEntity && !this.targetEntity.isValid) return;
		try {
			this.mainDb.addJsonDatabase(this.databaseName, this.localDb);
		} catch {}
	}

	/**
	 * Retrieves the main database.
	 * @private
	 * @returns The main database.
	 */
	private getMainDb() {
		return this.mainDb.getJsonDatabase(this.databaseName);
	}

	forceSave() {
		this.save();
	}

	/**
	 * Adds an object to the local database and updates the main database.
	 * @param object The object to be added.
	 */
	addObject(object: T): void {
		this.localDb.push(object);
		this.pendingChanges++;
	}

	/**
	 * Updates an object in the local database and the main database.
	 * If the object does not exist, it is added.
	 * @param object The object to be updated.
	 */
	updateObject(object: T): void {
		// Directly manipulate localDb to avoid routing through overridable addObject/removeObject,
		// which would cause subclasses (e.g. ForceSaveDatabase) to emit multiple saves including
		// one intermediate save where the object is removed but not yet re-added.
		this.localDb = this.localDb.filter((o) => o.id !== object.id);
		this.localDb.push(object);
		this.pendingChanges++;
	}

	/**
	 * Checks if an object with the given id exists in the local database.
	 * @param id The id of the object.
	 * @returns True if the object exists, false otherwise.
	 */
	hasObject(id: string): boolean {
		return this.localDb.find((object) => object.id === id) !== undefined;
	}

	/**
	 * Retrieves an object with the given id from the local database.
	 * @param id The id of the object.
	 * @returns The object if it exists, undefined otherwise.
	 */
	getObject(id: string): T | undefined {
		return this.localDb.find((object) => object.id === id);
	}

	/**
	 * Removes an object with the given id from the local database and updates the main database.
	 * @param id The id of the object.
	 */
	removeObject(id: string): void {
		this.localDb = this.localDb.filter((object) => object.id !== id);
		this.pendingChanges++;
	}

	/**
	 * Retrieves all objects from the local database.
	 * @returns An array of all objects in the local database.
	 */
	getAllObjects(): T[] {
		return this.localDb;
	}

	/**
	 * Removes all objects from the local database and updates the main database.
	 */
	eraseAllObjects(): void {
		this.localDb = [];
		this.pendingChanges++;
	}

	/**
	 * Iterates over all objects in the local database.
	 * @param callback The function to be called for each object.
	 */
	forEach(callback: (object: SimpleObject, index: number) => void): void {
		this.localDb.forEach((object, index) => callback(object, index));
	}
}
