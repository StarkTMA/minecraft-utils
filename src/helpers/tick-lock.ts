import { system } from "@minecraft/server";

/**
 * Tick-based expiring lock/cooldown map that automatically prunes expired entries
 * to prevent unbounded memory growth in long-running worlds.
 */
export class TickLock<K = string> {
	private static readonly PRUNE_THRESHOLD = 64;
	private readonly expirations = new Map<K, number>();

	isLocked(key: K): boolean {
		const expiresAt = this.expirations.get(key);
		if (expiresAt === undefined) return false;
		if (expiresAt <= system.currentTick) {
			this.expirations.delete(key);
			return false;
		}
		return true;
	}

	lock(key: K, durationTicks: number): void {
		const now = system.currentTick;
		if (this.expirations.size >= TickLock.PRUNE_THRESHOLD) {
			for (const [entryKey, expiresAt] of this.expirations) {
				if (expiresAt <= now) {
					this.expirations.delete(entryKey);
				}
			}
		}
		this.expirations.set(key, now + Math.max(0, durationTicks));
	}

	unlock(key: K): void {
		this.expirations.delete(key);
	}

	clear(): void {
		this.expirations.clear();
	}
}
