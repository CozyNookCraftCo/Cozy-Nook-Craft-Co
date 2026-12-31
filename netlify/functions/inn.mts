// Passport check-in: POST /api/inn { name, code, action: "checkin" | "visit" | "done", room? }
import type { Config } from "@netlify/functions";
import { json } from "../lib/hearts.mts";
import { HOST, addEvent, eventsFor, findGuest, hostExtras, roomStates } from "../lib/inn.mts";

export default async (req: Request) => {
  let b: any;
  try { b = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  try {
    const g = await findGuest(b?.name, b?.code);
    if (!g) return json({ error: "I can’t find that passport. Check the name and the 4 numbers, and try again." }, 404);
    if (b.action === "visit" || b.action === "done") {
      const room = String(b.room);
      if (!g.rooms[room]) return json({ error: "That room is still locked." }, 403);
      const already = b.action === "done" && (await eventsFor(g.id)).some(e => e.type === "done" && e.room === room);
      if (!already) await addEvent(g.id, b.action, room);
    } else await addEvent(g.id, "checkin");
    // The guest never sees the book title or anything else from the ledger.
    const rooms = roomStates(g, await eventsFor(g.id)).map(({ room, name, open, visits, done, url }) => ({ room, name, open, visits, done, url }));
    return json({ guest: { id: g.id, name: g.name, code: g.code, passport: g.passport, since: g.since }, rooms: g.id === HOST ? [...rooms, ...hostExtras()] : rooms });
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
