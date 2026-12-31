// Cozy Nook Inn: shared logic for the passport check-in and the innkeeper's ledger.
//
// Storage (Netlify Blobs, site-wide store "cozy-inn"):
//   guests/<id>            one record per guest, written only from the ledger
//   ev/<guestId>/<ev id>   one record per check-in, visit or finished room (append only)
import { getStore } from "@netlify/blobs";
import { env } from "./hearts.mts";

export type RoomRec = { unlocked: string; edition: string; book: string };
export type Guest = { id: string; name: string; code: string; passport: string; since: string; rooms: Record<string, RoomRec> };
export type Ev = { type: "checkin" | "visit" | "done"; room: string; at: string };

// Every room, and the versions of it a guest can be given.
export const ROOMS: Record<string, { name: string; editions: Record<string, { label: string; url: string }> }> = {
  "101": { name: "The Rose Suite", editions: {
    any: { label: "Any romance", url: "/inn/rose/" },
    spellshop: { label: "The Spellshop (chapter hunt)", url: "/inn/rose/stay-2.html" } } },
  "213": { name: "Do Not Disturb", editions: { any: { label: "Any thriller", url: "/inn/suite-213/" } } },
  "333": { name: "The Enchanted Attic", editions: { any: { label: "Any fantasy", url: "/inn/attic/" } } },
  "404": { name: "The Stargazer Suite", editions: { any: { label: "Any sci-fi", url: "/inn/suite-404/" } } },
  "777": { name: "The Moonbound Suite", editions: { any: { label: "Any romantasy", url: "/inn/suite-777/" } } },
  "1313": { name: "The Locked Door", editions: { any: { label: "Any horror", url: "/inn/suite-1313/" } } },
};

let storeOverride: any = null;
export function _setStoreForTests(s: any) { storeOverride = s; }
const store = () => storeOverride ?? getStore({ name: "cozy-inn", consistency: "strong" });

export const cleanName = (n: unknown) => String(n ?? "").replace(/[^\p{L}\p{M} .’-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 30);
const nameKey = (n: unknown) => cleanName(n).toLowerCase();
const isId = (id: unknown) => /^[a-z0-9]{6,24}$/.test(String(id));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

async function listJSON<T>(prefix: string): Promise<T[]> {
  const s = store();
  const { blobs } = await s.list({ prefix });
  return (await Promise.all(blobs.map((b: any) => s.get(b.key, { type: "json" })))).filter(Boolean) as T[];
}
export const allGuests = () => listJSON<Guest>("guests/");
export const eventsFor = (id: string) => listJSON<Ev>(`ev/${id}/`);
export const saveGuest = (g: Guest) => store().setJSON(`guests/${g.id}`, g);
export async function guestById(id: unknown): Promise<Guest> {
  const g = isId(id) ? ((await store().get(`guests/${id}`, { type: "json" })) as Guest | null) : null;
  if (!g) throw new Error("That guest isn't in the ledger");
  return g;
}
export async function addEvent(id: string, type: Ev["type"], room = "") {
  await store().setJSON(`ev/${id}/${uid()}`, { type, room, at: new Date().toISOString() });
}
export async function removeGuest(id: string) {
  const { blobs } = await store().list({ prefix: `ev/${id}/` });
  await Promise.all(blobs.map((b: any) => store().delete(b.key)));
  await store().delete(`guests/${id}`);
}

// The host passport: opens every room and version, for the owner to test with.
// Its 4 numbers live only in the site's private settings (INN_HOST_CODE), never in this code.
// It isn't a guest, so it never shows up in the ledger or its counts.
export const HOST = "host";
function hostGuest(n: string, c: string): Guest | null {
  const code = String(env("INN_HOST_CODE") ?? "");
  if (!/^\d{4}$/.test(code) || c !== code || n !== nameKey(env("INN_HOST_NAME") || "Sheri")) return null;
  const since = "2026-12-31T20:00:00.000Z";
  return { id: HOST, name: cleanName(env("INN_HOST_NAME") || "Sheri"), code, passport: "HOST", since,
    rooms: Object.fromEntries(Object.keys(ROOMS).map(k => [k, { unlocked: since, edition: "any", book: "" }])) };
}
// Extra keys, so the host can open the other versions of a room too.
export const hostExtras = () => Object.entries(ROOMS).flatMap(([room, r]) => Object.entries(r.editions)
  .filter(([k]) => k !== "any").map(([, v]) => ({ room, name: `${r.name}: ${v.label}`, open: true, visits: 0, done: null, url: v.url, extra: true })));

// A guest needs both their first name and their 4 numbers.
export async function findGuest(name: unknown, code: unknown): Promise<Guest | null> {
  const n = nameKey(name), c = String(code ?? "").replace(/\D/g, "");
  if (!n || c.length !== 4) return null;
  const host = hostGuest(n, c);
  if (host) return host;
  return (await allGuests()).find(g => g.code === c && nameKey(g.name) === n) ?? null;
}
export function freeCode(guests: Guest[]) {
  const used = new Set(guests.map(g => g.code));
  for (let i = 0; i < 500; i++) {
    const c = String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000));
    if (!used.has(c)) return c;
  }
  throw new Error("Couldn't find a free code");
}

export function roomStates(g: Guest, evs: Ev[]) {
  return Object.keys(ROOMS).map(room => {
    const r = g.rooms[room], mine = evs.filter(e => e.room === room);
    const visits = mine.filter(e => e.type === "visit").map(e => e.at).sort();
    const done = mine.filter(e => e.type === "done").map(e => e.at).sort()[0] ?? null;
    return {
      room, name: ROOMS[room].name, open: !!r, unlocked: r?.unlocked ?? null, edition: r?.edition ?? null, book: r?.book ?? "",
      visits: visits.length, first: visits[0] ?? null, last: visits[visits.length - 1] ?? null, done,
      url: r ? (ROOMS[room].editions[r.edition] ?? ROOMS[room].editions.any).url : null,
    };
  });
}
