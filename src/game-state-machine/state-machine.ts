import * as mc from "@minecraft/server";
import { Level } from "./level";
import { Branch } from "./branch";
import { getNamespace } from "../namespace";
import {
	StateMachineEventRegister,
	StateMachineEvents,
} from "./state-machine-events";
import { StateMachinePlayerManager } from "./state-machine-player-manager";

class StateMachine {
	private static instance: StateMachine;

	private eventTrigger: StateMachineEvents = new StateMachineEvents();
	public events: StateMachineEventRegister = new StateMachineEventRegister(
		this.eventTrigger,
	);

	private playersManager: StateMachinePlayerManager =
		new StateMachinePlayerManager(() => ({
			branch: mainBranch,
			level: mainLevel0,
		}));

	private branches: Map<string, Branch> = new Map();
	private activeBranches: Set<Branch> = new Set();
	private defaultActiveBranches: Set<Branch> = new Set();

	private initializedPlayers = false;

	/**
	 * Debug function to display the branches' state in the action bar.
	 */
	private debugBranches() {
		let data: {
			branch: string;
			level: string;
			state: string;
			isActive: boolean;
		}[] = [];

		let longestBranchName = 0;
		let longestLevelName = 0;

		this.branches.forEach((branch) => {
			const level = branch.getActiveLevel();
			data.push({
				branch: branch.identifier,
				level: level?.identifier ?? "No active levels",
				state: branch.levelState,
				isActive: this.activeBranches.has(branch),
			});
			longestBranchName = Math.max(
				longestBranchName,
				branch.identifier.length,
			);
			longestLevelName = Math.max(
				longestLevelName,
				level?.identifier.length ?? 0,
			);
		});

		let formattedData = data.map((branch) => {
			return `§a${branch.branch.padEnd(longestBranchName)}§r | §6${branch.level.padEnd(longestLevelName)}§r | §3${branch.state}§r | ${
				branch.isActive
			}§r`;
		});

		return formattedData;
	}

	/**
	 * Creates a new branch.
	 * @param name The branch name to create.
	 * @param activate Whether to activate the branch or not.
	 * @returns
	 */
	public createBranch(name: string, activate: boolean = false): Branch {
		const branchIdentifier = `${getNamespace()}:${name}`;
		if (this.branches.has(branchIdentifier)) {
			throw new Error(
				`Branch with name ${branchIdentifier} already exists. Error at StateMachine.createBranch`,
			);
		}
		const branch = new Branch(name);
		this.branches.set(branchIdentifier, branch);

		if (activate) {
			this.activateBranch(branch);
			this.defaultActiveBranches.add(branch);
		}
		return branch;
	}

	/**
	 * Activates a branch.
	 * @param branch The branch to activate.
	 */
	public activateBranch(branch: Branch) {
		this.activeBranches.add(branch);
	}

	/**
	 * Deactivates a branch.
	 * @param branch The branch to deactivate.
	 */
	public deactivateBranch(branch: Branch) {
		this.activeBranches.delete(branch);
	}

	public triggerReset() {
		this.eventTrigger.triggerReset();
	}

	public initializeExistingPlayers() {
		mc.world.getAllPlayers().forEach((player) => {
			if (!this.playersManager.hasPlayer(player.id)) {
				this.playersManager.onPlayerJoinServer(player, {
					branches: this.branches,
					activeBranches: this.activeBranches,
				});
			}
		});
	}

	public jumpToLevel(levelId: string) {
		this.activeBranches.forEach((branch) => {
			branch.jumpToLevel(levelId);
		});
	}

	public static getInstance(): StateMachine {
		if (!StateMachine.instance) {
			StateMachine.instance = new StateMachine();
		}
		return StateMachine.instance;
	}

	private constructor() {
		mc.world.afterEvents.playerSpawn.subscribe((event) => {
			if (event.initialSpawn) {
				this.playersManager.onPlayerJoinServer(event.player, {
					branches: this.branches,
					activeBranches: this.activeBranches,
				});
			} else {
				this.playersManager.onPlayerRespawn(event.player, {
					branches: this.branches,
					activeBranches: this.activeBranches,
				});
			}
		});

		mc.world.beforeEvents.playerLeave.subscribe((event) => {
			this.playersManager.onPlayerLeaveServer(event.player, {
				branches: this.branches,
				activeBranches: this.activeBranches,
			});
		});

		mc.world.afterEvents.entityDie.subscribe(
			(event) => {
				this.playersManager.onPlayerDeath(
					event.deadEntity as mc.Player,
					{
						branches: this.branches,
						activeBranches: this.activeBranches,
					},
				);
			},
			{ entityTypes: ["minecraft:player"] },
		);

		mc.system.runInterval(() => this.eventTrigger.triggerTick());

		this.events.onReset(() => {
			this.activeBranches.clear();
			this.branches.forEach((branch) => {
				branch.resetBranch();
			});
			this.defaultActiveBranches.forEach((branch) => {
				this.activateBranch(branch);
			});
			this.playersManager.reset();
		});

		this.events.onTick(() => {
			if (!this.initializedPlayers) {
				this.initializeExistingPlayers();
				this.initializedPlayers = true;
			}

			this.activeBranches.forEach((branch) => {
				if (!branch.getActiveLevel()) {
					this.deactivateBranch(branch);
				} else {
					branch.tick();
				}
			});
			this.playersManager.tick(this.activeBranches);
		});
	}

	public debug() {
		let playerData = this.playersManager.debugPlayers();
		let levelData = this.debugBranches();
		let combinedData = [...playerData, ...levelData];
		mc.world
			.getDimension("minecraft:overworld")
			.runCommand(`title @a actionbar ${combinedData.join("\n")}`);
	}

	public getPlayers() {
		return Array.from(this.playersManager.getPlayers());
	}
}

/**
 * Registers custom commands for the state machine.
 * Call this from your startup handler: `system.beforeEvents.startup.subscribe((startup) => registerStateMachineCommands(startup));`
 */
function registerStateMachineCommands(startup?: mc.StartupEvent) {
	if (!startup) return;

	const commandName = `${getNamespace()}:gamestate`;
	const actionEnum = `${getNamespace()}:gamestate_action`;

	// register enum values: 'reset' or 'jump_level'
	startup.customCommandRegistry.registerEnum(actionEnum, [
		"reset",
		"jump_level",
	]);

	const cmd: mc.CustomCommand = {
		name: commandName,
		description:
			"Control the state machine: actions are 'reset' or 'jump_level <level>'",
		permissionLevel: mc.CommandPermissionLevel.Any,
		cheatsRequired: true,
		mandatoryParameters: [
			{ name: actionEnum, type: mc.CustomCommandParamType.Enum },
		],
		optionalParameters: [
			{ name: "level", type: mc.CustomCommandParamType.String },
		],
	};

	startup.customCommandRegistry.registerCommand(
		cmd,
		(origin: mc.CustomCommandOrigin, action: string, level?: string) => {
			if (action === "reset") {
				mc.system.run(() => {
					StateMachine.getInstance().triggerReset();
				});
				return {
					status: mc.CustomCommandStatus.Success,
					message: "State machine reset.",
				} as mc.CustomCommandResult;
			}
			if (action === "jump_level") {
				if (!level) {
					return {
						status: mc.CustomCommandStatus.Failure,
						message: "Missing level identifier for jump_level.",
					} as mc.CustomCommandResult;
				}
				mc.system.run(() => {
					StateMachine.getInstance().jumpToLevel(level!);
				});
				return {
					status: mc.CustomCommandStatus.Success,
					message: `Jumped to level ${level}.`,
				} as mc.CustomCommandResult;
			}

			return {
				status: mc.CustomCommandStatus.Failure,
				message: `Unknown action: ${action}`,
			} as mc.CustomCommandResult;
		},
	);
}

mc.system.beforeEvents.startup.subscribe((startup) =>
	registerStateMachineCommands(startup),
);

mc.world.afterEvents.worldLoad.subscribe((eventData) => {
	stateMachine = StateMachine.getInstance();
	mainBranch = stateMachine.createBranch("mainBranch", true);
	mainLevel0 = mainBranch.addLevel("mainLevel0", true);
});

export let stateMachine: StateMachine;
export let mainBranch: Branch;
export let mainLevel0: Level;
