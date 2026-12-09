/** Raised when a pack cannot produce the requested country-specific result. */
export class PackCapabilityError extends Error {
  constructor(capability: string) {
    super(`${capability} is not part of this milestone`);
    this.name = "PackCapabilityError";
  }
}
