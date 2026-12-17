"use client";

import { useState, type FormEvent } from "react";

import { goTo } from "../nav.js";
import { useApi } from "../providers.js";

/** Email code sign-in. The code is delivered by the auth plugin. */
export function SignInPage() {
  const api = useApi();
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [sent, setSent] = useState(false);
  const [notice, setNotice] = useState("");

  async function requestCode(event: FormEvent): Promise<void> {
    event.preventDefault();
    const response = await api.sendOtp(email);
    if (!response.ok) {
      setNotice("The code could not be sent");
      return;
    }
    setSent(true);
    setNotice("Enter the code from your email.");
  }

  async function signIn(event: FormEvent): Promise<void> {
    event.preventDefault();
    const response = await api.signInWithOtp(email, otp);
    if (!response.ok) {
      setNotice("That code was not accepted");
      return;
    }
    goTo("/");
  }

  return (
    <main>
      <h1>Sign in</h1>
      {sent ? (
        <form
          className="stack"
          onSubmit={(event) => {
            void signIn(event);
          }}
        >
          <label htmlFor="otp">Code</label>
          <input
            id="otp"
            name="otp"
            value={otp}
            onChange={(event) => {
              setOtp(event.target.value);
            }}
          />
          <button type="submit">Continue</button>
        </form>
      ) : (
        <form
          className="stack"
          onSubmit={(event) => {
            void requestCode(event);
          }}
        >
          <label htmlFor="email">Email</label>
          <input
            id="email"
            name="email"
            type="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
          />
          <button type="submit">Email me a code</button>
        </form>
      )}
      {notice.length > 0 ? <p className="notice">{notice}</p> : null}
    </main>
  );
}
