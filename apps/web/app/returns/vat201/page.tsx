"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ScreenView, useCaller } from "../../shell";

type TaxCode = { code: string; direction: string };

/** VAT201 draft. Blockers come from the country pack. Nothing is filed. */
export default function Vat201Page() {
  const { signedIn } = useCaller();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [codes, setCodes] = useState<TaxCode[]>([]);
  const [taxCode, setTaxCode] = useState("");
  const [lang, setLang] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (signedIn === "out") {
      router.push("/sign-in");
    }
  }, [signedIn, router]);

  useEffect(() => {
    if (signedIn !== "in") {
      return;
    }
    void fetch("/api/tax-codes")
      .then((response) => response.json())
      .then((body: { codes?: TaxCode[] }) => {
        const input = (body.codes ?? []).filter(
          (code) => code.direction === "input",
        );
        setCodes(input);
        const first = input[0];
        if (first !== undefined) {
          setTaxCode(first.code);
        }
      });
  }, [signedIn]);

  async function onSubmit(): Promise<void> {
    const form = formRef.current;
    if (form === null) {
      return;
    }
    const data = new FormData(form);
    const gross = Number(data.get("gross"));
    const response = await fetch("/api/returns/vat201", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        period_start: String(data.get("period_start")),
        period_end: String(data.get("period_end")),
        lines: [
          {
            tax_code: taxCode,
            invoice_date: String(data.get("invoice_date")),
            gross_cents: gross,
            evidence: String(data.get("evidence")),
            supplier_vat_number: String(data.get("supplier_vat") ?? ""),
          },
        ],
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
      <h1>VAT201</h1>
      <form
        ref={formRef}
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <label htmlFor="period-start">Period start</label>
        <input
          id="period-start"
          name="period_start"
          defaultValue="2026-03-01"
        />
        <label htmlFor="period-end">Period end</label>
        <input id="period-end" name="period_end" defaultValue="2026-03-31" />
        <label htmlFor="invoice-date">Invoice date</label>
        <input
          id="invoice-date"
          name="invoice_date"
          defaultValue="2026-03-10"
        />
        <label htmlFor="gross">Gross cents</label>
        <input id="gross" name="gross" type="number" defaultValue={600_000} />
        <label htmlFor="tax-code">Input tax code</label>
        <select
          id="tax-code"
          value={taxCode}
          onChange={(event) => {
            setTaxCode(event.target.value);
          }}
        >
          {codes.map((code) => (
            <option key={code.code} value={code.code}>
              {code.code}
            </option>
          ))}
        </select>
        <label htmlFor="evidence">Evidence</label>
        <select id="evidence" name="evidence" defaultValue="full">
          <option value="full">full</option>
          <option value="abridged">abridged</option>
          <option value="till">till</option>
          <option value="none">none</option>
        </select>
        <label htmlFor="supplier-vat">Supplier VAT number</label>
        <input id="supplier-vat" name="supplier_vat" defaultValue="" />
        <button
          type="button"
          onClick={() => {
            void onSubmit();
          }}
        >
          Draft VAT201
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
