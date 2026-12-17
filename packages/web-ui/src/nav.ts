/** Full navigation. The UI package does not depend on a router. */
export function goTo(path: string): void {
  window.location.assign(path);
}
