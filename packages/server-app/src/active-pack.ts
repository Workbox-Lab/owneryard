import type { CountryPack } from "@tallyhand/core";
import { zaPack } from "@tallyhand/country-za";

/** The pack this shell is running. Another country replaces this binding. */
export const activePack: CountryPack = zaPack;
