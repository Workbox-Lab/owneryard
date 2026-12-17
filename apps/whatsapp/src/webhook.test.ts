import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { MemoryAuditLog } from "@tallyhand/core";
import { describe, expect, it } from "vitest";

import { createWhatsAppHost, type WhatsAppHost } from "./app.js";
import { DEDUPE_TTL_MS } from "./dedupe.js";
import { phoneHash } from "./phone.js";
import {
  LINK_FAILED_REPLY,
  linkedReply,
  UNKNOWN_NUMBER_REPLY,
  UNLINKED_REPLY,
} from "./replies.js";

const SECRET = "test-app-secret";
const TOKEN = "verify-token";
const DISPLAY = "27820001111";
const PHONE = "+27821234567";
const DIGITS = "27821234567";
const CODE = "482913";
const BUSINESS = "Thandi Signs (Pty) Ltd";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "../fixtures");

function fixture(name: string): string {
  return readFileSync(join(fixtureDir, name), "utf8");
}

function sign(body: Uint8Array): string {
  return `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`;
}

function hostFor(
  now = () => new Date("2026-03-20T10:00:00.000Z"),
  audit = new MemoryAuditLog(),
) {
  return {
    audit,
    host: createWhatsAppHost({
      appSecret: SECRET,
      verifyToken: TOKEN,
      displayNumber: DISPLAY,
      sealKey: "test-seal",
      now,
      audit,
      code: () => CODE,
    }),
  };
}

async function post(
  host: WhatsAppHost,
  raw: string,
  signature = sign(Buffer.from(raw)),
): Promise<Response> {
  return host.app.request("http://localhost/webhooks/whatsapp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": signature,
    },
    body: raw,
  });
}

function withMessage(
  raw: string,
  patch: { from?: string; id?: string; body?: string },
): string {
  const parsed = JSON.parse(raw) as {
    entry: {
      changes: {
        value: {
          messages: { from: string; id: string; text: { body: string } }[];
        };
      }[];
    }[];
  };
  const message = parsed.entry[0]?.changes[0]?.value.messages[0];
  if (message === undefined) {
    throw new Error("Fixture has no message");
  }
  if (patch.from !== undefined) {
    message.from = patch.from;
  }
  if (patch.id !== undefined) {
    message.id = patch.id;
  }
  if (patch.body !== undefined) {
    message.text.body = patch.body;
  }
  return JSON.stringify(parsed);
}

describe("whatsapp webhook", () => {
  it("returns the challenge only for the verify token", async () => {
    const { host } = hostFor();
    const ok = await host.app.request(
      `http://localhost/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${TOKEN}&hub.challenge=884422`,
    );
    const wrong = await host.app.request(
      "http://localhost/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=884422",
    );
    const mode = await host.app.request(
      `http://localhost/webhooks/whatsapp?hub.mode=unsubscribe&hub.verify_token=${TOKEN}&hub.challenge=884422`,
    );
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("884422");
    expect(wrong.status).toBe(403);
    expect(await wrong.text()).not.toBe("884422");
    expect(mode.status).toBe(403);
  });

  it("rejects a bad signature before queueing and accepts a good one quickly", async () => {
    const { host } = hostFor();
    const raw = fixture("inbound-unknown.json");
    const bad = await post(host, raw, "sha256=00");
    expect(bad.status).toBe(401);
    expect(host.queued()).toEqual([]);
    await host.settle();
    expect(host.replies()).toEqual([]);

    const started = performance.now();
    const good = await post(host, raw);
    const elapsed = performance.now() - started;
    expect(good.status).toBe(200);
    expect(elapsed).toBeLessThan(1_000);
    expect(host.queued()).toEqual([
      "wa:msg:wamid.HBgLMjc4MjEyMzQ1NjcVAgASABIYIDNBMzE5",
    ]);
    await host.settle();
    expect(host.replies()).toEqual([
      { to: DIGITS, body: UNKNOWN_NUMBER_REPLY },
    ]);
  });

  it("processes the same wamid once", async () => {
    const { host } = hostFor();
    const raw = fixture("inbound-unknown.json");
    expect((await post(host, raw)).status).toBe(200);
    expect((await post(host, raw)).status).toBe(200);
    expect(host.queued()).toHaveLength(1);
    await host.settle();
    expect(host.replies()).toHaveLength(1);
  });

  it("links the right number and records the audit event", async () => {
    const { host, audit } = hostFor();
    const created = host.createLinkCode({
      userId: "user-1",
      businessId: "business-1",
      businessName: BUSINESS,
      phoneE164: PHONE,
      role: "owner",
    });
    expect(created.href).toBe(`https://wa.me/${DISPLAY}?text=LINK%20${CODE}`);
    const response = await post(host, fixture("inbound-link.json"));
    expect(response.status).toBe(200);
    await host.settle();
    expect(host.replies()).toEqual([
      { to: DIGITS, body: linkedReply(BUSINESS) },
    ]);
    const link = host.links()[0];
    expect(link?.phoneHash).toBe(phoneHash(DIGITS));
    expect(link?.phoneEnc).not.toContain(DIGITS);
    expect(link?.revokedAt).toBeNull();
    expect(
      audit.read("business-1").events.map((event) => event.body.kind),
    ).toEqual(["wa.linked"]);
    expect(JSON.stringify(audit.read("business-1").events)).not.toContain(
      DIGITS,
    );
  });

  it("rejects the wrong number, an expired code, and a sixth attempt", async () => {
    const time = clock("2026-03-20T10:00:00.000Z");
    const { host } = hostFor(time.now);
    host.createLinkCode({
      userId: "user-1",
      businessId: "business-1",
      businessName: BUSINESS,
      phoneE164: PHONE,
      role: "staff",
    });
    const base = fixture("inbound-link.json");
    await post(
      host,
      withMessage(base, { from: "27829999999", id: "wamid.wrong" }),
    );
    await host.settle();
    expect(host.links()).toEqual([]);
    expect(host.replies().at(-1)?.body).toBe(LINK_FAILED_REPLY);

    time.set("2026-03-20T10:10:00.000Z");
    await post(host, withMessage(base, { id: "wamid.expired" }));
    await host.settle();
    expect(host.links()).toEqual([]);

    time.set("2026-03-20T10:00:00.000Z");
    const fresh = hostFor(time.now);
    fresh.host.createLinkCode({
      userId: "user-1",
      businessId: "business-1",
      businessName: BUSINESS,
      phoneE164: PHONE,
      role: "owner",
    });
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await post(
        fresh.host,
        withMessage(base, { from: "27829999999", id: `wamid.try-${attempt}` }),
      );
    }
    await post(fresh.host, withMessage(base, { id: "wamid.sixth" }));
    await fresh.host.settle();
    expect(fresh.host.links()).toEqual([]);
    expect(
      fresh.host.replies().every((reply) => reply.body === LINK_FAILED_REPLY),
    ).toBe(true);
  });

  it("lets the fifth attempt from the right number link", async () => {
    const { host } = hostFor();
    host.createLinkCode({
      userId: "user-1",
      businessId: "business-1",
      businessName: BUSINESS,
      phoneE164: PHONE,
      role: "owner",
    });
    const base = fixture("inbound-link.json");
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await post(
        host,
        withMessage(base, { from: "27829999999", id: `wamid.miss-${attempt}` }),
      );
    }
    await post(host, withMessage(base, { id: "wamid.fifth" }));
    await host.settle();
    expect(host.links()).toHaveLength(1);
    expect(host.replies().at(-1)?.body).toBe(linkedReply(BUSINESS));
  });

  it("gives an unknown number only the fixed reply", async () => {
    const { host } = hostFor();
    await post(host, fixture("inbound-unknown.json"));
    await host.settle();
    expect(host.replies().map((reply) => reply.body)).toEqual([
      UNKNOWN_NUMBER_REPLY,
    ]);
    expect(host.links()).toEqual([]);
    expect(host.messages()).toHaveLength(1);
  });

  it("stores pricing category and type from a status webhook", async () => {
    const { host } = hostFor();
    const raw = fixture("status-delivered.json");
    expect((await post(host, raw)).status).toBe(200);
    await post(host, raw);
    await host.settle();
    expect(host.messages()).toEqual([
      expect.objectContaining({
        wamid: "wamid.HBgLMjc4MjEyMzQ1NjcVAgARGBI1QjA4RjU2",
        status: "delivered",
        pricingCategory: "service",
        pricingType: "free_customer_service",
      }),
    ]);
    expect(host.replies()).toEqual([]);
  });

  it("does not reply to a linked number outside the link flow", async () => {
    const { host } = hostFor();
    host.createLinkCode({
      userId: "user-1",
      businessId: "business-1",
      businessName: BUSINESS,
      phoneE164: PHONE,
      role: "owner",
    });
    await post(host, fixture("inbound-link.json"));
    await host.settle();
    await post(
      host,
      withMessage(fixture("inbound-unknown.json"), {
        id: "wamid.later",
        body: "how much is unpaid?",
      }),
    );
    await host.settle();
    expect(host.replies().map((reply) => reply.body)).toEqual([
      linkedReply(BUSINESS),
    ]);
  });

  it("unlinks a linked number", async () => {
    const { host, audit } = hostFor();
    host.createLinkCode({
      userId: "user-1",
      businessId: "business-1",
      businessName: BUSINESS,
      phoneE164: PHONE,
      role: "owner",
    });
    await post(host, fixture("inbound-link.json"));
    await host.settle();
    await post(
      host,
      withMessage(fixture("inbound-link.json"), {
        id: "wamid.unlink",
        body: "UNLINK",
      }),
    );
    await host.settle();
    expect(host.links()[0]?.revokedAt).not.toBeNull();
    expect(host.replies().at(-1)?.body).toBe(UNLINKED_REPLY);
    expect(
      audit.read("business-1").events.map((event) => event.body.kind),
    ).toEqual(["wa.linked", "wa.unlinked"]);
  });

  it("refuses an accountant a link code", () => {
    const { host } = hostFor();
    expect(() =>
      host.createLinkCode({
        userId: "user-1",
        businessId: "business-1",
        businessName: BUSINESS,
        phoneE164: PHONE,
        role: "accountant",
      }),
    ).toThrow("accountant");
  });

  it("accepts the same wamid again after the dedupe window", async () => {
    const time = clock("2026-03-20T10:00:00.000Z");
    const { host } = hostFor(time.now);
    const raw = fixture("inbound-unknown.json");
    await post(host, raw);
    time.set(new Date(time.now().getTime() + DEDUPE_TTL_MS).toISOString());
    await post(host, raw);
    expect(host.queued()).toHaveLength(2);
    await host.settle();
    expect(host.replies()).toHaveLength(2);
  });
});

function clock(start: string) {
  let current = new Date(start);
  return {
    now: () => current,
    set(iso: string) {
      current = new Date(iso);
    },
  };
}
