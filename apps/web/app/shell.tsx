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

export function ShellNav({ productName }: { productName: string }) {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
  }, []);
  return (
    <nav className="shell-nav" data-hydrated={hydrated ? "yes" : "no"}>
      <strong>{productName}</strong>
      <Link href="/">Chat</Link>
      <Link href="/inbox">Inbox</Link>
      <Link href="/slips">Slips</Link>
      <Link href="/bank">Bank</Link>
      <Link href="/returns/vat201">VAT201</Link>
      <Link href="/returns/emp201">EMP201</Link>
      <Link href="/reports">Reports</Link>
      <Link href="/audit">Audit</Link>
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

export function useCaller(): {
  signedIn: "unknown" | "in" | "out";
  canApprove: boolean;
} {
  const [signedIn, setSignedIn] = useState<"unknown" | "in" | "out">("unknown");
  const [canApprove, setCanApprove] = useState(true);
  useEffect(() => {
    void fetch("/api/session")
      .then(async (response) => {
        if (!response.ok) {
          setSignedIn("out");
          return;
        }
        const body = (await response.json()) as { role?: string };
        setSignedIn("in");
        setCanApprove(body.role !== "accountant");
      })
      .catch(() => {
        setSignedIn("out");
      });
  }, []);
  return { signedIn, canApprove };
}

export function ScreenView({
  response,
  onAction,
  canApprove = true,
}: {
  response: string;
  onAction: (event: { type: string; params: Record<string, unknown> }) => void;
  canApprove?: boolean;
}) {
  const host: LibraryHost = {
    ...defaultLibraryHost,
    formatMoney,
    canApprove,
  };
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
