import {
	CommandPermissionLevel,
	CustomCommandParamType,
	CustomCommandStatus,
	type CustomCommand,
	type CustomCommandResult,
	type Entity,
	type StartupEvent,
	system,
} from "@minecraft/server";
import { namespaced } from "../namespace";
import type { CustomEffects } from "./custom-effects";

const DEFAULT_SECONDS = 30;
const MAX_SECONDS = 1_000_000;
const MAX_AMPLIFIER = 255;

function result(
	status: CustomCommandStatus,
	message: string,
): CustomCommandResult {
	return { status, message };
}

function targetLabel(targets: Entity[]): string {
	if (targets.length !== 1) return `${targets.length} entities`;
	const target = targets[0];
	return target.nameTag || target.typeId;
}

export function registerEffectCommand(
	startup: StartupEvent,
	effects: CustomEffects,
	effectIds: string[],
): void {
	const effectEnum = namespaced("effect_type");
	startup.customCommandRegistry.registerEnum(effectEnum, [
		"clear",
		...effectIds,
	]);

	const command: CustomCommand = {
		name: namespaced("custom_effect"),
		description: "Add or remove custom effects on entities.",
		permissionLevel: CommandPermissionLevel.GameDirectors,
		cheatsRequired: true,
		mandatoryParameters: [
			{ name: "player", type: CustomCommandParamType.EntitySelector },
			{ name: effectEnum, type: CustomCommandParamType.Enum },
		],
		optionalParameters: [
			{ name: "seconds", type: CustomCommandParamType.Integer },
			{ name: "amplifier", type: CustomCommandParamType.Integer },
			{ name: "hideParticles", type: CustomCommandParamType.Boolean },
		],
	};

	startup.customCommandRegistry.registerCommand(
		command,
		(
			_,
			targets: Entity[],
			effect: string,
			seconds = DEFAULT_SECONDS,
			amplifier = 0,
			hideParticles = false,
		) => {
			if (!targets.length) {
				return result(
					CustomCommandStatus.Failure,
					"No targets matched selector",
				);
			}
			const label = targetLabel(targets);

			if (effect === "clear") {
				system.run(() => {
					for (const target of targets) {
						if (target.isValid) effects.removeAllEffects(target);
					}
				});
				return result(
					CustomCommandStatus.Success,
					`Took all effects from ${label}`,
				);
			}

			if (!effectIds.includes(effect)) {
				return result(
					CustomCommandStatus.Failure,
					`Unknown effect: ${effect}`,
				);
			}

			if (seconds < 0 || seconds > MAX_SECONDS) {
				return result(
					CustomCommandStatus.Failure,
					`Seconds must be between 0 and ${MAX_SECONDS}`,
				);
			}

			if (seconds === 0) {
				system.run(() => {
					for (const target of targets) {
						if (target.isValid)
							effects.removeEffect(target, effect);
					}
				});
				return result(
					CustomCommandStatus.Success,
					`Took ${effect} from ${label}`,
				);
			}

			if (amplifier < 0 || amplifier > MAX_AMPLIFIER) {
				return result(
					CustomCommandStatus.Failure,
					`Amplifier must be between 0 and ${MAX_AMPLIFIER}`,
				);
			}

			system.run(() => {
				for (const target of targets) {
					if (!target.isValid) continue;
					effects.addEffect(target, {
						id: effect,
						amplifier,
						duration: seconds * 20,
						...(hideParticles ? { hideParticles: true } : {}),
					});
				}
			});
			return result(
				CustomCommandStatus.Success,
				`Gave ${effect} * ${amplifier + 1} to ${label} for ${seconds} seconds`,
			);
		},
	);
}
