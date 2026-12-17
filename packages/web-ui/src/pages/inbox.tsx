"use client";

import { useEffect, useState } from "react";

import { useApi } from "../providers.js";
import {
  runCardAction,
  ScreenView,
  useCaller,
  useGoToSignIn,
} from "../shell.js";

type Listed = {
  proposal_id: string;
  kind: string;
  status: string;
};

/** Approvals inbox. Cards load their totals from the server. */
export function InboxPage() {
  const api = useApi();
  const { signedIn, canApprove } = useCaller();
  const [lang, setLang] = useState("");
  const [notice, setNotice] = useState("");
  useGoToSignIn(signedIn);

  useEffect(() => {
    if (signedIn !== "in") {
      return;
    }
    void api
      .listProposals("pending")
      .then((response) => response.json())
      .then((body: { proposals?: Listed[] }) => {
        const proposals = body.proposals ?? [];
        if (proposals.length === 0) {
          setLang("");
          setNotice("No pending proposals.");
          return;
        }
        const names = proposals.map((_, index) => `card${index}`);
        const lines = [
          `root = Screen("Inbox", [${names.join(", ")}])`,
          ...proposals.map(
            (item, index) =>
              `${names[index]} = ProposalCard(${JSON.stringify(item.proposal_id)})`,
          ),
        ];
        setLang(lines.join("\n"));
        setNotice("");
      });
  }, [api, signedIn, notice]);

  return (
    <main>
      <h1>Inbox</h1>
      {notice.length > 0 ? <p className="notice">{notice}</p> : null}
      {lang.length > 0 ? (
        <ScreenView
          response={lang}
          canApprove={canApprove}
          onAction={(event) => {
            void runCardAction(api, event).then((next) => {
              setNotice(next.length > 0 ? next : "Updated");
              setLang("");
            });
          }}
        />
      ) : null}
    </main>
  );
}
