export class StateMachineEvents {
	public resetFunctions: (() => void)[]; // Functions to call when the state machine is reset
	public tickFunctions: (() => void)[]; // Functions to call when the state machine ticks

	constructor() {
		this.resetFunctions = [];
		this.tickFunctions = [];
	}

	triggerReset() {
		this.resetFunctions.forEach((callback) => {
			callback();
		});
	}

	triggerTick() {
		this.tickFunctions.forEach((callback) => {
			callback();
		});
	}
}

export class StateMachineEventRegister {
	private events: StateMachineEvents;

	constructor(events: StateMachineEvents) {
		this.events = events;
	}

	onReset(callback: () => void) {
		this.events.resetFunctions.push(callback);
	}

	onTick(callback: () => void) {
		this.events.tickFunctions.push(callback);
	}
}
