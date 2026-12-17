/**
 * Default Connect server, baked in at build time.
 * Set `VITE_HOSTED_URL` when a hosted origin exists. Until then the field
 * starts at the local web dev origin.
 */
export const HOSTED_SERVER_URL = hostedUrl(import.meta.env.VITE_HOSTED_URL);

function hostedUrl(value: string | undefined): string {
  if (value !== undefined && value.trim().length > 0) {
    return value.trim();
  }
  return "http://127.0.0.1:3314";
}
