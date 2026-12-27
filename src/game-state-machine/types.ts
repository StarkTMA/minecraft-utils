export enum LevelState {
	InitLevel = "INIT_LEVEL",
	Loop = "LOOP",
	EndLevel = "END_LEVEL",
	Completed = "COMPLETED",
}

export enum PlayerState {
	SetupPlayer = "SETUP_PLAYER",
	ExitPlayer = "EXIT_PLAYER",
}

export interface BranchObject {
	id: string;
	activeLevel: string | undefined;
	levelState: LevelState;
	levelTick: number;
	stateTick: number;
}

export interface PlayerObject {
	id: string;
	branch: string;
	playerLevel: string;
	playerState: PlayerState;
}
