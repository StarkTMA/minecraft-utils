import {
	type Block,
	BlockInventoryComponent,
	type Container,
	type Entity,
	EntityEquippableComponent,
	EntityInventoryComponent,
	EquipmentSlot,
	GameMode,
	ItemStack,
	type Player,
	StructureSaveMode,
	world,
} from "@minecraft/server";

export type ItemMatch = string | ((item: ItemStack) => boolean);

const SAVED_EQUIPMENT = [
	EquipmentSlot.Head,
	EquipmentSlot.Chest,
	EquipmentSlot.Legs,
	EquipmentSlot.Feet,
	EquipmentSlot.Offhand,
];
const CHEST_SIZE = 27;

export class ContainerItems {
	static count(container: Container, match: ItemMatch): number {
		let total = 0;
		for (const [, item] of ContainerItems.matching(container, match))
			total += item.amount;
		return total;
	}

	static take(container: Container, match: ItemMatch, amount: number): number {
		let taken = 0;
		for (const [slot, item] of ContainerItems.matching(container, match)) {
			if (taken >= amount) break;
			const takenFromSlot = Math.min(item.amount, amount - taken);
			taken += takenFromSlot;
			if (item.amount > takenFromSlot) {
				item.amount -= takenFromSlot;
				container.setItem(slot, item);
			} else {
				container.setItem(slot);
			}
		}
		return taken;
	}

	static takeOne(
		container: Container,
		match: ItemMatch,
		replacementId?: string,
	): ItemStack | undefined {
		for (const [slot, item] of ContainerItems.matching(container, match)) {
			const replacement = replacementId
				? new ItemStack(replacementId)
				: undefined;
			const taken = item.clone();
			taken.amount = 1;

			if (item.amount === 1) {
				container.setItem(slot, replacement);
				return taken;
			}
			if (replacement && container.addItem(replacement)) continue;
			item.amount -= 1;
			container.setItem(slot, item);
			return taken;
		}
		return undefined;
	}

	static replace(
		container: Container,
		match: ItemMatch,
		replacement: ItemStack,
	): ItemStack | undefined {
		for (const [slot, item] of ContainerItems.matching(container, match)) {
			container.setItem(slot, replacement);
			return item;
		}
		return undefined;
	}

	static giveOrDrop(entity: Entity, item: ItemStack): void {
		const container = entity.getComponent(
			EntityInventoryComponent.componentId,
		)?.container;
		const leftover = container ? container.addItem(item) : item;
		if (leftover) entity.dimension.spawnItem(leftover, entity.location);
	}

	static exchangeHeld(
		player: Player,
		held: ItemStack,
		give?: ItemStack,
		{ giveInCreative = false } = {},
	): void {
		if (player.getGameMode() === GameMode.Creative) {
			if (give && giveInCreative) ContainerItems.giveOrDrop(player, give);
			return;
		}
		const equipment = player.getComponent(
			EntityEquippableComponent.componentId,
		);
		if (!equipment) return;
		if (held.amount === 1) {
			equipment.setEquipment(EquipmentSlot.Mainhand, give);
			return;
		}
		const rest = held.clone();
		rest.amount -= 1;
		equipment.setEquipment(EquipmentSlot.Mainhand, rest);
		if (give) ContainerItems.giveOrDrop(player, give);
	}

	static saveInventory(entity: Entity, id: string, clear = false): boolean {
		const { dimension, location } = entity;
		const ground = dimension.getTopmostBlock(location);
		const lowerBlock = ground?.above();
		const upperBlock = ground?.above(2);
		const equipment = entity.getComponent(
			EntityEquippableComponent.componentId,
		);
		const inventory = entity.getComponent(
			EntityInventoryComponent.componentId,
		)?.container;
		if (!lowerBlock || !upperBlock || !inventory) return false;

		for (const block of [lowerBlock, upperBlock]) {
			block.setType("minecraft:air");
			block.setType("minecraft:chest");
		}
		const chests = ContainerItems.getChests(lowerBlock, upperBlock);
		SAVED_EQUIPMENT.forEach((slot, index) => {
			chests[0].setItem(index, equipment?.getEquipment(slot));
		});
		for (let slot = 0; slot < inventory.size; slot++) {
			const index = slot + SAVED_EQUIPMENT.length;
			chests[Math.floor(index / CHEST_SIZE)].setItem(
				index % CHEST_SIZE,
				inventory.getItem(slot),
			);
		}

		world.structureManager.delete(id);
		world.structureManager.createFromWorld(
			id,
			dimension,
			lowerBlock.location,
			upperBlock.location,
			{ saveMode: StructureSaveMode.World, includeEntities: false },
		);
		ContainerItems.removeChests(lowerBlock, upperBlock);

		if (clear) {
			inventory.clearAll();
			for (const slot of SAVED_EQUIPMENT) equipment?.setEquipment(slot);
		}
		return true;
	}

	static restoreInventory(entity: Entity, id: string): boolean {
		const { dimension, location } = entity;
		const structure = world.structureManager.get(id);
		const ground = dimension.getBlockFromRay(location, {
			x: 0,
			y: -1,
			z: 0,
		})?.block;
		const lowerBlock = ground?.above();
		const upperBlock = ground?.above(2);
		const equipment = entity.getComponent(
			EntityEquippableComponent.componentId,
		);
		const inventory = entity.getComponent(
			EntityInventoryComponent.componentId,
		)?.container;
		if (!structure || !lowerBlock || !upperBlock || !inventory) return false;

		world.structureManager.place(structure, dimension, lowerBlock.location, {
			waterlogged: false,
		});
		const chests = ContainerItems.getChests(lowerBlock, upperBlock);
		SAVED_EQUIPMENT.forEach((slot, index) => {
			equipment?.setEquipment(slot, chests[0].getItem(index));
		});
		for (let slot = 0; slot < inventory.size; slot++) {
			const index = slot + SAVED_EQUIPMENT.length;
			inventory.setItem(
				slot,
				chests[Math.floor(index / CHEST_SIZE)].getItem(index % CHEST_SIZE),
			);
		}
		ContainerItems.removeChests(lowerBlock, upperBlock);
		world.structureManager.delete(id);
		return true;
	}

	private static getChests(...blocks: Block[]): Container[] {
		return blocks.flatMap(
			(block) =>
				block.getComponent(BlockInventoryComponent.componentId)?.container ??
				[],
		);
	}

	private static removeChests(...blocks: Block[]): void {
		for (const container of ContainerItems.getChests(...blocks))
			container.clearAll();
		for (const block of blocks) block.setType("minecraft:air");
	}

	private static *matching(
		container: Container,
		match: ItemMatch,
	): Generator<[slot: number, item: ItemStack]> {
		for (let slot = 0; slot < container.size; slot++) {
			const item = container.getItem(slot);
			if (!item) continue;
			if (typeof match === "string" ? item.typeId === match : match(item))
				yield [slot, item];
		}
	}
}
