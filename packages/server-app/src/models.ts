import type { CountryPack } from "@tallyhand/core";
import {
  createScriptedLlm,
  type Llm,
  type StreamChatArgs,
  type StreamEvent,
} from "@tallyhand/llm";

/** A reply that does not call tools. Used until a scripted or saved model is selected. */
export function unconfiguredLlm(): Llm {
  return createScriptedLlm({
    chat: () => [
      {
        type: "text",
        text: [
          'root = Screen("Chat", [message])',
          'message = Text("Save a chat model in Settings. Nothing has been posted.")',
        ].join("\n"),
      },
    ],
  });
}

/**
 * Invoice-by-chat script for the active pack.
 * It looks up the demo customer, proposes one invoice, then emits a ProposalCard.
 * The model never types the total.
 */
export function invoiceLlm(pack: CountryPack): Llm {
  const taxCode = outputCode(pack);
  return createScriptedLlm({
    chat: (args) => invoiceTurn(args, taxCode),
  });
}

function invoiceTurn(args: StreamChatArgs, taxCode: string): StreamEvent[] {
  const last = args.messages.at(-1)?.content ?? "";
  const proposalId = readJsonId(last, "proposal_id");
  if (proposalId !== undefined) {
    return [
      {
        type: "text",
        text: [
          'root = Screen("Invoice", [card])',
          `card = ProposalCard(${JSON.stringify(proposalId)})`,
        ].join("\n"),
      },
    ];
  }
  const customerId = readJsonId(last, "customer_id");
  if (customerId !== undefined) {
    return [
      {
        type: "tool-call",
        name: "create_invoice",
        input: {
          customer_id: customerId,
          invoice_date: "2026-03-10",
          due_date: "2026-04-09",
          prices_include_vat: false,
          lines: [
            {
              description: "Consulting",
              quantity: 10,
              unit_price_cents: 85_000,
              tax_code: taxCode,
            },
          ],
        },
      },
    ];
  }
  return [
    {
      type: "tool-call",
      name: "find_customer",
      input: { query: "Acme" },
    },
  ];
}

function outputCode(pack: CountryPack): string {
  const code = pack
    .taxCodes()
    .find((item) => item.direction === "output" && item.rateBp > 0);
  if (code === undefined) {
    throw new Error("The active pack has no output tax code");
  }
  return code.code;
}

function readJsonId(text: string, key: string): string | undefined {
  const match = new RegExp(`"${key}":"([^"]+)"`).exec(text);
  return match?.[1];
}
