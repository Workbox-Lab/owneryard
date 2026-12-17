"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

type PublicClient = {
  client_id?: string;
  client_name?: string;
  redirect_uris?: string[];
};

/**
 * OAuth consent. The client name is a claim from the client, so the page
 * shows the client id host as the identity and the name beside it.
 */
function ConsentForm() {
  const params = useSearchParams();
  const clientId = params.get("client_id") ?? "";
  const redirectUri = params.get("redirect_uri") ?? "";
  const scope = params.get("scope") ?? "";
  const oauthQuery = params.toString();
  const [clientName, setClientName] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (clientId.length === 0) {
      return;
    }
    void fetch(
      `/api/auth/oauth2/public-client?client_id=${encodeURIComponent(clientId)}`,
    )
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
  }, [clientId]);

  async function choose(accept: boolean): Promise<void> {
    const response = await fetch("/api/auth/oauth2/consent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accept, oauth_query: oauthQuery }),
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

/** Consent, with a fallback while the query string is read. */
export default function ConsentPage() {
  return (
    <Suspense
      fallback={
        <main>
          <h1>Allow this client</h1>
        </main>
      }
    >
      <ConsentForm />
    </Suspense>
  );
}
