// Passport check-in: POST /api/inn { name, code, action: "checkin" | "visit" | "done" | "heart" | "claim", room? }
import type { Config } from "@netlify/functions";
import { json } from "../lib/hearts.mts";
import { HEART, HOST, addEvent, clearHostStamps, eventsFor, findGuest, getPrize, heartOpen, hostExtras, readPrize, roomStates, savePrize } from "../lib/inn.mts";

export default async (req: Request) => {
  let b: any;
  try { b = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  try {
    const g = await findGuest(b?.name, b?.code);
    if (!g) return json({ error: "I can’t find that passport. Check the name and the 4 numbers, and try again." }, 404);
    if (b.action === "heart" || b.action === "claim") {
      // The Heart of the Inn: who may come in, and the one prize they choose.
      const mine = g.id === HOST ? null : await getPrize(g.id), evs = await eventsFor(g.id);
      if (!heartOpen(g, evs, mine)) return json({ error: "This room opens when every stamp in your passport is filled." }, 403);
      if (b.action === "heart") {
        if (g.id !== HOST && !evs.some(e => e.room === HEART.room)) await addEvent(g.id, "visit", HEART.room);
        return json({ host: g.id === HOST, prize: mine?.prize ?? null });
      }
      if (mine) return json({ error: "You already chose your prize, and it’s on my list. Email us if you need to change it.", prize: mine.prize }, 409);
      let p;
      try { p = readPrize(b); } catch (e: any) { return json({ error: e.message }, 400); }
      if (g.id !== HOST) await savePrize(g.id, p);
      return json({ host: g.id === HOST, prize: p.prize, passport: g.passport });
    }
    if (b.action === "restart") {
      if (g.id !== HOST) return json({ error: "Only the Keeper of the Keys can do that." }, 403);
      await clearHostStamps();
    } else if (b.action === "visit" || b.action === "done") {
      const room = String(b.room);
      if (!g.rooms[room]) return json({ error: "That room is still locked." }, 403);
      const already = b.action === "done" && (await eventsFor(g.id)).some(e => e.type === "done" && e.room === room);
      if (!already) await addEvent(g.id, b.action, room);
    } else await addEvent(g.id, "checkin");
    // The guest never sees the book title or anything else from the ledger.
    const evs = await eventsFor(g.id), prize = g.id === HOST ? null : await getPrize(g.id);
    const heart = heartOpen(g, evs, prize) ? { name: HEART.name, url: HEART.url, prize: !!prize, seen: evs.some(e => e.room === HEART.room) } : null;
    const rooms = roomStates(g, evs).map(({ room, name, open, visits, done, url }) => ({ room, name, open, visits, done, url }));
    return json({ guest: { id: g.id, name: g.name, code: g.code, passport: g.passport, since: g.since }, rooms: g.id === HOST ? [...rooms, ...hostExtras()] : rooms, heart });
  } catch (e) {
    console.error("inn check-in failed", e);
    return json({ error: "The front desk is having a moment. Please try again." }, 500);
  }
};

export const config: Config = {
  path: "/api/inn",
  method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 15 },
};
