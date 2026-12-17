"use client";

import { useEffect, useState } from "react";

import { useApi } from "../providers.js";

type PublicClient = {
  client_id?: string;
  client_name?: string;
  redirect_uris?: string[];
};

/**
 * OAuth consent. The client name is a claim from the client, so the page
 * shows the client id host as the identity and the name beside it.
 */
export function ConsentScreen({
  clientId,
  redirectUri,
  scope,
  oauthQuery,
}: {
  clientId: string;
  redirectUri: string;
  scope: string;
  oauthQuery: string;
}) {
  const api = useApi();
  const [clientName, setClientName] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (clientId.length === 0) {
      return;
    }
    void api
      .publicClient(clientId)
      .then(async (response) => {
        if (!response.ok) {
          return;
        }
        const body = (await response.json()) as PublicClient;
        setClientName(body.client_name ?? "");
      })
      .catch(() => {
        setClientName("");
      });
  }, [api, clientId]);

  async function choose(accept: boolean): Promise<void> {
    const response = await api.submitConsent({
      accept,
      oauth_query: oauthQuery,
    });
    if (!response.ok) {
      setNotice("Consent was not recorded");
      return;
    }
    const body = (await response.json()) as { url?: string };
    if (typeof body.url === "string" && body.url.length > 0) {
      window.location.assign(body.url);
      return;
    }
    setNotice("Consent was not recorded");
  }

  const host = clientHost(clientId);

  return (
    <main>
      <h1>Allow this client</h1>
      <p>
        Client id host: <strong>{host.length > 0 ? host : "unknown"}</strong>
      </p>
      {clientId.length > 0 ? <p>Client id: {clientId}</p> : null}
      {redirectUri.length > 0 ? <p>Redirect: {redirectUri}</p> : null}
      <p>Scopes: {scope.length > 0 ? scope : "the scopes in this request"}</p>
      {clientName.length > 0 ? (
        <p>Name supplied by the client: {clientName}</p>
      ) : null}
      <div className="stack">
        <button
          type="button"
          onClick={() => {
            void choose(true);
          }}
        >
          Allow
        </button>
        <button
          type="button"
          onClick={() => {
            void choose(false);
          }}
        >
          Deny
        </button>
      </div>
      {notice.length > 0 ? <p className="notice">{notice}</p> : null}
    </main>
  );
}

function clientHost(clientId: string): string {
  try {
    return new URL(clientId).host;
  } catch {
    return "";
  }
}
