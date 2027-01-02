// The Keeper of the Keys' Guest Book: POST /api/inn-admin (header x-admin-key: same password as the Cozy Hearts admin)
import type { Config } from "@netlify/functions";
import { env, json, safeEqual } from "../lib/hearts.mts";
import { HEART, PRIZES, ROOMS, SEND, addEvent, allGuests, cleanName, dropPrize, eventsFor, freeCode, getPrize, guestById, removeGuest, roomStates, saveGuest, savePrize } from "../lib/inn.mts";

const roomRec = (room: string, edition: unknown, book: unknown) => {
  if (!ROOMS[room]) throw new Error("Unknown room");
  const e = String(edition || "any");
  return { unlocked: new Date().toISOString(), edition: ROOMS[room].editions[e] ? e : "any", book: String(book ?? "").trim().slice(0, 80) };
};

export default async (req: Request) => {
  const pw = env("HEARTS_ADMIN_PASSWORD");
  if (!pw) return json({ error: "HEARTS_ADMIN_PASSWORD isn't set in Netlify yet." }, 503);
  if (!safeEqual(req.headers.get("x-admin-key") || "", pw)) return json({ error: "Wrong password" }, 401);
  let b: any;
  try { b = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  try {
    const room = String(b.room ?? "");
    switch (b.action) {
      case "list": break;
      case "add": {
        const name = cleanName(b.name);
        if (!name) throw new Error("Please type a first name");
        const guests = await allGuests();
        await saveGuest({
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), name, code: freeCode(guests),
          passport: String(Math.max(0, ...guests.map(g => Number(g.passport) || 0)) + 1).padStart(4, "0"),
          since: new Date().toISOString(), rooms: { [room]: roomRec(room, b.edition, b.book) },
        });
        break;
      }
      case "unlock": {
        const g = await guestById(b.id);
        g.rooms[room] = { ...roomRec(room, b.edition, b.book), ...(g.rooms[room] ? { unlocked: g.rooms[room].unlocked } : {}) };
        await saveGuest(g); break;
      }
      case "lock": { const g = await guestById(b.id); delete g.rooms[room]; await saveGuest(g); break; }
      case "done": { const g = await guestById(b.id); if (g.rooms[room]) await addEvent(g.id, "done", room); break; }
      case "code": { const g = await guestById(b.id); g.code = freeCode(await allGuests()); await saveGuest(g); break; }
      case "sent": {
        const g = await guestById(b.id), p = await getPrize(g.id);
        if (p) await savePrize(g.id, { ...p, sent: b.undo ? null : new Date().toISOString() });
        break;
      }
      case "rechoose": { const g = await guestById(b.id); await dropPrize(g.id); break; }
      case "remove": { const g = await guestById(b.id); await removeGuest(g.id); break; }
      default: return json({ error: "Unknown action" }, 400);
    }
    const guests = (await allGuests()).sort((x, y) => Number(y.passport) - Number(x.passport));
    const log: any[] = [];
    const rows = await Promise.all(guests.map(async g => {
      const evs = await eventsFor(g.id);
      for (const e of evs) log.push({ name: g.name, ...e });
      const p = await getPrize(g.id);
      const prize = p && { ...p, name: PRIZES[p.prize]?.name ?? p.prize, sendTo: SEND[p.send] ?? p.send,
        answers: Object.entries(PRIZES[p.prize]?.fields ?? {}).map(([k, label]) => ({ label, value: p.details[k] || "" })) };
      if (p) log.push({ name: g.name, type: "prize", room: HEART.room, at: p.at });
      return { id: g.id, name: g.name, code: g.code, passport: g.passport, since: g.since, rooms: roomStates(g, evs, true), prize };
    }));
    log.sort((x, y) => (x.at < y.at ? 1 : -1));
    const rooms = Object.entries(ROOMS).map(([id, r]) => ({ room: id, name: r.name, editions: Object.entries(r.editions).map(([k, v]) => ({ id: k, label: v.label })) }));
    return json({ guests: rows, rooms, log: log.slice(0, 30) });
  } catch (e: any) {
    return json({ error: e.message || "Something went wrong" }, 400);
  }
};

export const config: Config = {
  path: "/api/inn-admin",
  method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 60 },
};
