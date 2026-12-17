"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { formatMoney } from "../../src/format-money";
import { useCaller } from "../shell";

type Row = { label?: string; amount_cents?: number };

/** Profit and loss through the read-only tool proxy. */
export default function ReportsPage() {
  const { signedIn } = useCaller();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (signedIn === "out") {
      router.push("/sign-in");
    }
  }, [signedIn, router]);

  async function onSubmit(): Promise<void> {
    const form = formRef.current;
    if (form === null) {
      return;
    }
    const data = new FormData(form);
    const response = await fetch("/api/mcp-proxy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "report_profit_loss",
        arguments: {
          from: String(data.get("from")),
          to: String(data.get("to")),
        },
      }),
    });
    const body = (await response.json()) as {
      error?: string;
      is_error?: boolean;
      structured?: { rows?: Row[] };
    };
    if (!response.ok || body.is_error === true) {
      setNotice(body.error ?? "The report was not loaded");
      return;
    }
    setNotice("");
    setRows(body.structured?.rows ?? []);
  }

  return (
    <main>
      <h1>Reports</h1>
      <form
        ref={formRef}
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <label htmlFor="from">From</label>
        <input id="from" name="from" defaultValue="2026-03-01" />
        <label htmlFor="to">To</label>
        <input id="to" name="to" defaultValue="2026-03-31" />
        <button
          type="button"
          onClick={() => {
            void onSubmit();
          }}
        >
          Load profit and loss
        </button>
      </form>
      {notice.length > 0 ? <p className="notice">{notice}</p> : null}
      {rows.length > 0 ? (
        <table>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td>
                  {typeof row.amount_cents === "number"
                    ? formatMoney(BigInt(row.amount_cents))
                    : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </main>
  );
}
