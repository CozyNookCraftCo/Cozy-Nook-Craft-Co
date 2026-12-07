// Cozy Text Club sign-up: POST /api/text-club { phone, consent: true }
// Adds the number to Shopify as a customer subscribed to SMS marketing and
// tagged "Cozy Text Club", so Shopify texting apps can send campaigns to it.
// The website pop-up also saves every sign-up to Netlify Forms ("newsletter"),
// so nothing is lost if this call fails.
import type { Config } from "@netlify/functions";
import { gql, json } from "../lib/hearts.mts";

const TAG = "Cozy Text Club";

// US/Canada numbers only: 10 digits, or 11 starting with 1 -> +1XXXXXXXXXX
export function toE164(raw: unknown): string | null {
  const d = String(raw ?? "").replace(/\D/g, "");
  if (d.length === 10 && /^[2-9]/.test(d)) return "+1" + d;
  if (d.length === 11 && d[0] === "1" && /^[2-9]/.test(d[1])) return "+" + d;
  return null;
}

const FIND = `query($q:String!){ customers(first:1, query:$q){ nodes{ id tags firstName } } }`;
const UPDATE = `mutation($input:CustomerInput!){ customerUpdate(input:$input){ customer{ id } userErrors{ field message } } }`;
const CREATE = `mutation($input:CustomerInput!){ customerCreate(input:$input){ customer{ id } userErrors{ field message } } }`;
const CONSENT = `mutation($input:CustomerSmsMarketingConsentUpdateInput!){ customerSmsMarketingConsentUpdate(input:$input){ customer{ id } userErrors{ field message } } }`;
const TAGS = `mutation($id:ID!,$tags:[String!]!){ tagsAdd(id:$id, tags:$tags){ userErrors{ field message } } }`;

export default async (req: Request) => {
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const phone = toE164(body?.phone);
  if (!phone) return json({ error: "Please enter a 10-digit US mobile number." }, 400);
  const firstName = String(body?.firstName ?? "").replace(/[<>]/g, "").trim().slice(0, 40);
  if (body?.consent !== true) return json({ error: "Please check the box so we can text you." }, 400);

  const consent = {
    marketingState: "SUBSCRIBED",
    marketingOptInLevel: "SINGLE_OPT_IN",
    consentUpdatedAt: new Date().toISOString(),
  };

  try {
    const found = await gql(FIND, { q: `phone:${phone}` });
    const existing = found?.customers?.nodes?.[0];
    if (existing) {
      const r = await gql(CONSENT, { input: { customerId: existing.id, smsMarketingConsent: consent } });
      const errs = r?.customerSmsMarketingConsentUpdate?.userErrors ?? [];
      if (errs.length) throw new Error(errs.map((e: any) => e.message).join("; "));
      if (!existing.tags?.includes(TAG)) await gql(TAGS, { id: existing.id, tags: [TAG] });
      if (firstName && !existing.firstName) await gql(UPDATE, { input: { id: existing.id, firstName } });
      return json({ ok: true, existing: true });
    }
    const r = await gql(CREATE, {
      input: { phone, ...(firstName ? { firstName } : {}), smsMarketingConsent: consent, tags: [TAG], note: "Joined the Cozy Text Club from the website pop-up." },
    });
    const errs = r?.customerCreate?.userErrors ?? [];
    if (errs.length) throw new Error(errs.map((e: any) => e.message).join("; "));
    return json({ ok: true });
  } catch (e) {
    console.error("text-club signup failed", e);
    return json({ error: "Saved, but couldn't reach Shopify." }, 502);
  }
};

export const config: Config = {
  path: "/api/text-club",
  method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 5 },
};
