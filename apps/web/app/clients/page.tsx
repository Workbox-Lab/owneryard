"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { useSignedIn } from "../shell";

type OAuthClient = {
  client_id: string;
  client_name?: string;
  redirect_uris?: string[];
  token_endpoint_auth_method?: string;
};

/** Registered OAuth clients for the signed-in user. Public clients use PKCE. */
export default function ClientsPage() {
  const signedIn = useSignedIn();
  const router = useRouter();
  const [clients, setClients] = useState<OAuthClient[]>([]);
  const [name, setName] = useState("");
  const [redirectUri, setRedirectUri] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (signedIn === "out") {
      router.push("/sign-in");
    }
  }, [signedIn, router]);

  useEffect(() => {
    if (signedIn !== "in") {
      return;
    }
    void load(setClients, setNotice);
  }, [signedIn]);

  async function create(event: FormEvent): Promise<void> {
    event.preventDefault();
    const response = await fetch("/api/auth/oauth2/create-client", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: name,
        redirect_uris: [redirectUri],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code"],
        response_types: ["code"],
      }),
    });
    if (!response.ok) {
      setNotice("The client was not created");
      return;
    }
    setName("");
    setRedirectUri("");
    setNotice("Client created. It has no secret. Use PKCE S256.");
    await load(setClients, setNotice);
  }

  async function remove(clientId: string): Promise<void> {
    const response = await fetch("/api/auth/oauth2/delete-client", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_id: clientId }),
    });
    if (!response.ok) {
      setNotice("The client was not deleted");
      return;
    }
    setNotice("Client deleted");
    await load(setClients, setNotice);
  }

  return (
    <main>
      <h1>OAuth clients</h1>
      <ul>
        {clients.map((client) => (
          <li key={client.client_id}>
            {client.client_name ?? client.client_id} · {client.client_id}
            <button
              type="button"
              onClick={() => {
                void remove(client.client_id);
              }}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
      <form
        className="stack"
        onSubmit={(event) => {
          void create(event);
        }}
      >
        <label htmlFor="client-name">Name</label>
        <input
          id="client-name"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <label htmlFor="redirect-uri">Redirect URI</label>
        <input
          id="redirect-uri"
          value={redirectUri}
          onChange={(event) => {
            setRedirectUri(event.target.value);
          }}
        />
        <button type="submit">Create public client</button>
      </form>
      {notice.length > 0 ? <p className="notice">{notice}</p> : null}
    </main>
  );
}

async function load(
  setClients: (clients: OAuthClient[]) => void,
  setNotice: (notice: string) => void,
): Promise<void> {
  const response = await fetch("/api/auth/oauth2/get-clients");
  if (!response.ok) {
    setNotice("Clients could not be loaded");
    return;
  }
  const body = (await response.json()) as OAuthClient[] | null;
  setClients(Array.isArray(body) ? body : []);
}
