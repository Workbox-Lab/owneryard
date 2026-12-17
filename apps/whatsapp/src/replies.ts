/** Sent once when a number has no link. Nothing else is sent with it. */
export const UNKNOWN_NUMBER_REPLY =
  "This number isn't linked to a business. Link it in Settings → WhatsApp.";

/** Sent when a code is present but the number, expiry, or attempt count fails. */
export const LINK_FAILED_REPLY = "That code did not link this number.";

/** Sent after a linked number asks to unlink. */
export const UNLINKED_REPLY = "This number is unlinked.";

/** Confirmation after a code from the right number links. */
export function linkedReply(businessName: string): string {
  return `✅ Linked to *${businessName}*. Send a slip photo or ask me anything about your books.`;
}
