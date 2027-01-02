// Cozy Nook Inn: shared logic for the passport check-in and the innkeeper's ledger.
//
// Storage (Netlify Blobs, site-wide store "cozy-inn"):
//   guests/<id>            one record per guest, written only from the ledger
//   ev/<guestId>/<ev id>   one record per check-in, visit or finished room (append only)
//   prize/<guestId>        the prize a guest chose in The Heart of the Inn (one per guest)
import { getStore } from "@netlify/blobs";
import { env } from "./hearts.mts";

export type RoomRec = { unlocked: string; edition: string; book: string };
export type Guest = { id: string; name: string; code: string; passport: string; since: string; rooms: Record<string, RoomRec> };
export type Ev = { type: "checkin" | "visit" | "done"; room: string; at: string };

// Every room, and the versions of it a guest can be given.
// "byRequest" rooms are tucked away: not on the key rack and not needed for the last door,
// but still there for a guest whose ledger page has one unlocked.
export const ROOMS: Record<string, { name: string; byRequest?: boolean; editions: Record<string, { label: string; url: string }> }> = {
  "101": { name: "The Rose Suite", editions: {
    any: { label: "Any romance", url: "/inn/rose/" },
    spellshop: { label: "The Spellshop (chapter hunt)", url: "/inn/rose/stay-2.html" } } },
  "213": { name: "Do Not Disturb", editions: { any: { label: "Any thriller", url: "/inn/suite-213/" } } },
  "221": { name: "The Curious Teashop", editions: { any: { label: "Any cozy mystery", url: "/inn/suite-221/" } } },
  "404": { name: "The Stargazer Suite", editions: { any: { label: "Any sci-fi", url: "/inn/suite-404/" } } },
  "777": { name: "The Moonbound Suite", editions: { any: { label: "Any romantasy", url: "/inn/suite-777/" } } },
  "1313": { name: "The Locked Door", editions: { any: { label: "Any horror", url: "/inn/suite-1313/" } } },
  "333": { name: "The Enchanted Attic", byRequest: true, editions: { any: { label: "Any fantasy (by request)", url: "/inn/attic/" } } },
};

// The secret last room. It only opens once every room above has been finished.
export const HEART = { room: "heart", name: "The Heart of the Inn", url: "/inn/heart/" };
export type Prize = { prize: string; details: Record<string, string>; email: string; send: string; note: string; at: string; sent: string | null };
// The prizes, and the questions each one needs answered (id: label).
export const PRIZES: Record<string, { name: string; fields: Record<string, string> }> = {
  chapter: { name: "Another Chapter (blind date with a book)", fields: { genre: "Genre", read: "Already read" } },
  story: { name: "Your Own Story (journal, pen & bookmark)", fields: { cover: "Name on the cover", colors: "Colors", theme: "Theme" } },
  keepsake: { name: "The Heart of the Inn Keepsake (resin heart & mini journal)", fields: { cover: "Name on the heart and journal" } },
  night: { name: "A Cozy Night In (bookish blanket & candle)", fields: { scent: "Candle scent" } },
};
export const SEND: Record<string, string> = { last: "Address on their last order", new: "New address (email them for it)", pickup: "Local pickup" };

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
  await store().delete(`prize/${id}`);
  await store().delete(`guests/${id}`);
}
// Only for the host passport: takes its stamps out so every room can be tested from the start.
export async function clearHostStamps() {
  const { blobs } = await store().list({ prefix: `ev/${HOST}/` });
  await Promise.all(blobs.map((b: any) => store().delete(b.key)));
}
export const getPrize = async (id: string) => ((await store().get(`prize/${id}`, { type: "json" })) ?? null) as Prize | null;
export const savePrize = (id: string, p: Prize) => store().setJSON(`prize/${id}`, p);
export const dropPrize = (id: string) => store().delete(`prize/${id}`);
const say = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
export function readPrize(b: any): Prize {
  const p = Object.hasOwn(PRIZES, String(b?.prize)) ? PRIZES[String(b.prize)] : null;
  if (!p) throw new Error("Please choose a prize from the shelf.");
  const details = Object.fromEntries(Object.keys(p.fields).map(k => [k, say(b.details?.[k], 160)]));
  const must = Object.keys(p.fields)[0];
  if (!details[must]) throw new Error(must === "genre" ? "Please choose a genre." : must === "scent" ? "Please choose a candle scent." : "Please tell me the name to use.");
  const email = say(b.email, 120), send = String(b.send);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Please check your email address.");
  if (!Object.hasOwn(SEND, send)) throw new Error("Please choose where your prize should go.");
  return { prize: String(b.prize), details, email, send, note: say(b.note, 300), at: new Date().toISOString(), sent: null };
}
// Open once every room is finished, and it stays open for anyone who already chose a prize.
export const heartOpen = (g: Guest, evs: Ev[], prize: Prize | null) => g.id === HOST || !!prize || Object.keys(ROOMS).filter(r => !ROOMS[r].byRequest).every(r => evs.some(e => e.type === "done" && e.room === r));

// The host passport: opens every room and version, for the owner to test with.
// Its 4 numbers live only in the site's private settings (INN_HOST_CODE), never in this code.
// It isn't a guest, so it never shows up in the ledger or its counts.
export const HOST = "host";
function hostGuest(n: string, c: string): Guest | null {
  const code = String(env("INN_HOST_CODE") ?? "");
  if (!/^\d{4}$/.test(code) || c !== code || n !== nameKey(env("INN_HOST_NAME") || "Sheri")) return null;
  const since = "2026-12-31T20:00:00.000Z";
  return { id: HOST, name: cleanName(env("INN_HOST_NAME") || "Sheri"), code, passport: "HOST", since,
    rooms: Object.fromEntries(Object.keys(ROOMS).filter(k => !ROOMS[k].byRequest).map(k => [k, { unlocked: since, edition: "any", book: "" }])) };
}
// Extra keys, so the host can open the other versions of a room, and the by-request rooms, too.
export const hostExtras = () => Object.entries(ROOMS).flatMap(([room, r]) => Object.entries(r.editions)
  .filter(([k]) => k !== "any" || r.byRequest).map(([, v]) => ({ room, name: `${r.name}: ${v.label}`, open: true, visits: 0, done: null, url: v.url, extra: true })));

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

export function roomStates(g: Guest, evs: Ev[], all = false) {
  return Object.keys(ROOMS).sort((a, b) => Number(a) - Number(b)).filter(room => !ROOMS[room].byRequest || all || g.rooms[room]).map(room => {
    const r = g.rooms[room], mine = evs.filter(e => e.room === room);
    const visits = mine.filter(e => e.type === "visit").map(e => e.at).sort();
    const done = mine.filter(e => e.type === "done").map(e => e.at).sort()[0] ?? null;
    return {
      room, name: ROOMS[room].name, byRequest: !!ROOMS[room].byRequest, open: !!r, unlocked: r?.unlocked ?? null, edition: r?.edition ?? null, book: r?.book ?? "",
      visits: visits.length, first: visits[0] ?? null, last: visits[visits.length - 1] ?? null, done,
      url: r ? (ROOMS[room].editions[r.edition] ?? ROOMS[room].editions.any).url : null,
    };
  });
}
