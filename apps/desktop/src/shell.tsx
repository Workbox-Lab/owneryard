import { PRODUCT_NAME } from "@tallyhand/config/product";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState, type FormEvent } from "react";

import {
  beginBrowserSignIn,
  checkHealth,
  chooseLocal,
  loadConnection,
  openServer,
  startLocal,
} from "./bridge";
import { browserCallbackUrl } from "./deeplink";
import { HOSTED_SERVER_URL } from "./hosted-url";
import { LocalBooksPanel } from "./local-books";
import { LocalModelsPanel } from "./local-models";
import { SecretsPanel } from "./secrets-panel";
import { UpdatePanel } from "./update-panel";
import {
  launchStep,
  localNotice,
  nextStep,
  offlineView,
  profileName,
  remoteCapabilityPattern,
  type Connection,
  type NextStep,
} from "./connect";

const emptyConnection: Connection = {
  mode: "unset",
  activeProfileId: null,
  profiles: [],
  screens: [],
  allowedPattern: null,
};

/** First-launch picker, saved servers, and the offline read-only cache. */
export function Shell() {
  const [connection, setConnection] = useState<Connection>(emptyConnection);
  const [url, setUrl] = useState(HOSTED_SERVER_URL);
  const [name, setName] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [offline, setOffline] = useState(false);
  const [ready, setReady] = useState(false);
  const [localReady, setLocalReady] = useState(false);

  useEffect(() => {
    void getCurrentWindow()
      .setTitle(PRODUCT_NAME)
      .catch(() => undefined);
    const stay = new URLSearchParams(window.location.search).has("stay");
    void loadConnection()
      .then(async (loaded) => {
        setConnection(loaded);
        if (loaded.mode === "local") {
          const report = await startLocal();
          setNotice(localNotice(report));
          setLocalReady(report.running);
          setReady(true);
          return;
        }
        const active = loaded.profiles.find(
          (profile) => profile.id === loaded.activeProfileId,
        );
        if (stay || loaded.mode !== "connect" || active === undefined) {
          setReady(true);
          return;
        }
        setUrl(active.serverUrl);
        setName(active.name);
        const health = await checkHealth(active.serverUrl);
        const step = launchStep({
          health,
          online: navigator.onLine,
          hasCache: loaded.screens.length > 0,
        });
        await applyStep(step, active.serverUrl, active.name, health.reason);
      })
      .catch((error: unknown) => {
        setNotice(message(error));
        setReady(true);
      });
  }, []);

  async function applyStep(
    step: NextStep,
    serverUrl: string,
    serverName: string,
    reason: string,
  ): Promise<void> {
    switch (step) {
      case "navigate":
        await openServer(serverUrl, serverName);
        return;
      case "offline":
        setOffline(true);
        setNotice("");
        setReady(true);
        return;
      case "local": {
        const report = await startLocal();
        setNotice(localNotice(report));
        setLocalReady(report.running);
        setReady(true);
        return;
      }
      case "picker":
        setNotice(reason);
        setReady(true);
        return;
      default: {
        const unreachable: never = step;
        setNotice(unreachable);
        setReady(true);
      }
    }
  }

  async function connectTo(
    serverUrl: string,
    serverName: string,
  ): Promise<void> {
    setPending(true);
    setOffline(false);
    setNotice("");
    try {
      const health = await checkHealth(serverUrl);
      const step = nextStep({
        requested: "connect",
        health,
        online: navigator.onLine,
      });
      await applyStep(
        step,
        serverUrl,
        profileName(serverUrl, serverName),
        health.reason,
      );
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  function onConnect(event: FormEvent): void {
    event.preventDefault();
    void connectTo(url, name);
  }

  async function onBrowser(): Promise<void> {
    setPending(true);
    setNotice("");
    try {
      await beginBrowserSignIn(url, profileName(url, name));
      setNotice(
        `Finish sign-in in the browser. The app accepts ${browserCallbackUrl()}.`,
      );
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  async function onLocal(): Promise<void> {
    setPending(true);
    try {
      const saved = await chooseLocal();
      setConnection(saved);
      const step = nextStep({
        requested: "local",
        health: null,
        online: navigator.onLine,
      });
      await applyStep(step, url, name, "");
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  if (!ready) {
    return (
      <main>
        <h1>{PRODUCT_NAME}</h1>
        <p>Checking the saved server…</p>
      </main>
    );
  }

  if (offline) {
    const view = offlineView(connection.screens);
    return (
      <main>
        <h1>{PRODUCT_NAME}</h1>
        <p id="tallyhand-offline" className="notice">
          {view.notice}
        </p>
        {view.screens.length === 0 ? <p>No cached screens yet.</p> : null}
        {view.screens.map((screen) => (
          <section key={screen.name}>
            <h2>{screen.name}</h2>
            <pre>{screen.text}</pre>
          </section>
        ))}
        <div className="stack">
          <button type="button" disabled={view.approveDisabled}>
            Approve
          </button>
          <button type="button" disabled={view.proposeDisabled}>
            Propose
          </button>
          <button
            type="button"
            onClick={() => {
              setOffline(false);
            }}
          >
            Choose another server
          </button>
        </div>
      </main>
    );
  }

  const pattern = remoteCapabilityPattern(url);

  return (
    <main>
      <h1>{PRODUCT_NAME}</h1>
      <form className="stack" onSubmit={onConnect}>
        <h2>Connect to a server</h2>
        <label htmlFor="server-url">Server URL</label>
        <input
          id="server-url"
          name="serverUrl"
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
          }}
        />
        <label htmlFor="server-name">Name</label>
        <input
          id="server-name"
          name="serverName"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <button type="submit" disabled={pending}>
          Check server and sign in
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => void onBrowser()}
        >
          Sign in with browser
        </button>
        {pattern !== null ? (
          <p>A successful check limits native commands to {pattern}.</p>
        ) : null}
      </form>
      <p>
        <button type="button" disabled={pending} onClick={() => void onLocal()}>
          Use this computer (local)
        </button>
      </p>
      {notice.length > 0 ? (
        <p className="notice" role="alert">
          {notice}
        </p>
      ) : null}
      {connection.mode === "local" && localReady ? <LocalBooksPanel /> : null}
      {connection.mode === "local" ? <LocalModelsPanel /> : null}
      <UpdatePanel />
      <SecretsPanel />
      {connection.profiles.length > 0 ? (
        <section>
          <h2>Saved servers</h2>
          <ul className="stack">
            {connection.profiles.map((profile) => (
              <li key={profile.id} className="profile">
                <span>
                  {profile.name} · {profile.serverUrl}
                </span>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setUrl(profile.serverUrl);
                    setName(profile.name);
                    void connectTo(profile.serverUrl, profile.name);
                  }}
                >
                  Open
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}

function message(error: unknown): string {
  if (typeof error === "string" && error.length > 0) {
    return error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "The server could not be opened";
}
