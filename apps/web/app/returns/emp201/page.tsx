"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ScreenView, useCaller } from "../../shell";

/** EMP201 draft from payroll totals the caller types. Nothing is filed. */
export default function Emp201Page() {
  const { signedIn } = useCaller();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [lang, setLang] = useState("");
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
    const response = await fetch("/api/returns/emp201", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        period_end: String(data.get("period_end")),
        paye_cents: Number(data.get("paye")),
        uif_cents: Number(data.get("uif")),
        sdl_cents: Number(data.get("sdl")),
      }),
    });
    const body = (await response.json()) as { lang?: string; error?: string };
    if (!response.ok || body.lang === undefined) {
      setNotice(body.error ?? "The draft was not created");
      return;
    }
    setNotice("");
    setLang(body.lang);
  }

  return (
    <main>
      <h1>EMP201</h1>
      <form
        ref={formRef}
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <label htmlFor="period-end">Period end</label>
        <input id="period-end" name="period_end" defaultValue="2026-03-31" />
        <label htmlFor="paye">PAYE cents</label>
        <input id="paye" name="paye" type="number" defaultValue={100_000} />
        <label htmlFor="uif">UIF cents</label>
        <input id="uif" name="uif" type="number" defaultValue={2_000} />
        <label htmlFor="sdl">SDL cents</label>
        <input id="sdl" name="sdl" type="number" defaultValue={1_000} />
        <button
          type="button"
          onClick={() => {
            void onSubmit();
          }}
        >
          Draft EMP201
        </button>
      </form>
      {notice.length > 0 ? <p className="notice">{notice}</p> : null}
      {lang.length > 0 ? (
        <ScreenView
          response={lang}
          canApprove={false}
          onAction={() => undefined}
        />
      ) : null}
    </main>
  );
}
