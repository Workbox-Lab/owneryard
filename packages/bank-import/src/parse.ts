import { headerCells, readCsv, requiredColumnNames } from "./csv.js";
import { fingerprint } from "./fingerprint.js";
import { readOfx } from "./ofx.js";
import type {
  BalanceCheck,
  BankImportProfile,
  ColumnMap,
  CsvLayout,
  ParseBankFileInput,
  ParsedStatement,
  RawLine,
  StatementLine,
} from "./types.js";

const MAX_CONTENT = 1_000_000;
const MAX_LINES = 500;

/** Parses a CSV or OFX statement. Profiles are an argument, not a built-in list. */
export function parseBankFile(input: ParseBankFileInput): ParsedStatement {
  const content = input.content.replace(/^\uFEFF/, "");
  if (content.trim().length === 0) {
    throw new Error("The statement is empty");
  }
  if (content.length > MAX_CONTENT) {
    throw new Error("The statement is too large");
  }
  const profiles = input.profiles ?? [];
  const resolved = resolve(content, input.profileId, input.columnMap, profiles);
  const read =
    resolved.kind === "ofx"
      ? readOfx(content)
      : { lines: readCsv(content, resolved.layout), closingMinor: null };
  if (read.lines.length > MAX_LINES) {
    throw new Error("A statement can contain at most 500 lines");
  }
  const checked = checkBalances(read.lines);
  const lines = classify(
    read.lines,
    input.accountKey,
    input.seenFingerprints ?? [],
  );
  const fresh = lines.filter((line) => !line.duplicate);
  const duplicates = lines.filter((line) => line.duplicate);
  return {
    profileId: resolved.profileId,
    lines,
    fresh,
    duplicates,
    balanceCheck: checked.check,
    openingMinor: checked.opening,
    closingMinor: checked.closing ?? read.closingMinor,
    normalisedCsv: toCsv(fresh),
  };
}

type Resolved =
  | { kind: "csv"; profileId: string; layout: CsvLayout }
  | { kind: "ofx"; profileId: string };

function resolve(
  content: string,
  profileId: string | undefined,
  columnMap: ColumnMap | undefined,
  profiles: readonly BankImportProfile[],
): Resolved {
  if (isOfx(content)) {
    if (
      profileId !== undefined &&
      profileId !== "generic" &&
      profileId !== "ofx"
    ) {
      findProfile(profileId, profiles);
    }
    const id =
      profileId !== undefined && profileId !== "generic" ? profileId : "ofx";
    return { kind: "ofx", profileId: id };
  }
  if (profileId === undefined || profileId === "generic") {
    if (columnMap !== undefined) {
      return {
        kind: "csv",
        profileId: "generic",
        layout: layoutFromMap(columnMap),
      };
    }
    if (profileId === "generic") {
      throw new Error("A generic import needs a column map");
    }
    const detected = detectProfile(content, profiles);
    if (detected.csv === undefined) {
      throw new Error(`Profile ${detected.id} has no CSV layout`);
    }
    return { kind: "csv", profileId: detected.id, layout: detected.csv };
  }
  const profile = findProfile(profileId, profiles);
  if (profile.csv === undefined) {
    throw new Error(`Profile ${profile.id} has no CSV layout`);
  }
  return { kind: "csv", profileId: profile.id, layout: profile.csv };
}

function detectProfile(
  content: string,
  profiles: readonly BankImportProfile[],
): BankImportProfile {
  const matches: { profile: BankImportProfile; score: number }[] = [];
  for (const profile of profiles) {
    if (profile.csv === undefined) continue;
    const header = headerCells(content, profile.csv);
    if (header === undefined) continue;
    const names = requiredColumnNames(profile.csv).map((name) =>
      name.toLowerCase(),
    );
    if (names.length === 0 || !names.every((name) => header.includes(name)))
      continue;
    matches.push({ profile, score: names.length });
  }
  const sorted = [...matches].sort((left, right) => right.score - left.score);
  const winner = sorted[0];
  const runner = sorted[1];
  if (winner === undefined) {
    throw new Error("No bank profile matches this file. Pass a column map.");
  }
  if (runner !== undefined && runner.score === winner.score) {
    throw new Error(
      "More than one bank profile matches this file. Pass a profile id.",
    );
  }
  return winner.profile;
}

function findProfile(
  profileId: string,
  profiles: readonly BankImportProfile[],
): BankImportProfile {
  const profile = profiles.find((item) => item.id === profileId);
  if (profile === undefined) {
    throw new Error(`Unknown bank profile: ${profileId}`);
  }
  return profile;
}

function layoutFromMap(map: ColumnMap): CsvLayout {
  if (
    map.amount === undefined &&
    (map.debit === undefined || map.credit === undefined)
  ) {
    throw new Error(
      "A column map needs an amount column or debit and credit columns",
    );
  }
  return {
    delimiter: map.delimiter ?? ",",
    hasHeader: map.hasHeader ?? true,
    skipLines: 0,
    dateColumn: map.date,
    descriptionColumn: map.description,
    dateOrder: map.dateOrder ?? "YMD",
    decimalMark: map.decimalMark ?? ".",
    ...(map.amount !== undefined ? { amountColumn: map.amount } : {}),
    ...(map.debit !== undefined ? { debitColumn: map.debit } : {}),
    ...(map.credit !== undefined ? { creditColumn: map.credit } : {}),
    ...(map.balance !== undefined ? { balanceColumn: map.balance } : {}),
    ...(map.strip !== undefined ? { strip: map.strip } : {}),
  };
}

function isOfx(content: string): boolean {
  const head = content.slice(0, 2000).toUpperCase();
  return head.includes("OFXHEADER") || head.includes("<OFX");
}

function classify(
  lines: readonly RawLine[],
  accountKey: string,
  seenFingerprints: readonly string[],
): StatementLine[] {
  const seen = new Set(seenFingerprints);
  const accepted = new Set<string>();
  return lines.map((line) => {
    const full = fingerprint({
      accountKey,
      date: line.date,
      amountMinor: line.amountMinor,
      description: line.description,
      ...(line.balanceMinor !== undefined
        ? { balanceMinor: line.balanceMinor }
        : {}),
    });
    const bare = fingerprint({
      accountKey,
      date: line.date,
      amountMinor: line.amountMinor,
      description: line.description,
    });
    const duplicate = seen.has(full) || seen.has(bare) || accepted.has(full);
    if (!duplicate) accepted.add(full);
    return {
      date: line.date,
      amountMinor: line.amountMinor,
      description: line.description,
      fingerprint: full,
      duplicate,
      ...(line.balanceMinor !== undefined
        ? { balanceMinor: line.balanceMinor }
        : {}),
    };
  });
}

function checkBalances(lines: readonly RawLine[]): {
  check: BalanceCheck;
  opening: bigint | null;
  closing: bigint | null;
} {
  if (
    lines.length === 0 ||
    lines.some((line) => line.balanceMinor === undefined)
  ) {
    return { check: "unavailable", opening: null, closing: null };
  }
  const first = lines[0];
  const last = lines[lines.length - 1];
  if (
    first === undefined ||
    last === undefined ||
    first.balanceMinor === undefined
  ) {
    return { check: "unavailable", opening: null, closing: null };
  }
  const opening = first.balanceMinor - first.amountMinor;
  let expected = opening;
  for (const line of lines) {
    expected += line.amountMinor;
    if (expected !== line.balanceMinor) {
      return {
        check: "mismatch",
        opening,
        closing: last.balanceMinor ?? null,
      };
    }
  }
  return { check: "ok", opening, closing: last.balanceMinor ?? null };
}

function toCsv(lines: readonly StatementLine[]): string {
  const rows = ["date,description,amount_minor"];
  for (const line of lines) {
    rows.push(
      [line.date, csvField(line.description), line.amountMinor.toString()].join(
        ",",
      ),
    );
  }
  return rows.join("\n");
}

function csvField(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}
