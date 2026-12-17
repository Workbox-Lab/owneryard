"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { useSignedIn } from "../shell";

type ModelRoute = {
  provider: string;
  baseUrl: string;
  model: string;
};

type Settings = {
  ledger: { baseUrl: string; apiKeyLast4: string | null };
  models: { chat: ModelRoute; vision: ModelRoute };
  team: { email: string; role: string }[];
  agentApprovalMode: "out_of_band" | "elicitation" | "mcp_app";
};

const emptyRoute: ModelRoute = {
  provider: "openai-compatible",
  baseUrl: "",
  model: "",
};

/** Ledger URL and key, model routes, and the team. Keys are write-only. */
export default function SettingsPage() {
  const signedIn = useSignedIn();
  const router = useRouter();
  const [ledgerUrl, setLedgerUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [last4, setLast4] = useState<string | null>(null);
  const [chat, setChat] = useState<ModelRoute>(emptyRoute);
  const [vision, setVision] = useState<ModelRoute>(emptyRoute);
  const [team, setTeam] = useState<{ email: string; role: string }[]>([]);
  const [memberEmail, setMemberEmail] = useState("");
  const [memberRole, setMemberRole] = useState("staff");
  const [approvalMode, setApprovalMode] = useState<
    "out_of_band" | "elicitation" | "mcp_app"
  >("out_of_band");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (signedIn !== "in") {
      return;
    }
    void fetch("/api/settings")
      .then((response) => response.json())
      .then((body: Settings) => {
        setLedgerUrl(body.ledger.baseUrl);
        setLast4(body.ledger.apiKeyLast4);
        setChat(body.models.chat);
        setVision(body.models.vision);
        setTeam(body.team);
        setApprovalMode(body.agentApprovalMode);
      });
  }, [signedIn]);

  useEffect(() => {
    if (signedIn === "out") {
      router.push("/sign-in");
    }
  }, [signedIn, router]);

  async function save(): Promise<void> {
    const response = await fetch("/api/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ledger: {
          baseUrl: ledgerUrl,
          ...(apiKey.length > 0 ? { apiKey } : {}),
        },
        models: { chat, vision },
        team,
        agent_approval_mode: approvalMode,
      }),
    });
    if (!response.ok) {
      setNotice("Settings were not saved");
      return;
    }
    const body = (await response.json()) as Settings;
    setLast4(body.ledger.apiKeyLast4);
    setApiKey("");
    setNotice(
      body.ledger.apiKeyLast4 === null
        ? "Saved"
        : `Saved. Key ending ${body.ledger.apiKeyLast4}`,
    );
  }

  return (
    <main>
      <h1>Settings</h1>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2>Ledger</h2>
        <label htmlFor="ledger-url">Base URL</label>
        <input
          id="ledger-url"
          value={ledgerUrl}
          onChange={(event) => {
            setLedgerUrl(event.target.value);
          }}
        />
        <label htmlFor="ledger-key">
          API key{last4 !== null ? ` (ending ${last4})` : ""}
        </label>
        <input
          id="ledger-key"
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(event) => {
            setApiKey(event.target.value);
          }}
        />
        <h2>Models</h2>
        <RouteFields label="Chat" value={chat} onChange={setChat} />
        <RouteFields label="Vision" value={vision} onChange={setVision} />
        <h2>Agent approval</h2>
        <p>
          <Link href="/clients">OAuth clients</Link>
        </p>
        <label htmlFor="approval-mode">How an external agent may approve</label>
        <select
          id="approval-mode"
          value={approvalMode}
          onChange={(event) => {
            const value = event.target.value;
            if (
              value === "out_of_band" ||
              value === "elicitation" ||
              value === "mcp_app"
            ) {
              setApprovalMode(value);
            }
          }}
        >
          <option value="out_of_band">out of band</option>
          <option value="elicitation">elicitation</option>
          <option value="mcp_app">mcp app</option>
        </select>
        <h2>Team</h2>
        <ul>
          {team.map((member) => (
            <li key={member.email}>
              {member.email} · {member.role}
            </li>
          ))}
        </ul>
        <label htmlFor="member-email">Email</label>
        <input
          id="member-email"
          value={memberEmail}
          onChange={(event) => {
            setMemberEmail(event.target.value);
          }}
        />
        <label htmlFor="member-role">Role</label>
        <select
          id="member-role"
          value={memberRole}
          onChange={(event) => {
            setMemberRole(event.target.value);
          }}
        >
          <option value="owner">owner</option>
          <option value="staff">staff</option>
          <option value="accountant">accountant</option>
        </select>
        <button
          type="button"
          onClick={() => {
            const email = memberEmail.trim();
            if (email.length === 0) {
              return;
            }
            setTeam((current) => [
              ...current.filter((member) => member.email !== email),
              { email, role: memberRole },
            ]);
            setMemberEmail("");
          }}
        >
          Add member
        </button>
        <button
          type="button"
          onClick={() => {
            void save();
          }}
        >
          Save
        </button>
      </form>
      {notice.length > 0 ? <p className="notice">{notice}</p> : null}
    </main>
  );
}

function RouteFields({
  label,
  value,
  onChange,
}: {
  label: string;
  value: ModelRoute;
  onChange: (next: ModelRoute) => void;
}) {
  const id = label.toLowerCase();
  return (
    <fieldset>
      <legend>{label}</legend>
      <label htmlFor={`${id}-provider`}>Provider</label>
      <select
        id={`${id}-provider`}
        value={value.provider}
        onChange={(event) => {
          onChange({ ...value, provider: event.target.value });
        }}
      >
        <option value="openai-compatible">openai-compatible</option>
        <option value="anthropic">anthropic</option>
        <option value="ollama">ollama</option>
      </select>
      <label htmlFor={`${id}-url`}>Base URL</label>
      <input
        id={`${id}-url`}
        value={value.baseUrl}
        onChange={(event) => {
          onChange({ ...value, baseUrl: event.target.value });
        }}
      />
      <label htmlFor={`${id}-model`}>Model</label>
      <input
        id={`${id}-model`}
        value={value.model}
        onChange={(event) => {
          onChange({ ...value, model: event.target.value });
        }}
      />
    </fieldset>
  );
}
