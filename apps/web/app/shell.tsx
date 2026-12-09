"use client";

import { Renderer } from "@openuidev/react-lang";
import {
  defaultLibraryHost,
  LibraryHostProvider,
  tallyhandLibrary,
  type LibraryHost,
} from "@tallyhand/ui-library";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { formatMoney } from "../src/format-money";

const host: LibraryHost = {
  ...defaultLibraryHost,
  formatMoney,
};

export function ShellNav({ productName }: { productName: string }) {
  const router = useRouter();
  return (
    <nav className="shell-nav">
      <strong>{productName}</strong>
      <Link href="/">Chat</Link>
      <Link href="/inbox">Inbox</Link>
      <Link href="/settings">Settings</Link>
      <button
        type="button"
        onClick={() => {
          void fetch("/api/auth/sign-out", { method: "POST" }).then(() => {
            router.push("/sign-in");
            router.refresh();
          });
        }}
      >
        Sign out
      </button>
    </nav>
  );
}

export function useSignedIn(): "unknown" | "in" | "out" {
  const [state, setState] = useState<"unknown" | "in" | "out">("unknown");
  useEffect(() => {
    void fetch("/api/session").then((response) => {
      setState(response.ok ? "in" : "out");
    });
  }, []);
  return state;
}

export function ScreenView({
  response,
  onAction,
}: {
  response: string;
  onAction: (event: { type: string; params: Record<string, unknown> }) => void;
}) {
  return (
    <LibraryHostProvider host={host}>
      <Renderer
        response={response}
        library={tallyhandLibrary}
        publishObservability={false}
        onAction={(event) => {
          onAction({ type: event.type, params: event.params });
        }}
      />
    </LibraryHostProvider>
  );
}

/** Approve and reject use the hash stored on the proposal, not a model amount. */
export async function runCardAction(event: {
  type: string;
  params: Record<string, unknown>;
}): Promise<string> {
  const id =
    typeof event.params.proposalId === "string" ? event.params.proposalId : "";
  if (event.type === "Ask") {
    return typeof event.params.text === "string" ? event.params.text : "";
  }
  if (id.length === 0) {
    return "";
  }
  if (event.type === "Approve") {
    const loaded = await fetch(`/api/proposals/${encodeURIComponent(id)}`);
    if (!loaded.ok) {
      return "The proposal could not be loaded";
    }
    const proposal = (await loaded.json()) as { preview_hash?: string };
    const approved = await fetch(
      `/api/proposals/${encodeURIComponent(id)}/approve`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ preview_hash: proposal.preview_hash }),
      },
    );
    return approved.ok ? "Approved" : "Approval failed";
  }
  if (event.type === "Reject") {
    const reason =
      typeof event.params.reason === "string" ? event.params.reason : "";
    const rejected = await fetch(
      `/api/proposals/${encodeURIComponent(id)}/reject`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(reason.length > 0 ? { reason } : {}),
      },
    );
    return rejected.ok ? "Rejected" : "Rejection failed";
  }
  return "";
}
