"use client";

import { formatMoney } from "@tallyhand/server-app/format-money";
import { AppProviders } from "@tallyhand/web-ui";
import type { ReactNode } from "react";

/**
 * Web host. Same origin, cookie session, and the country-pack money
 * formatter. A desktop host passes a loopback URL and a bearer token instead.
 */
export function WebProviders({ children }: { children: ReactNode }) {
  return (
    <AppProviders
      baseUrl=""
      auth={{ type: "cookie" }}
      formatMoney={formatMoney}
    >
      {children}
    </AppProviders>
  );
}
