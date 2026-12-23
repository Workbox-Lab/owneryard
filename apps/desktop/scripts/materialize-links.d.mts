/** Replaces every symlink under `root` with a real copy of its target. */
export function materializeLinks(root: string): void;

/** Copies pnpm's hidden packages up to `node_modules`. */
export function hoistHiddenPackages(appDir: string): void;
