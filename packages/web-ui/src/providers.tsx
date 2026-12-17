"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

import { createApiClient, type ApiAuth, type ApiClient } from "./api.js";

const ApiContext = createContext<ApiClient | null>(null);
const MoneyContext = createContext<((minor: bigint) => string) | null>(null);

/**
 * Host wiring. Web passes an empty base URL and a cookie session. A desktop
 * host passes a loopback URL and a bearer token. `formatMoney` is the active
 * country pack's formatter.
 */
export function AppProviders({
  baseUrl = "",
  auth = { type: "cookie" },
  formatMoney,
  children,
}: {
  baseUrl?: string;
  auth?: ApiAuth;
  formatMoney: (minor: bigint) => string;
  children: ReactNode;
}) {
  const [client] = useState(() => createApiClient({ baseUrl, auth }));
  return (
    <ApiContext.Provider value={client}>
      <MoneyContext.Provider value={formatMoney}>
        {children}
      </MoneyContext.Provider>
    </ApiContext.Provider>
  );
}

/** The API client the host installed. */
export function useApi(): ApiClient {
  const client = useContext(ApiContext);
  if (client === null) {
    throw new Error("API client is missing");
  }
  return client;
}

/** Money formatter supplied by the host. */
export function useFormatMoney(): (minor: bigint) => string {
  const format = useContext(MoneyContext);
  if (format === null) {
    throw new Error("Money formatter is missing");
  }
  return format;
}
