import { defineAction } from "@openuidev/react-lang";
import { z } from "zod";

/** `@Approve(proposalId)`. The host commits the proposal. */
export const approveAction = defineAction({
  name: "Approve",
  description:
    "Ask the owner to approve a proposal. Pass the proposal id. Do not pass amounts.",
  params: z.object({
    proposalId: z.string().describe("Proposal id"),
  }),
});

/** `@Reject(proposalId, reason?)`. */
export const rejectAction = defineAction({
  name: "Reject",
  description:
    "Ask the owner to reject a proposal. An optional reason is shown to them.",
  params: z.object({
    proposalId: z.string().describe("Proposal id"),
    reason: z.string().optional().describe("Why it should be rejected"),
  }),
});

/** `@EditProposal(proposalId, patch)`. The host recalculates money. */
export const editProposalAction = defineAction({
  name: "EditProposal",
  description:
    "Send an edit for a proposal. The patch describes the change. Do not put a new total in the patch.",
  params: z.object({
    proposalId: z.string().describe("Proposal id"),
    patch: z.record(z.string(), z.unknown()).describe("Fields to change"),
  }),
});

/** `@Ask(text)`. Continues the conversation. */
export const askAction = defineAction({
  name: "Ask",
  description:
    "Send a follow-up question or a picked option back to the assistant.",
  params: z.object({
    text: z.string().describe("The follow-up text"),
  }),
});

/** `@OpenDocument(documentId)`. */
export const openDocumentAction = defineAction({
  name: "OpenDocument",
  description: "Open a stored document such as a slip image.",
  params: z.object({
    documentId: z.string().describe("Document id"),
  }),
});

/** `@Export(kind, id, format)`. */
export const exportAction = defineAction({
  name: "Export",
  description:
    "Ask the host to export a draft. Nothing is filed with a revenue authority.",
  params: z.object({
    kind: z.string().describe("Export kind, such as VAT201 or EMP201"),
    id: z.string().describe("Draft id"),
    format: z.string().describe("File format, such as csv or pdf"),
  }),
});

export const libraryActions = [
  approveAction,
  rejectAction,
  editProposalAction,
  askAction,
  openDocumentAction,
  exportAction,
];
