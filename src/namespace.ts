/**
 * Configuration for minecraft-utils package.
 * This allows consumers to set a custom namespace for their project.
 */

let currentNamespace: string = "starktma"; // Default namespace

/**
 * Sets the namespace for this package instance.
 * This should be called once at the beginning of your application.
 *
 * @param namespace - The namespace to use for this package
 *
 * @example
 * ```typescript
 * import { setNamespace } from "@starktma/minecraft-utils";
 *
 * // Set your custom namespace
 * setNamespace("myproject");
 * ```
 */
export function setNamespace(namespace: string): void {
	if (!namespace || typeof namespace !== "string") {
		throw new Error("Namespace must be a non-empty string");
	}
	currentNamespace = namespace;
}

/**
 * Gets the current namespace.
 *
 * @returns The current namespace
 */
export function getNamespace(): string {
	return currentNamespace;
}

/**
 * Prefixes an identifier with the configured namespace if it does not already include one.
 *
 * @param id - The identifier to namespace (e.g. `"stone"` or `"minecraft:stone"`)
 * @returns The namespaced identifier
 */
export function namespaced(id: string): string {
	return id.includes(":") ? id : `${currentNamespace}:${id}`;
}
