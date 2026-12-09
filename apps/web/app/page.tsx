"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { runCardAction, ScreenView, useSignedIn } from "./shell";

/** Prompt home. The reply is OpenUI Lang from the chat route. */
export default function HomePage() {
  const signedIn = useSignedIn();
  const router = useRouter();
  const [message, setMessage] = useState("Invoice Acme for consulting");
  const [lang, setLang] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (signedIn === "out") {
      router.push("/sign-in");
    }
  }, [signedIn, router]);

  async function send(text: string): Promise<void> {
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      return;
    }
    setPending(true);
    setNotice("");
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ thread_id: "home", message: trimmed }),
    });
    setPending(false);
    if (!response.ok) {
      setNotice("The chat could not be sent");
      return;
    }
    const body = (await response.json()) as { lang?: string };
    setLang(typeof body.lang === "string" ? body.lang : "");
  }

  return (
    <main>
      <h1>Chat</h1>
      <form
        className="shell-form"
        onSubmit={(event) => {
          event.preventDefault();
          void send(message);
        }}
      >
        <label htmlFor="prompt">Message</label>
        <textarea
          id="prompt"
          name="message"
          rows={4}
          value={message}
          onChange={(event) => {
            setMessage(event.target.value);
          }}
        />
        <button type="submit" disabled={pending}>
          Send
        </button>
      </form>
      {notice.length > 0 ? <p className="notice">{notice}</p> : null}
      {lang.length > 0 ? (
        <ScreenView
          response={lang}
          onAction={(event) => {
            void runCardAction(event).then((next) => {
              if (event.type === "Ask" && next.length > 0) {
                setMessage(next);
                void send(next);
                return;
              }
              setNotice(next);
            });
          }}
        />
      ) : null}
    </main>
  );
}
