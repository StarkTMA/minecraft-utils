import {
	EntityEquippableComponent,
	EntityInventoryComponent,
	EquipmentSlot,
	GameMode,
	ItemStack,
	Player,
} from "@minecraft/server";

export interface ExchangeHeldItemOptions {
	giveInCreative?: boolean;
}

/**
 * Consumes one unit from the player's mainhand item stack and optionally returns `give`.
 * Respects Creative mode and drops overflow items at the player's location.
 */
export function exchangeHeldItem(
	player: Player,
	held: ItemStack,
	give?: ItemStack,
	options?: ExchangeHeldItemOptions,
): void {
	const addOrDrop = (item: ItemStack): void => {
		const leftover = player
			.getComponent(EntityInventoryComponent.componentId)
			?.container?.addItem(item);
		if (leftover) {
			player.dimension.spawnItem(leftover, player.location);
		}
	};

	if (player.getGameMode() === GameMode.Creative) {
		if (options?.giveInCreative && give) {
			addOrDrop(give);
		}
		return;
	}

	const equippable = player.getComponent(EntityEquippableComponent.componentId);
	if (!equippable) return;

	if (held.amount > 1) {
		const rest = held.clone();
		rest.amount -= 1;
		equippable.setEquipment(EquipmentSlot.Mainhand, rest);
		if (give) addOrDrop(give);
	} else {
		equippable.setEquipment(EquipmentSlot.Mainhand, give);
	}
}
