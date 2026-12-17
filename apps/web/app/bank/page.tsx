"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ScreenView, useCaller } from "../shell";

type ImportBody = {
  lang?: string;
  error?: string;
  parsed_count?: number;
  duplicate_count?: number;
  new_count?: number;
};

/** Upload a statement and review the lines. Bulk approve follows the confidence floor. */
export default function BankPage() {
  const { signedIn, canApprove } = useCaller();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [lang, setLang] = useState("");
  const [notice, setNotice] = useState("");
  const [profile, setProfile] = useState("");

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
    const file = new FormData(form).get("statement");
    if (!(file instanceof File) || file.size === 0) {
      setNotice("Choose a statement file");
      return;
    }
    const content = await file.text();
    const response = await fetch("/api/bank-imports", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        content,
        ...(profile.trim().length > 0 ? { profile: profile.trim() } : {}),
      }),
    });
    const body = (await response.json()) as ImportBody;
    if (!response.ok || body.lang === undefined) {
      setNotice(body.error ?? "The statement was not reviewed");
      return;
    }
    setNotice(
      `${body.parsed_count ?? 0} parsed, ${body.new_count ?? 0} new, ${body.duplicate_count ?? 0} duplicates`,
    );
    setLang(body.lang);
  }

  return (
    <main>
      <h1>Bank import</h1>
      <form
        ref={formRef}
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <label htmlFor="profile">Profile id</label>
        <input
          id="profile"
          value={profile}
          onChange={(event) => {
            setProfile(event.target.value);
          }}
        />
        <label htmlFor="statement">Statement</label>
        <input
          id="statement"
          name="statement"
          type="file"
          accept=".csv,.ofx,text/csv"
        />
        <button
          type="button"
          onClick={() => {
            void onSubmit();
          }}
        >
          Review import
        </button>
      </form>
      {notice.length > 0 ? <p className="notice">{notice}</p> : null}
      {lang.length > 0 ? (
        <ScreenView
          response={lang}
          canApprove={canApprove}
          onAction={() => undefined}
        />
      ) : null}
    </main>
  );
}
