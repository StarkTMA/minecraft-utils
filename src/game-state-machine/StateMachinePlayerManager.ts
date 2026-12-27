import * as mc from "@minecraft/server";
import { PlayerDatabase } from "./PlayerDatabase";
import { PlayerObject, PlayerState } from "./interfaces";
import { Level } from "./Level";
import { Branch } from "./Branch";

export class StateMachinePlayerManager {
	private playerDatabase: PlayerDatabase = PlayerDatabase.getInstance();
	private players: Map<string, mc.Player> = new Map();

	constructor(
		private readonly getMainDefaults: () => {
			branch: Branch | undefined;
			level: Level | undefined;
		},
	) {}

	public hasPlayer(id: string): boolean {
		return this.players.has(id);
	}

	/**
	 *
	 * Debug function to display the players' state in the action bar.
	 */
	public debugPlayers() {
		let data: {
			playerName: string;
			branch: string;
			level: string;
			state: string;
		}[] = [];

		let longestPlayerName = 0;
		let longestBranchName = 0;
		let longestLevelName = 0;

		const players = mc.world.getAllPlayers();
		for (const player of players) {
			const playerObject = this.playerDatabase.getObject(player.id)!;
			data.push({
				playerName: player.nameTag,
				branch: playerObject.branch,
				level: playerObject.playerLevel,
				state: playerObject.playerState,
			});
			longestPlayerName = Math.max(
				longestPlayerName,
				player.nameTag.length,
			);
			longestBranchName = Math.max(
				longestBranchName,
				playerObject.branch.length,
			);
			longestLevelName = Math.max(
				longestLevelName,
				playerObject.playerLevel.length,
			);
		}

		let formattedData = data.map((player) => {
			return `${player.playerName.padEnd(longestPlayerName)} | §a${player.branch.padEnd(longestBranchName)}§r | §6${player.level.padEnd(
				longestLevelName,
			)}§r | §3${player.state}§r`;
		});

		return formattedData;
	}

	private registerNewPlayer(player: mc.Player) {
		const { branch: mainBranch, level: mainLevel0 } =
			this.getMainDefaults();
		if (!mainBranch || !mainLevel0) return;
		if (!this.playerDatabase.hasObject(player.id)) {
			this.playerDatabase.addObject({
				id: player.id,
				branch: mainBranch.identifier,
				playerLevel: mainLevel0.identifier,
				playerState: PlayerState.SETUP_PLAYER,
			});
		}
	}

	private updatePlayerState(
		currentLevel: Level,
		player: mc.Player,
		playerObject: PlayerObject,
		branch: Branch,
	) {
		if (
			playerObject.playerLevel === currentLevel.identifier &&
			playerObject.playerState === PlayerState.SETUP_PLAYER
		) {
			currentLevel.eventTrigger.triggerPlayerJoinLevel(player);
			playerObject.playerState = PlayerState.EXIT_PLAYER;
		} else if (playerObject.playerLevel !== currentLevel.identifier) {
			const oldLevel = branch.getLevel(playerObject.playerLevel);
			if (
				oldLevel &&
				playerObject.playerState === PlayerState.EXIT_PLAYER
			) {
				oldLevel.eventTrigger.triggerPlayerLeaveLevel(player);
			}

			playerObject.playerLevel = currentLevel.identifier;
			playerObject.playerState = PlayerState.EXIT_PLAYER;
			currentLevel.eventTrigger.triggerPlayerJoinLevel(player);
		}

		this.playerDatabase.updateObject(playerObject);
	}

	/**
	 * Resets the player database.
	 */
	public reset() {
		this.playerDatabase.eraseAllObjects();

		mc.world.getAllPlayers().forEach((player) => {
			this.players.set(player.id, player);
			this.registerNewPlayer(player);
		});
	}

	/**
	 * Called when a player joins the server.
	 * If a player does not exist on the database, it will be added to the main branch.
	 * @param player The player that joined the server.
	 */
	public onPlayerJoinServer(
		player: mc.Player,
		branches: {
			branches: Map<string, Branch>;
			activeBranches: Set<Branch>;
		},
	) {
		this.registerNewPlayer(player);

		this.players.set(player.id, player);

		const playerObject = this.playerDatabase.getObject(player.id);
		if (!playerObject) return;

		const { branch: mainBranch, level: mainLevel0 } =
			this.getMainDefaults();

		let branch = branches.branches.get(playerObject.branch);
		if (!branch) {
			if (!mainBranch || !mainLevel0) return;
			playerObject.branch = mainBranch.identifier;
			playerObject.playerLevel = mainLevel0.identifier;
			playerObject.playerState = PlayerState.SETUP_PLAYER;
			this.playerDatabase.updateObject(playerObject);
			branch = branches.branches.get(mainBranch.identifier);
			if (!branch) return;
		}

		const currentLevel = branch.getActiveLevel();

		if (!currentLevel || !branches.activeBranches.has(branch)) {
			if (!mainBranch || !mainLevel0) return;
			playerObject.branch = mainBranch.identifier;
			playerObject.playerLevel = mainLevel0.identifier;
			playerObject.playerState = PlayerState.SETUP_PLAYER;
			mainLevel0.eventTrigger.triggerPlayerJoinServer(player);
		} else {
			currentLevel.eventTrigger.triggerPlayerJoinServer(player);
			this.updatePlayerState(currentLevel, player, playerObject, branch);
		}
		this.playerDatabase.updateObject(playerObject);
	}

	/**
	 * Called when a player respawns.
	 * @param player The player that respawned.
	 */
	public onPlayerRespawn(
		player: mc.Player,
		branches: {
			branches: Map<string, Branch>;
			activeBranches: Set<Branch>;
		},
	) {
		const playerObject = this.playerDatabase.getObject(player.id);
		if (!playerObject) return;
		const branch = branches.branches.get(playerObject.branch);
		if (!branch) return;
		const level = branch.getActiveLevel();

		if (level) {
			level.eventTrigger.triggerPlayerRespawn(player);
		}
	}

	/**
	 * Called when a player leaves the server.
	 * @param player The player that left the server.
	 */
	public onPlayerLeaveServer(
		player: mc.Player,
		branches: {
			branches: Map<string, Branch>;
			activeBranches: Set<Branch>;
		},
	) {
		this.players.delete(player.id);

		const playerObject = this.playerDatabase.getObject(player.id);
		if (!playerObject) return;
		const branch = branches.branches.get(playerObject.branch);
		if (!branch) return;
		const level = branch.getActiveLevel();

		if (level) {
			const trigger = level.eventTrigger;
			mc.system.run(() => trigger.triggerPlayerLeaveServer(player));
		}
	}

	/**
	 * Called when a player dies.
	 * @param player The player that died.
	 */
	public onPlayerDeath(
		player: mc.Player,
		branches: {
			branches: Map<string, Branch>;
			activeBranches: Set<Branch>;
		},
	) {
		const playerObject = this.playerDatabase.getObject(player.id);
		if (!playerObject) return;
		const branch = branches.branches.get(playerObject.branch);
		if (!branch) return;
		const level = branch.getActiveLevel();

		if (level) {
			level.eventTrigger.triggerPlayerDeath(player);
		}
	}

	public tick(activeBranches: Set<Branch>) {
		activeBranches.forEach((branch) => {
			const activeLevel = branch.getActiveLevel();
			if (!activeLevel) return;
			this.playerDatabase
				.getAllObjects()
				.filter((player) => player.branch === branch.identifier)
				.forEach((player) => {
					const p = this.players.get(player.id);
					if (p) {
						this.updatePlayerState(activeLevel, p, player, branch);
					}
				});
		});
	}

	public getPlayers() {
		return this.players.values();
	}
}
