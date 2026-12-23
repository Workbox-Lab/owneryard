import { useEffect, useState } from "react";

import {
  checkUpdate,
  installUpdate,
  loadUpdateChannel,
  saveUpdateChannel,
  type UpdateReport,
} from "./bridge";

/** Update check, channel choice, and the restart prompt. */
export function UpdatePanel() {
  const [channel, setChannel] = useState("stable");
  const [report, setReport] = useState<UpdateReport | null>(null);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);

  async function refresh(): Promise<void> {
    setPending(true);
    try {
      setChannel(await loadUpdateChannel());
      setReport(await checkUpdate());
      setNotice("");
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(
      () => {
        void refresh();
      },
      24 * 60 * 60 * 1000,
    );
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  async function onChannel(value: string): Promise<void> {
    setPending(true);
    try {
      setChannel(await saveUpdateChannel(value));
      setReport(await checkUpdate());
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  async function onInstall(): Promise<void> {
    setPending(true);
    try {
      const result = await installUpdate();
      setReport(result);
      setNotice(result.message);
    } catch (error: unknown) {
      setNotice(message(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="stack">
      <h2>Updates</h2>
      <label htmlFor="update-channel">
        Channel
        <select
          id="update-channel"
          value={channel}
          disabled={pending}
          onChange={(event) => {
            void onChannel(event.target.value);
          }}
        >
          <option value="stable">Stable</option>
          <option value="beta">Beta</option>
        </select>
      </label>
      {report !== null && report.message.length > 0 ? (
        <p>{report.message}</p>
      ) : null}
      <div className="row">
        <button type="button" disabled={pending} onClick={() => void refresh()}>
          Check for updates
        </button>
        {report?.available ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => void onInstall()}
          >
            Restart to update
          </button>
        ) : null}
      </div>
      {notice.length > 0 ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}
    </section>
  );
}

function message(error: unknown): string {
  if (typeof error === "string" && error.length > 0) {
    return error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "The update check failed.";
}
