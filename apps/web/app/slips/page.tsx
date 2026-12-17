"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { runCardAction, ScreenView, useCaller } from "../shell";

/** Upload a slip, review extracted fields, then approve the expense. */
export default function SlipsPage() {
  const { signedIn, canApprove } = useCaller();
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
    const file = new FormData(form).get("slip");
    if (!(file instanceof File) || file.size === 0) {
      setNotice("Choose a slip image");
      return;
    }
    const bytes = await fileToBase64(file);
    const response = await fetch("/api/slips", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        filename: file.name,
        mime: file.type.length > 0 ? file.type : "image/png",
        bytes_base64: bytes,
      }),
    });
    const body = (await response.json()) as { lang?: string; error?: string };
    if (!response.ok || body.lang === undefined) {
      setNotice(body.error ?? "The slip was not reviewed");
      return;
    }
    setNotice("");
    setLang(body.lang);
  }

  return (
    <main>
      <h1>Slips</h1>
      <form
        ref={formRef}
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <label htmlFor="slip">Slip image</label>
        <input id="slip" name="slip" type="file" accept="image/*" />
        <button
          type="button"
          onClick={() => {
            void onSubmit();
          }}
        >
          Review slip
        </button>
      </form>
      {notice.length > 0 ? <p className="notice">{notice}</p> : null}
      {lang.length > 0 ? (
        <ScreenView
          response={lang}
          canApprove={canApprove}
          onAction={(event) => {
            void runCardAction(event).then((next) => {
              if (next.length > 0) {
                setNotice(next);
              }
            });
          }}
        />
      ) : null}
    </main>
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== "string") {
        reject(new Error("Could not read the file"));
        return;
      }
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => {
      reject(new Error("Could not read the file"));
    };
    reader.readAsDataURL(file);
  });
}
