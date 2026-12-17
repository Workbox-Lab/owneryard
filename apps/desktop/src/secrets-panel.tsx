import { useEffect, useState, type FormEvent } from "react";

import {
  secretsDelete,
  secretsGet,
  secretsSet,
  secretsStatus,
  secretsUnlock,
  type SecretsStatus,
} from "./bridge";

/** Named secrets. The list of names is not available to this panel. */
export function SecretsPanel() {
  const [status, setStatus] = useState<SecretsStatus | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [name, setName] = useState("");
  const [secret, setSecret] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    void secretsStatus()
      .then(setStatus)
      .catch((error: unknown) => {
        setNotice(message(error));
      });
  }, []);

  async function unlock(event: FormEvent): Promise<void> {
    event.preventDefault();
    setPending(true);
    setNotice("");
    try {
      await secretsUnlock(passphrase);
      setPassphrase("");
      setStatus(await secretsStatus());
      setNotice("Secrets are unlocked.");
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    setPending(true);
    setNotice("");
    try {
      await secretsSet(name.trim(), secret);
      setSecret("");
      setNotice("Saved.");
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  async function readSecret(): Promise<void> {
    setPending(true);
    setNotice("");
    try {
      const value = await secretsGet(name.trim());
      setNotice(value);
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  async function remove(): Promise<void> {
    setPending(true);
    setNotice("");
    try {
      await secretsDelete(name.trim());
      setSecret("");
      setNotice("Deleted.");
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  const locked = status?.locked === true;

  return (
    <section className="stack">
      <h2>Secrets</h2>
      <p>{storeLabel(status)}</p>
      {locked ? (
        <form className="stack" onSubmit={(event) => void unlock(event)}>
          <label htmlFor="passphrase">Passphrase</label>
          <input
            id="passphrase"
            name="passphrase"
            type="password"
            autoComplete="off"
            value={passphrase}
            onChange={(event) => {
              setPassphrase(event.target.value);
            }}
          />
          <button type="submit" disabled={pending}>
            Unlock secrets
          </button>
        </form>
      ) : (
        <form className="stack" onSubmit={(event) => void save(event)}>
          <label htmlFor="secret-name">Name</label>
          <input
            id="secret-name"
            name="secretName"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
          <label htmlFor="secret-value">Secret</label>
          <input
            id="secret-value"
            name="secretValue"
            type="password"
            autoComplete="off"
            value={secret}
            onChange={(event) => {
              setSecret(event.target.value);
            }}
          />
          <div className="row">
            <button type="submit" disabled={pending}>
              Save
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void readSecret()}
            >
              Read
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void remove()}
            >
              Delete
            </button>
          </div>
        </form>
      )}
      {notice.length > 0 ? <p className="notice">{notice}</p> : null}
    </section>
  );
}

function storeLabel(status: SecretsStatus | null): string {
  if (status === null) {
    return "Checking the secret store…";
  }
  switch (status.kind) {
    case "secret-service":
      return "Stored in Secret Service.";
    case "file":
      return status.locked
        ? "Secret Service is not available. Set a passphrase to encrypt secrets on this computer."
        : "Stored in the passphrase file.";
    default: {
      const never: never = status.kind;
      return never;
    }
  }
}

function message(error: unknown): string {
  if (typeof error === "string" && error.length > 0) {
    return error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "The secret could not be saved";
}
