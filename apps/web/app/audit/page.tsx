"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { ScreenView, useCaller } from "../shell";

const lang = `root = Screen("Audit", [audit])
audit = AuditTimeline()`;

/** Read-only audit log. Owners and accountants can open it. */
export default function AuditPage() {
  const { signedIn } = useCaller();
  const router = useRouter();

  useEffect(() => {
    if (signedIn === "out") {
      router.push("/sign-in");
    }
  }, [signedIn, router]);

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
