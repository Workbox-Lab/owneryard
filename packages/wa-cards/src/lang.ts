import { createEngine, type RenderResult } from "@openuidev/channels";
import { whatsappChannel, type WaMessage } from "@openuidev/channels/whatsapp";

export type CardButton = {
  name: string;
  label: string;
  tap: string;
};

export type ListOption = {
  value: string;
  label: string;
  description?: string;
};

const WINDOW_MS = 24 * 60 * 60 * 1000;

/** Quotes a string for an OpenUI Lang program. */
export function langString(value: string): string {
  return `"${value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("\n", "\\n")}"`;
}

/** A proposal card with at most three reply buttons. */
export function proposalCardSource(
  body: string,
  buttons: readonly CardButton[],
): string {
  const used = buttons.slice(0, 3);
  const lines = ["root = Root([card])"];
  for (const button of used) {
    lines.push(
      `${button.name} = Button(${langString(button.label)}, Action([@Set($tap, ${langString(button.tap)})]))`,
    );
  }
  const names = used.map((button) => button.name).join(", ");
  lines.push(`card = Card(${langString(body)}, [${names}])`);
  return lines.join("\n");
}

/** An edit list. WhatsApp sends this as a new message. */
export function editListSource(
  prompt: string,
  options: readonly ListOption[],
): string {
  const used = options.slice(0, 10);
  const lines = ["root = Root([pick])", '$field = ""'];
  for (const [index, option] of used.entries()) {
    const description =
      option.description === undefined
        ? ""
        : `, ${langString(option.description)}`;
    lines.push(
      `o${index} = Option(${langString(option.value)}, ${langString(option.label)}${description})`,
    );
  }
  const names = used.map((_, index) => `o${index}`).join(", ");
  lines.push(
    `pick = Select("Change", $field, ${langString(prompt)}, [${names}])`,
  );
  return lines.join("\n");
}

/** Renders a program to Cloud API payloads. This does not send them. */
export async function renderWhatsApp(
  source: string,
): Promise<RenderResult<WaMessage[]>> {
  const engine = createEngine(whatsappChannel);
  return engine.renderState(source);
}

export type SessionSend = {
  kind: "session";
  body: string;
};

export type TemplateSend = {
  kind: "template";
  name: string;
  parameters: readonly string[];
};

export type SendIntent = SessionSend | TemplateSend;

/**
 * The customer-service window. An inbound message opens it for 24 hours.
 * Outside it, a session send is dropped and a template send is kept.
 */
export class ServiceWindow {
  private readonly openedAt = new Map<string, number>();

  noteInbound(phone: string, at: Date): void {
    this.openedAt.set(phone, at.getTime());
  }

  isOpen(phone: string, at: Date): boolean {
    const opened = this.openedAt.get(phone);
    if (opened === undefined) {
      return false;
    }
    return at.getTime() - opened < WINDOW_MS;
  }
}

/** Keeps a session send only inside the window. A template send always stays. */
export function allowedSend(
  open: boolean,
  intent: SendIntent,
): SendIntent | undefined {
  switch (intent.kind) {
    case "template":
      return intent;
    case "session":
      return open ? intent : undefined;
    default: {
      const unexpected: never = intent;
      throw new Error(`Unknown send: ${String(unexpected)}`);
    }
  }
}
