/**
 * Feature switches read from the environment.
 *
 * `whatsapp` is Phase 1B (`WHATSAPP_ENABLED`). `mcpPublic` is Phase 2
 * (`MCP_PUBLIC_ENABLED`).
 */
export type FeatureFlags = {
  whatsapp: boolean;
  mcpPublic: boolean;
};

/** Build the feature-flag object from the parsed boolean env values. */
export function featureFlags(input: {
  whatsappEnabled: boolean;
  mcpPublicEnabled: boolean;
}): FeatureFlags {
  return {
    whatsapp: input.whatsappEnabled,
    mcpPublic: input.mcpPublicEnabled,
  };
}
