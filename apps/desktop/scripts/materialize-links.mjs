import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";

/**
 * Replaces every symlink under `root` with a real copy of its target.
 * AppImage resource bundling drops symlinks, so the packed backend cannot
 * keep pnpm's linked `node_modules` layout.
 */
export function materializeLinks(root) {
  const entries = readdirSync(root);
  for (const name of entries) {
    const path = join(root, name);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) {
      const target = realpathSync(path);
      rmSync(path, { recursive: true, force: true });
      cpSync(target, path, { recursive: true, dereference: true });
      const copied = lstatSync(path);
      if (copied.isDirectory()) {
        materializeLinks(path);
      }
      continue;
    }
    if (stat.isDirectory()) {
      materializeLinks(path);
    }
  }
}

/**
 * Copies pnpm's hidden packages up to `node_modules` so a copied package can
 * still resolve its dependencies after the original symlink path is gone.
 */
export function hoistHiddenPackages(appDir) {
  const hidden = join(appDir, "node_modules", ".pnpm", "node_modules");
  const dest = join(appDir, "node_modules");
  if (!existsSync(hidden)) {
    return;
  }
  hoistInto(hidden, dest);
}

function hoistInto(from, to) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    if (name.startsWith(".")) {
      continue;
    }
    const source = join(from, name);
    const target = join(to, name);
    if (name.startsWith("@")) {
      hoistInto(realpathSync(source), target);
      continue;
    }
    if (existsSync(target)) {
      continue;
    }
    cpSync(realpathSync(source), target, {
      recursive: true,
      dereference: true,
    });
  }
}
