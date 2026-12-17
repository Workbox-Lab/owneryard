"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { runCardAction, ScreenView, useCaller } from "../shell";

type Listed = {
  proposal_id: string;
  kind: string;
  status: string;
};

/** Approvals inbox. Cards load their totals from the server. */
export default function InboxPage() {
  const { signedIn, canApprove } = useCaller();
  const router = useRouter();
  const [lang, setLang] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (signedIn !== "in") {
      return;
    }
    void fetch("/api/proposals?status=pending")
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
  }, [signedIn, notice]);

  useEffect(() => {
    if (signedIn === "out") {
      router.push("/sign-in");
    }
  }, [signedIn, router]);

  return (
    <main>
      <h1>Inbox</h1>
      {notice.length > 0 ? <p className="notice">{notice}</p> : null}
      {lang.length > 0 ? (
        <ScreenView
          response={lang}
          canApprove={canApprove}
          onAction={(event) => {
            void runCardAction(event).then((next) => {
              setNotice(next.length > 0 ? next : "Updated");
              setLang("");
            });
          }}
        />
      ) : null}
    </main>
  );
}
