"use client";

import { Renderer } from "@openuidev/react-lang";
import {
  defaultLibraryHost,
  LibraryHostProvider,
  tallyhandLibrary,
  type LibraryHost,
} from "@tallyhand/ui-library";
import { useEffect, useState } from "react";

import type { ApiClient } from "./api.js";
import { goTo } from "./nav.js";
import { useApi, useFormatMoney } from "./providers.js";

/** Sends a signed-out visitor to the sign-in screen. */
export function useGoToSignIn(signedIn: "unknown" | "in" | "out"): void {
  useEffect(() => {
    if (signedIn === "out") {
      goTo("/sign-in");
    }
  }, [signedIn]);
}

export function ShellNav({ productName }: { productName: string }) {
  const api = useApi();
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
  }, []);
  return (
    <nav className="shell-nav" data-hydrated={hydrated ? "yes" : "no"}>
      <strong>{productName}</strong>
      <a href="/">Chat</a>
      <a href="/inbox">Inbox</a>
      <a href="/slips">Slips</a>
      <a href="/bank">Bank</a>
      <a href="/returns/vat201">VAT201</a>
      <a href="/returns/emp201">EMP201</a>
      <a href="/reports">Reports</a>
      <a href="/audit">Audit</a>
      <a href="/settings">Settings</a>
      <button
        type="button"
        onClick={() => {
          void api.signOut().then(() => {
            goTo("/sign-in");
          });
        }}
      >
        Sign out
      </button>
    </nav>
  );
}

export function useSignedIn(): "unknown" | "in" | "out" {
  const api = useApi();
  const [state, setState] = useState<"unknown" | "in" | "out">("unknown");
  useEffect(() => {
    void api.session().then((response) => {
      setState(response.ok ? "in" : "out");
    });
  }, [api]);
  return state;
}

export function useCaller(): {
  signedIn: "unknown" | "in" | "out";
  canApprove: boolean;
} {
  const api = useApi();
  const [signedIn, setSignedIn] = useState<"unknown" | "in" | "out">("unknown");
  const [canApprove, setCanApprove] = useState(true);
  useEffect(() => {
    void api
      .session()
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
  }, [api]);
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
  const formatMoney = useFormatMoney();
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
export async function runCardAction(
  api: ApiClient,
  event: {
    type: string;
    params: Record<string, unknown>;
  },
): Promise<string> {
  const id =
    typeof event.params.proposalId === "string" ? event.params.proposalId : "";
  if (event.type === "Ask") {
    return typeof event.params.text === "string" ? event.params.text : "";
  }
  if (id.length === 0) {
    return "";
  }
  if (event.type === "Approve") {
    const loaded = await api.getProposal(id);
    if (!loaded.ok) {
      return "The proposal could not be loaded";
    }
    const proposal = (await loaded.json()) as { preview_hash?: string };
    const approved = await api.approveProposal(id, proposal.preview_hash);
    return approved.ok ? "Approved" : "Approval failed";
  }
  if (event.type === "Reject") {
    const reason =
      typeof event.params.reason === "string" ? event.params.reason : "";
    const rejected = await api.rejectProposal(id, reason);
    return rejected.ok ? "Rejected" : "Rejection failed";
  }
  return "";
}
