import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

import { createBigcapitalLedger } from "@tallyhand/ledger-bigcapital";

import { collectAnswers, runSetup, SetupError } from "./setup.ts";

const command = process.argv[2];
if (command !== "setup") {
  console.error("Usage: pnpm tallyhand setup");
  process.exit(1);
}

try {
  const databaseUrl = required("DATABASE_URL");
  const masterKey = required("MASTER_KEY");
  const answers = await collectAnswers(process.env, ask);
  const result = await runSetup({
    databaseUrl,
    masterKey,
    answers,
    openLedger: () =>
      createBigcapitalLedger({
        baseUrl: answers.bigcapitalUrl,
        apiKey: answers.bigcapitalApiKey,
      }),
  });
  console.log(
    `Owner ready for ${result.organization.name} (${result.organization.baseCurrency}). Seeded ${result.taxRateCount} tax rates and ${result.accountCount} accounts.`,
  );
} catch (error) {
  const message = error instanceof Error ? error.message : "Setup failed";
  console.error(message);
  process.exit(error instanceof SetupError ? 1 : 1);
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (value === undefined || value.length === 0) {
    throw new SetupError(`${name} is required`);
  }
  return value;
}

async function ask(label: string): Promise<string> {
  const prompts = createInterface({ input: stdin, output: stdout });
  try {
    return await prompts.question(label);
  } finally {
    prompts.close();
  }
}
