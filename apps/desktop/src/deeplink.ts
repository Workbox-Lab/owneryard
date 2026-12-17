import { PRODUCT_NAME } from "@tallyhand/config/product";

/** Custom-scheme callback. The scheme is the product name in lowercase. */
export function browserCallbackUrl(): string {
  return `${PRODUCT_NAME.toLowerCase()}://auth/callback`;
}
