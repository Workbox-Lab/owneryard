"use client";

import { ScreenView, useCaller, useGoToSignIn } from "../shell.js";

const lang = `root = Screen("Audit", [audit])
audit = AuditTimeline()`;

/** Read-only audit log. Owners and accountants can open it. */
export function AuditPage() {
  const { signedIn } = useCaller();
  useGoToSignIn(signedIn);

  return (
    <main>
      <h1>Audit</h1>
      {signedIn === "in" ? (
        <ScreenView
          response={lang}
          canApprove={false}
          onAction={() => undefined}
        />
      ) : null}
    </main>
  );
}
