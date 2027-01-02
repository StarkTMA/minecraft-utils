export interface Visit<T> {
	node: T;
	previous?: Visit<T>;
	depth: number;
	cost: number;
}

export interface SearchOptions<T> {
	maxNodes?: number;
	maxDepth?: number;
	shouldExpand?: (visit: Visit<T>) => boolean;
}

class MinHeap<T> {
	private readonly items: { priority: number; value: T }[] = [];

	get size(): number {
		return this.items.length;
	}

	push(value: T, priority: number) {
		this.items.push({ priority, value });
		this.siftUp(this.items.length - 1);
	}

	pop(): T | undefined {
		if (this.items.length === 0) return undefined;
		const top = this.items[0].value;
		const last = this.items.pop()!;
		if (this.items.length > 0) {
			this.items[0] = last;
			this.siftDown(0);
		}
		return top;
	}

	private siftUp(index: number) {
		while (index > 0) {
			const parent = (index - 1) >> 1;
			if (this.items[parent].priority <= this.items[index].priority) break;
			[this.items[parent], this.items[index]] = [
				this.items[index],
				this.items[parent],
			];
			index = parent;
		}
	}

	private siftDown(index: number) {
		while (true) {
			const left = (index << 1) + 1;
			const right = left + 1;
			let smallest = index;
			if (
				left < this.items.length &&
				this.items[left].priority < this.items[smallest].priority
			)
				smallest = left;
			if (
				right < this.items.length &&
				this.items[right].priority < this.items[smallest].priority
			)
				smallest = right;
			if (smallest === index) break;
			[this.items[index], this.items[smallest]] = [
				this.items[smallest],
				this.items[index],
			];
			index = smallest;
		}
	}
}

function toStarts<T>(start: T | Iterable<T>): T[] {
	if (start !== null && typeof start === "object" && Symbol.iterator in start)
		return [...(start as Iterable<T>)];
	return [start as T];
}

function resolveOptions<T>(
	options?: number | SearchOptions<T>,
): SearchOptions<T> {
	return typeof options === "number" ? { maxNodes: options } : (options ?? {});
}

export class GraphSearch<T> {
	constructor(
		readonly neighboursOf: (node: T) => Iterable<T>,
		readonly keyOf: (node: T) => string,
	) {}

	*breadthFirst(
		start: T | Iterable<T>,
		options?: number | SearchOptions<T>,
	): Generator<Visit<T>> {
		const {
			maxNodes = Infinity,
			maxDepth = Infinity,
			shouldExpand,
		} = resolveOptions(options);
		const seen = new Set<string>();
		const queue: Visit<T>[] = [];

		for (const node of toStarts(start)) {
			const key = this.keyOf(node);
			if (seen.has(key) || seen.size >= maxNodes) continue;
			seen.add(key);
			queue.push({ node, depth: 0, cost: 0 });
		}

		for (let i = 0; i < queue.length; i++) {
			const visit = queue[i];
			yield visit;
			if (visit.depth >= maxDepth) continue;
			if (shouldExpand && !shouldExpand(visit)) continue;

			for (const node of this.neighboursOf(visit.node)) {
				const key = this.keyOf(node);
				if (seen.has(key) || seen.size >= maxNodes) continue;
				seen.add(key);
				queue.push({
					node,
					previous: visit,
					depth: visit.depth + 1,
					cost: visit.cost + 1,
				});
			}
		}
	}

	*depthFirst(
		start: T | Iterable<T>,
		options?: number | SearchOptions<T>,
	): Generator<Visit<T>> {
		const {
			maxNodes = Infinity,
			maxDepth = Infinity,
			shouldExpand,
		} = resolveOptions(options);
		const seen = new Set<string>();
		const stack: Visit<T>[] = toStarts(start)
			.reverse()
			.map((node) => ({ node, depth: 0, cost: 0 }));

		while (stack.length > 0 && seen.size < maxNodes) {
			const visit = stack.pop()!;
			const visitKey = this.keyOf(visit.node);
			if (seen.has(visitKey)) continue;
			seen.add(visitKey);
			yield visit;

			if (visit.depth >= maxDepth) continue;
			if (shouldExpand && !shouldExpand(visit)) continue;

			const neighbours = [...this.neighboursOf(visit.node)];
			for (let i = neighbours.length - 1; i >= 0; i--) {
				const node = neighbours[i];
				if (seen.has(this.keyOf(node))) continue;
				stack.push({
					node,
					previous: visit,
					depth: visit.depth + 1,
					cost: visit.cost + 1,
				});
			}
		}
	}

	bestFirst(
		start: T | Iterable<T>,
		costOf: (from: Visit<T>, to: T) => number,
		options?: number | SearchOptions<T>,
	): Generator<Visit<T>> {
		return this.weightedSearch(start, costOf, () => 0, options);
	}

	aStar(
		start: T | Iterable<T>,
		isGoal: (node: T) => boolean,
		costOf: (from: Visit<T>, to: T) => number,
		heuristic: (node: T) => number,
		options?: number | SearchOptions<T>,
	): Visit<T> | undefined {
		for (const visit of this.weightedSearch(start, costOf, heuristic, options))
			if (isGoal(visit.node)) return visit;
		return undefined;
	}

	findPath(
		start: T | Iterable<T>,
		isGoal: (node: T) => boolean,
		options?: number | SearchOptions<T>,
	): T[] | undefined {
		for (const visit of this.breadthFirst(start, options))
			if (isGoal(visit.node)) return GraphSearch.nodesTo(visit);
		return undefined;
	}

	connectedComponent(
		start: T | Iterable<T>,
		options?: number | SearchOptions<T>,
	): T[] {
		const nodes: T[] = [];
		for (const visit of this.breadthFirst(start, options))
			nodes.push(visit.node);
		return nodes;
	}

	private *weightedSearch(
		start: T | Iterable<T>,
		costOf: (from: Visit<T>, to: T) => number,
		heuristic: (node: T) => number,
		options?: number | SearchOptions<T>,
	): Generator<Visit<T>> {
		const {
			maxNodes = Infinity,
			maxDepth = Infinity,
			shouldExpand,
		} = resolveOptions(options);
		const settled = new Set<string>();
		const bestCost = new Map<string, number>();
		const frontier = new MinHeap<Visit<T>>();

		for (const node of toStarts(start)) {
			const key = this.keyOf(node);
			if (bestCost.has(key)) continue;
			bestCost.set(key, 0);
			frontier.push({ node, depth: 0, cost: 0 }, heuristic(node));
		}

		while (frontier.size > 0 && settled.size < maxNodes) {
			const visit = frontier.pop()!;
			const visitKey = this.keyOf(visit.node);
			if (settled.has(visitKey)) continue;
			settled.add(visitKey);
			yield visit;

			if (visit.depth >= maxDepth) continue;
			if (shouldExpand && !shouldExpand(visit)) continue;

			for (const node of this.neighboursOf(visit.node)) {
				const key = this.keyOf(node);
				if (settled.has(key)) continue;
				const nextCost = visit.cost + costOf(visit, node);
				if (nextCost < (bestCost.get(key) ?? Infinity)) {
					bestCost.set(key, nextCost);
					frontier.push(
						{ node, previous: visit, depth: visit.depth + 1, cost: nextCost },
						nextCost + heuristic(node),
					);
				}
			}
		}
	}

	static pathTo<T>(visit: Visit<T>): Visit<T>[] {
		const path: Visit<T>[] = [];
		for (let step: Visit<T> | undefined = visit; step; step = step.previous)
			path.push(step);
		return path.reverse();
	}

	static nodesTo<T>(visit: Visit<T>): T[] {
		return GraphSearch.pathTo(visit).map((v) => v.node);
	}
}
