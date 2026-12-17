"use client";

import { useRef, useState } from "react";

import { useApi } from "../providers.js";
import {
  runCardAction,
  ScreenView,
  useCaller,
  useGoToSignIn,
} from "../shell.js";

/** Upload a slip, review extracted fields, then approve the expense. */
export function SlipsPage() {
  const api = useApi();
  const { signedIn, canApprove } = useCaller();
  const formRef = useRef<HTMLFormElement>(null);
  const [lang, setLang] = useState("");
  const [notice, setNotice] = useState("");
  useGoToSignIn(signedIn);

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
    const response = await api.uploadSlip({
      filename: file.name,
      mime: file.type.length > 0 ? file.type : "image/png",
      bytes_base64: bytes,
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
            void runCardAction(api, event).then((next) => {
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
