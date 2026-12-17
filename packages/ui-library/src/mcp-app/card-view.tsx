import {
  createLibrary,
  defineComponent,
  Renderer,
} from "@openuidev/react-lang";
import { formatZaMoney } from "@tallyhand/country-za/display";
import { z } from "zod";

import { approveAction, editProposalAction, rejectAction } from "../actions.js";
import {
  LibraryHostProvider,
  type LibraryHost,
  type ProposalPayload,
} from "../host.js";
import { Nodes } from "../nodes.js";
import { ProposalCard } from "../proposals.js";

const CardScreen = defineComponent({
  name: "Screen",
  description: "The proposal card screen.",
  props: z.object({
    title: z.string().optional(),
    children: z.array(ProposalCard.ref),
  }),
  component: ({ props }) => (
    <section className="oy-screen" data-component="Screen">
      {props.title !== undefined ? (
        <h2 className="oy-title">{props.title}</h2>
      ) : null}
      <Nodes nodes={props.children} />
    </section>
  ),
});

const cardLibrary = createLibrary({
  components: [CardScreen, ProposalCard],
  actions: [approveAction, rejectAction, editProposalAction],
  root: "Screen",
});

/** What the Approve button asks the host to do. It does not post to a ledger. */
export type CardApprove = (request: {
  proposal_id: string;
  preview_hash: string;
}) => Promise<void>;

/**
 * Host for the card. `formatMoney` is the active country pack's formatter,
 * the same function the web shell assigns.
 */
export function proposalCardHost(
  proposal: ProposalPayload,
  formatMoney: LibraryHost["formatMoney"],
): LibraryHost {
  return {
    getProposal(id) {
      if (id !== proposal.proposal_id) {
        return Promise.reject(new Error("Unknown proposal"));
      }
      return Promise.resolve(proposal);
    },
    listProposals() {
      return Promise.resolve({ proposals: [] });
    },
    getInvoice() {
      return Promise.reject(new Error("Not on this card"));
    },
    getDocument() {
      return Promise.reject(new Error("Not on this card"));
    },
    getReturn() {
      return Promise.reject(new Error("Not on this card"));
    },
    getAudit() {
      return Promise.reject(new Error("Not on this card"));
    },
    formatMoney,
    peekProposal(id) {
      return id === proposal.proposal_id ? proposal : undefined;
    },
  };
}

/**
 * Money formatter for this card. It is `zaPack.format.money`: the host
 * country pack formats the amount, and the card does not pick a currency.
 */
export const cardFormatMoney = formatZaMoney;

/**
 * Renders the library ProposalCard. Approve calls `onApprove` with the id
 * and the preview hash the card loaded. The card does not write the ledger.
 */
export function ProposalCardView({
  proposal,
  formatMoney,
  onApprove,
}: {
  proposal: ProposalPayload;
  formatMoney: LibraryHost["formatMoney"];
  onApprove: CardApprove;
}) {
  const lang = `root = Screen("Proposal", [card])\ncard = ProposalCard(${JSON.stringify(proposal.proposal_id)})`;
  return (
    <LibraryHostProvider host={proposalCardHost(proposal, formatMoney)}>
      <Renderer
        response={lang}
        library={cardLibrary}
        publishObservability={false}
        onAction={(event) => {
          if (event.type !== "Approve") {
            return;
          }
          const hash = proposal.preview_hash;
          if (hash === undefined) {
            return;
          }
          void onApprove({
            proposal_id: proposal.proposal_id,
            preview_hash: hash,
          });
        }}
      />
    </LibraryHostProvider>
  );
}
