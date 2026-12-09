import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { parseBankFile } from "./parse.js";
import { southAfricanProfiles } from "./profiles/za.js";
import type { BankImportProfile } from "./types.js";

const ACCOUNT = "acct-1";

const FIXTURES: Record<
  string,
  {
    content: string;
    lines: {
      date: string;
      amountMinor: bigint;
      balanceMinor: bigint;
      description: string;
    }[];
    openingMinor: bigint;
    closingMinor: bigint;
  }
> = {
  fnb: {
    content: [
      "Date,Description,Amount,Balance",
      '01/03/2026,PAYMENT RECEIVED,"R1 500.00","R2 500.00"',
      "02/03/2026,CARD PURCHASE,-40.50,2459.50",
    ].join("\n"),
    lines: [
      {
        date: "2026-03-01",
        description: "PAYMENT RECEIVED",
        amountMinor: 150_000n,
        balanceMinor: 250_000n,
      },
      {
        date: "2026-03-02",
        description: "CARD PURCHASE",
        amountMinor: -4_050n,
        balanceMinor: 245_950n,
      },
    ],
    openingMinor: 100_000n,
    closingMinor: 245_950n,
  },
  standard_bank: {
    content: [
      "Date,Description,Debit,Credit,Balance",
      "01-03-2026,SALARY,,8000.00,8000.00",
      "03-03-2026,RENT,2500.00,,5500.00",
    ].join("\n"),
    lines: [
      {
        date: "2026-03-01",
        description: "SALARY",
        amountMinor: 800_000n,
        balanceMinor: 800_000n,
      },
      {
        date: "2026-03-03",
        description: "RENT",
        amountMinor: -250_000n,
        balanceMinor: 550_000n,
      },
    ],
    openingMinor: 0n,
    closingMinor: 550_000n,
  },
  absa: {
    content: [
      "Transaction Date,Narrative,Amount,Running Balance",
      "2026-03-04,REFUND,20.00,120.00",
      "2026-03-05,FEE,-5.25,114.75",
    ].join("\n"),
    lines: [
      {
        date: "2026-03-04",
        description: "REFUND",
        amountMinor: 2_000n,
        balanceMinor: 12_000n,
      },
      {
        date: "2026-03-05",
        description: "FEE",
        amountMinor: -525n,
        balanceMinor: 11_475n,
      },
    ],
    openingMinor: 10_000n,
    closingMinor: 11_475n,
  },
  nedbank: {
    content: [
      "Date;Description;Debit Amount;Credit Amount;Balance",
      "2026/03/06;TRANSFER;;300.00;300.00",
      "2026/03/07;PURCHASE;12.00;;288.00",
    ].join("\n"),
    lines: [
      {
        date: "2026-03-06",
        description: "TRANSFER",
        amountMinor: 30_000n,
        balanceMinor: 30_000n,
      },
      {
        date: "2026-03-07",
        description: "PURCHASE",
        amountMinor: -1_200n,
        balanceMinor: 28_800n,
      },
    ],
    openingMinor: 0n,
    closingMinor: 28_800n,
  },
  capitec: {
    content: [
      "Posting Date,Details,Money In,Money Out,Balance",
      '08.03.2026,DEPOSIT,"1.250,50",,"1.250,50"',
      '09.03.2026,AIRTIME,,"20,00","1.230,50"',
    ].join("\n"),
    lines: [
      {
        date: "2026-03-08",
        description: "DEPOSIT",
        amountMinor: 125_050n,
        balanceMinor: 125_050n,
      },
      {
        date: "2026-03-09",
        description: "AIRTIME",
        amountMinor: -2_000n,
        balanceMinor: 123_050n,
      },
    ],
    openingMinor: 0n,
    closingMinor: 123_050n,
  },
};

const OFX = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII
CHARSET:1252
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE

<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<TRNUID>1
<STATUS>
<CODE>0
<SEVERITY>INFO
</STATUS>
<STMTRS>
<CURDEF>EUR
<BANKACCTFROM>
<BANKID>1
<ACCTID>123
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20260301
<DTEND>20260302
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20260301120000
<TRNAMT>15.00
<FITID>1
<NAME>INTEREST
<MEMO>MONTHLY
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260302
<TRNAMT>-2.50
<FITID>2
<NAME>FEE
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>12.50
<DTASOF>20260302
</LEDGERBAL>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>
`;

describe("bank import profiles", () => {
  it.each(southAfricanProfiles.map((profile) => profile.id))(
    "parses the synthetic %s file and detects that profile",
    (id) => {
      const fixture = FIXTURES[id];
      expect(fixture).toBeDefined();
      if (fixture === undefined) return;
      const parsed = parseBankFile({
        content: fixture.content,
        accountKey: ACCOUNT,
        profiles: southAfricanProfiles,
      });
      expect(parsed.profileId).toBe(id);
      expect(parsed.balanceCheck).toBe("ok");
      expect(parsed.openingMinor).toBe(fixture.openingMinor);
      expect(parsed.closingMinor).toBe(fixture.closingMinor);
      expect(parsed.lines.map(publicLine)).toEqual(fixture.lines);
      expect(parsed.fresh).toHaveLength(fixture.lines.length);
      expect(parsed.duplicates).toHaveLength(0);
      expect(
        parsed.normalisedCsv.startsWith("date,description,amount_minor\n"),
      ).toBe(true);

      const named = parseBankFile({
        content: fixture.content,
        accountKey: ACCOUNT,
        profileId: id,
        profiles: southAfricanProfiles,
      });
      expect(named.profileId).toBe(id);
      expect(named.lines.map(publicLine)).toEqual(fixture.lines);
    },
  );

  it("parses OFX from the transaction strings and keeps the ledger balance", () => {
    const parsed = parseBankFile({ content: OFX, accountKey: ACCOUNT });
    expect(parsed.profileId).toBe("ofx");
    expect(parsed.balanceCheck).toBe("unavailable");
    expect(parsed.openingMinor).toBeNull();
    expect(parsed.closingMinor).toBe(1_250n);
    expect(parsed.lines.map(publicLine)).toEqual([
      {
        date: "2026-03-01",
        description: "INTEREST MONTHLY",
        amountMinor: 1_500n,
      },
      {
        date: "2026-03-02",
        description: "FEE",
        amountMinor: -250n,
      },
    ]);
    expect(parsed.normalisedCsv).toBe(
      [
        "date,description,amount_minor",
        "2026-03-01,INTEREST MONTHLY,1500",
        "2026-03-02,FEE,-250",
      ].join("\n"),
    );
  });

  it("maps columns for a file that matches no saved profile", () => {
    const parsed = parseBankFile({
      content: [
        "When,What,Amt,Bal",
        '2026-04-02,"A, B","1,500.00","1,500.00"',
      ].join("\n"),
      accountKey: ACCOUNT,
      columnMap: {
        date: "When",
        description: "What",
        amount: "Amt",
        balance: "Bal",
        dateOrder: "YMD",
        decimalMark: ".",
      },
    });
    expect(parsed.profileId).toBe("generic");
    expect(parsed.balanceCheck).toBe("ok");
    expect(parsed.openingMinor).toBe(0n);
    expect(parsed.lines[0]).toMatchObject({
      date: "2026-04-02",
      description: "A, B",
      amountMinor: 150_000n,
      balanceMinor: 150_000n,
    });
    expect(parsed.normalisedCsv).toContain('"A, B"');
  });

  it("parses a profile that is not one of the bundled layouts", () => {
    const example: BankImportProfile = {
      id: "example-bank",
      label: "Example Bank",
      csv: {
        delimiter: "|",
        hasHeader: true,
        skipLines: 0,
        dateColumn: "Posted",
        descriptionColumn: "Narrative",
        amountColumn: "Value",
        balanceColumn: "Running",
        dateOrder: "MDY",
        decimalMark: ".",
      },
    };
    const parsed = parseBankFile({
      content: "Posted|Narrative|Value|Running\n03/01/2026|Rent|10.00|10.00\n",
      accountKey: ACCOUNT,
      profiles: [example],
    });
    expect(parsed.profileId).toBe("example-bank");
    expect(parsed.lines[0]).toMatchObject({
      date: "2026-03-01",
      description: "Rent",
      amountMinor: 1_000n,
      balanceMinor: 1_000n,
    });
  });

  it("does not treat a currency token as special unless the profile lists it", () => {
    const content = "When,What,Amt\n2026-03-01,Rent,R10.00\n";
    const columnMap = {
      date: "When",
      description: "What",
      amount: "Amt",
      dateOrder: "YMD" as const,
    };
    expect(() =>
      parseBankFile({ content, accountKey: ACCOUNT, columnMap }),
    ).toThrow(/not a number/);
    const parsed = parseBankFile({
      content,
      accountKey: ACCOUNT,
      columnMap: { ...columnMap, strip: ["R"] },
    });
    expect(parsed.lines[0]?.amountMinor).toBe(1_000n);
  });

  it("rounds extra fraction digits half away from zero", () => {
    const content = [
      "When,What,Amt",
      "2026-03-01,Up,1.225",
      "2026-03-02,Down,-1.225",
    ].join("\n");
    const parsed = parseBankFile({
      content,
      accountKey: ACCOUNT,
      columnMap: {
        date: "When",
        description: "What",
        amount: "Amt",
        dateOrder: "YMD",
      },
    });
    expect(parsed.lines.map((line) => line.amountMinor)).toEqual([123n, -123n]);
  });

  it("reads parentheses as a negative amount", () => {
    const parsed = parseBankFile({
      content: "When,What,Amt\n2026-05-01,Refund,(4.50)\n",
      accountKey: ACCOUNT,
      columnMap: {
        date: "When",
        description: "What",
        amount: "Amt",
        dateOrder: "YMD",
      },
    });
    expect(parsed.lines[0]?.amountMinor).toBe(-450n);
  });

  it("reports a running balance that does not follow the amounts", () => {
    const parsed = parseBankFile({
      content: [
        "When,What,Amt,Bal",
        "2026-03-01,One,10.00,10.00",
        "2026-03-02,Two,5.00,14.00",
      ].join("\n"),
      accountKey: ACCOUNT,
      columnMap: {
        date: "When",
        description: "What",
        amount: "Amt",
        balance: "Bal",
        dateOrder: "YMD",
      },
    });
    expect(parsed.balanceCheck).toBe("mismatch");
    expect(parsed.lines).toHaveLength(2);
  });

  it("marks a repeated fingerprint as a duplicate, including one already seen", () => {
    const content = [
      "When,What,Amt",
      "2026-04-01,RENT,10.00",
      "2026-04-01, rent ,10.00",
    ].join("\n");
    const columnMap = {
      date: "When",
      description: "What",
      amount: "Amt",
      dateOrder: "YMD" as const,
    };
    const parsed = parseBankFile({ content, accountKey: ACCOUNT, columnMap });
    expect(parsed.fresh).toHaveLength(1);
    expect(parsed.duplicates).toHaveLength(1);
    expect(parsed.lines[0]?.fingerprint).toBe(parsed.lines[1]?.fingerprint);
    expect(parsed.normalisedCsv).toBe(
      "date,description,amount_minor\n2026-04-01,RENT,1000",
    );

    const again = parseBankFile({
      content,
      accountKey: ACCOUNT,
      columnMap,
      seenFingerprints: [parsed.lines[0]?.fingerprint ?? ""],
    });
    expect(again.fresh).toHaveLength(0);
    expect(again.duplicates).toHaveLength(2);
  });

  it("rejects an impossible date, an unknown profile, and a tie", () => {
    const fnb = FIXTURES.fnb;
    expect(fnb).toBeDefined();
    expect(() =>
      parseBankFile({
        content: "Date,Description,Amount,Balance\n31/02/2026,NOPE,1.00,1.00\n",
        accountKey: ACCOUNT,
        profileId: "fnb",
        profiles: southAfricanProfiles,
      }),
    ).toThrow(/calendar date/);
    expect(() =>
      parseBankFile({
        content: fnb?.content ?? "",
        accountKey: ACCOUNT,
        profileId: "fnb",
        profiles: [],
      }),
    ).toThrow(/Unknown bank profile/);

    const shared: BankImportProfile["csv"] = {
      delimiter: ",",
      hasHeader: true,
      skipLines: 0,
      dateColumn: "Date",
      descriptionColumn: "Description",
      amountColumn: "Amount",
      dateOrder: "YMD",
      decimalMark: ".",
    };
    expect(() =>
      parseBankFile({
        content: "Date,Description,Amount\n2026-03-01,One,1.00\n",
        accountKey: ACCOUNT,
        profiles: [
          { id: "left", label: "Left", csv: shared },
          { id: "right", label: "Right", csv: shared },
        ],
      }),
    ).toThrow(/More than one bank profile/);
  });

  it("rejects a statement with more than 500 lines", () => {
    const rows = ["When,What,Amt"];
    for (let index = 0; index < 501; index += 1) {
      rows.push("2026-03-01,Line,1.00");
    }
    expect(() =>
      parseBankFile({
        content: rows.join("\n"),
        accountKey: ACCOUNT,
        columnMap: {
          date: "When",
          description: "What",
          amount: "Amt",
          dateOrder: "YMD",
        },
      }),
    ).toThrow(/500/);
  });
});

describe("parser boundary", () => {
  it("keeps bank names in the profile data and out of the parser", () => {
    const root = dirname(fileURLToPath(import.meta.url));
    const parserFiles = [
      "money.ts",
      "fingerprint.ts",
      "csv.ts",
      "ofx.ts",
      "parse.ts",
      "types.ts",
    ];
    const combined = parserFiles
      .map((name) => readFileSync(join(root, name), "utf8"))
      .join("\n");
    const data = readFileSync(join(root, "profiles", "za.ts"), "utf8");
    for (const token of [
      "fnb",
      "standard_bank",
      "absa",
      "nedbank",
      "capitec",
      "FNB",
      "Standard Bank",
      "Absa",
      "Nedbank",
      "Capitec",
    ]) {
      expect(data, token).toContain(token);
      expect(combined, token).not.toContain(token);
    }
    expect(combined).not.toContain("profiles/za");
    const barrel = readFileSync(join(root, "index.ts"), "utf8");
    for (const token of [
      "fnb",
      "standard_bank",
      "absa",
      "nedbank",
      "capitec",
    ]) {
      expect(barrel, token).not.toContain(token);
    }
  });
});

function publicLine(line: {
  date: string;
  description: string;
  amountMinor: bigint;
  balanceMinor?: bigint;
}): {
  date: string;
  description: string;
  amountMinor: bigint;
  balanceMinor?: bigint;
} {
  return {
    date: line.date,
    description: line.description,
    amountMinor: line.amountMinor,
    ...(line.balanceMinor !== undefined
      ? { balanceMinor: line.balanceMinor }
      : {}),
  };
}
