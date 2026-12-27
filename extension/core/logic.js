// Roblarx - pure logic (no browser APIs), shared by the content script, the popup and the tests.
(function (root) {
    const L = {};

    // ---------- Presence ----------
    // Roblox presence types: 0 offline, 1 online (website/app), 2 in game, 3 in Studio, 4 invisible.
    L.presenceKind = p => {
        const t = p && p.userPresenceType;
        return t === 2 ? "game" : t === 3 ? "studio" : t === 1 ? "online" : "offline";
    };
    // Games can have several places ("sub-places": lobbies, AFK worlds, other maps). Roblox's status only names the main game,
    // but also says which place they're in: a different one than the main place = a sub-place
    L.inSubPlace = p => L.presenceKind(p) === "game" && !!p.placeId && !!p.rootPlaceId && String(p.placeId) !== String(p.rootPlaceId);
    // The small line under a game: "Sub-place: AFK World", or "Main Game" when they came back from one
    L.subText = e => (e && e.sub ? `Sub-place: ${e.sub}` : e && e.moved ? "Main Game" : "");
    L.NO_NAME = "name not public";
    L.isAfk = name => /(^|[^a-z])(afk|a\.\s?f\.\s?k|a f k([^a-z]|$)|away from (the )?keyboard)/i.test(name || ""); // AFK worlds make people rejoin again and again
    // A part of a game where people only idle: "AFK World", "Volleyball Legends: Idle", "Idle Zone". Not a game that just has Idle in its title (those are played)
    L.isAfkPlace = sub => L.isAfk(sub) || /(^|[-\u2013\u2014|:\u2022(\[]\s*)(the\s+)?(idle|idling|idlers?|inactive|away)(\s+(world|place|zone|area|room|lobby|server|map|farm|spot|land|island|lounge|corner|realm|dimension|hub|mode|chamber|grounds?|space|spawn))?\s*\d*\s*[)\]]?\s*$/i.test(sub || "");
    L.inAfk = r => !!r && (L.isAfkPlace(r.sub) || L.isAfk(r.n)); // an AFK world, or a game that's called AFK
    const PASSING = 60_000; // an AFK rejoin often passes through the main place: that's only listed once they've stayed this long
    const RETURN = 10 * 60_000; // back within this = they never really left
    const RANK = { game: 0, studio: 1, online: 1, offline: 2 };
    L.presenceText = p => {
        const k = L.presenceKind(p);
        if (k === "game") return p.lastLocation ? p.lastLocation : "In game";
        if (k === "studio") return "In Studio";
        if (k === "online") return "Online";
        return "Offline";
    };

    // ---------- Your order ----------
    // friends: [{ id, ... }] in Roblox's own order; order: [ids] you arranged; presence: { [id]: presence }.
    // Result: everyone you arranged first, exactly in your order; then the rest, online first (Roblox's way),
    // keeping Roblox's order inside each group. Status changes never move anyone you arranged.
    L.arrange = function (friends, order, presence) {
        const byId = new Map(friends.map((f, i) => [String(f.id), { f, i }]));
        const arranged = [];
        const seen = new Set();
        for (const id of order || []) {
            const hit = byId.get(String(id));
            if (hit && !seen.has(String(id))) { arranged.push(hit.f); seen.add(String(id)); }
        }
        const rest = friends
            .map((f, i) => ({ f, i }))
            .filter(x => !seen.has(String(x.f.id)))
            .sort((a, b) => {
                const ra = RANK[L.presenceKind(presence && presence[a.f.id])];
                const rb = RANK[L.presenceKind(presence && presence[b.f.id])];
                return ra - rb || a.i - b.i;
            })
            .map(x => x.f);
        return { list: arranged.concat(rest), arrangedCount: arranged.length };
    };

    // Dragging `id` to position `to` in the shown row (shown = ids as displayed, arranged ones first).
    // Everyone up to the drop spot becomes "arranged", so the spot you picked is kept exactly; people you
    // arranged who aren't shown right now (e.g. the list is still loading) are kept at the end of your order.
    L.moveTo = function (shown, order, id, to) {
        id = String(id);
        shown = shown.map(String);
        const ord = (order || []).map(String);
        const arrangedShown = shown.filter(x => ord.includes(x));
        const k = arrangedShown.filter(x => x !== id).length; // arranged ones in front, without the dragged one
        const without = shown.filter(x => x !== id);
        to = Math.max(0, Math.min(to, without.length));
        without.splice(to, 0, id);
        const prefix = without.slice(0, Math.max(k + 1, to + 1));
        const hidden = ord.filter(x => !shown.includes(x));
        return prefix.concat(hidden);
    };

    L.pin = (order, id) => (order || []).map(String).includes(String(id)) ? (order || []).map(String) : (order || []).map(String).concat(String(id));
    L.unpin = (order, id) => (order || []).map(String).filter(x => x !== String(id));

    // ---------- The live connection ----------
    // Turns raw websocket text into [{ ns, detail }] notifications. Handles both message styles Roblox's live
    // connection has used: records split by \x1e ({type:1,target:"notification",arguments:[ns, detail]}) and
    // the older {"M":[{"M":"notification","A":[ns, detail]}]}.
    L.parseRealtime = function (raw) {
        const out = [];
        if (typeof raw !== "string") return out;
        for (const part of raw.split("\u001e")) {
            const s = part.trim();
            if (!s || s[0] !== "{") continue;
            let msg;
            try { msg = JSON.parse(s); } catch { continue; }
            if (msg && Array.isArray(msg.arguments) && /notification/i.test(msg.target || "")) out.push({ ns: String(msg.arguments[0]), detail: msg.arguments[1] });
            if (msg && Array.isArray(msg.M))
                for (const m of msg.M) if (m && /notification/i.test(m.M || "") && Array.isArray(m.A)) out.push({ ns: String(m.A[0]), detail: m.A[1] });
        }
        return out;
    };

    // Every user ID mentioned in a notification (keys like UserId / userIds, any depth).
    L.idsFromDetail = function (detail) {
        let d = detail;
        if (typeof d === "string") { try { d = JSON.parse(d); } catch { return []; } }
        const ids = new Set();
        (function walk(v, key) {
            if (Array.isArray(v)) { for (const x of v) walk(x, key); return; }
            if (v && typeof v === "object") { for (const [k, x] of Object.entries(v)) walk(x, k); return; }
            if ((typeof v === "number" || (typeof v === "string" && /^\d{1,19}$/.test(v))) && /user_?ids?$/i.test(key || "")) ids.add(String(v));
        })(d, "");
        return [...ids];
    };

    L.isPresenceNs = ns => /presence/i.test(ns || "");
    L.isFriendsNs = ns => /friend|connection/i.test(ns || "");

    // Where a dragged person would land: mids = the middle of everyone else, left to right. First one right of x, or the end.
    L.dropIndex = function (mids, x) {
        let lo = 0, hi = mids.length;
        while (lo < hi) { const m = (lo + hi) >> 1; if (x < mids[m]) hi = m; else lo = m + 1; }
        return lo;
    };

    // ---------- Who to check next ----------
    // The backup check never asks about everyone at once: the people you arranged and everyone who's on come first
    // (up to `first`), plus the next `turn` of the rest, so long lists get covered bit by bit.
    // Pinned and belled friends always go first, whatever is looked up
    L.pickedFirst = function (ids, ...picks) {
        const all = ids.map(String), has = new Set(all), front = [...new Set(picks.flat().filter(Boolean).map(String).filter(id => has.has(id)))], inFront = new Set(front);
        return front.concat(all.filter(id => !inFront.has(id)));
    };
    L.checkBatch = function (friends, order, presence, from, first = 100, turn = 50) {
        const all = friends.map(f => String(f.id)), has = new Set(all);
        const front = [...new Set([...(order || []).map(String).filter(id => has.has(id)), ...all.filter(id => L.presenceKind(presence[id]) !== "offline")])].slice(0, Math.max(first, (order || []).length)); // someone picked never waits for a turn
        const inFront = new Set(front);
        const rest = all.filter(id => !inFront.has(id));
        if (!rest.length) return { ids: front, next: 0 };
        const start = from % rest.length;
        return { ids: front.concat(rest.slice(start, start + turn)), next: start + turn >= rest.length ? 0 : start + turn };
    };
    // Joins lists of people, first one wins the spot; a name from any list fills in a missing one
    L.mergePeople = function (...lists) {
        const by = new Map();
        for (const f of lists.flat()) {
            const id = String(f.id), have = by.get(id);
            if (!have) by.set(id, { id, name: f.name || "", displayName: f.displayName || "" });
            else { have.name = have.name || f.name || ""; have.displayName = have.displayName || f.displayName || ""; }
        }
        return [...by.values()];
    };

    // ---------- Connection search ----------
    L.findPeople = (friends, q) => {
        q = String(q || "").trim().toLowerCase();
        return q ? friends.filter(f => `${f.displayName || ""} ${f.name || ""}`.toLowerCase().includes(q)) : friends;
    };

    // Only people who are on, and only what the row and card use (kept between visits)
    L.notOffline = presence => Object.fromEntries(Object.entries(presence || {}).filter(([, p]) => L.presenceKind(p) !== "offline").map(([id, p]) =>
        [id, { userId: p.userId, userPresenceType: p.userPresenceType, lastLocation: p.lastLocation, placeId: p.placeId, rootPlaceId: p.rootPlaceId, gameId: p.gameId, universeId: p.universeId }]));

    // ---------- Game card ----------
    // How long each person has been in their game. { [id]: { k: game, g: server, t: since, x: exact?, s: last checked,
    // a: when they seemed to leave } }. Roblox never says when someone started, so:
    //  - checked shortly before and they weren't in this game = we saw them start: exact (x = 1)
    //  - already playing when we first looked: not exact (x = 0). f = the last time they were seen NOT in this game and
    //    c = a badge they earned in it (see badgeClue) narrow it down
    //  - a hiccup of up to 3 min (rejoining, Roblox answering oddly) doesn't restart the clock
    //  - nobody was checking for a while (browser closed): only the same server counts as still the same session
    const GAP = 6 * 60_000, HICCUP = 3 * 60_000, SAME = 30 * 60_000;
    // Also kept: n = the game's name, w = connections seen in the same server, last = their previous session (game, time,
    // who with, when it ended), v = their last status, o = when we saw them go offline.
    L.trackPlaying = function (before, presence, now, keepDays = 30) {
        const out = { ...(before || {}) };
        let changed = false;
        const servers = {};
        for (const [id, p] of Object.entries(presence || {})) if (L.presenceKind(p) === "game" && p.gameId) (servers[p.gameId] = servers[p.gameId] || []).push(id);
        for (const [id, p] of Object.entries(presence || {})) {
            const old = out[id], recent = !!old && now - old.s <= GAP, kind = L.presenceKind(p);
            const keep = old ? { last: old.last, h: old.h && keepDays > 0 ? old.h.filter(x => now - x.end < keepDays * 86_400_000) : undefined, o: kind === "offline" ? (old.o || (old.v && old.v !== "offline" && recent ? now : 0)) : 0 } : {};
            // Left an AFK world: remembered for a moment, because most of the time it's only the rejoin (often by way of the main place)
            const inGame = kind === "game" ? String(p.universeId || p.rootPlaceId || p.placeId || "hidden") : "", oldAfk = old && old.v === "game" && L.inAfk(old);
            let afk = oldAfk ? { k: old.k, sub: old.sub || "", t: now, af: old.af, afx: old.afx } : old && old.afk && now - old.afk.t < RETURN ? old.afk : null;
            if (afk && inGame && inGame !== afk.k) afk = null; // another game: that's a real switch
            if (oldAfk && !recent && !(p.gameId && p.gameId === old.g) && now - old.s > SAME) afk = null; // nobody looked for a long time and it's another server: could be a new visit
            const setAfk = () => { const r = out[id]; if (afk && !(r.v === "game" && r.k === afk.k && (r.sub || "") === afk.sub)) r.afk = afk; else delete r.afk;
                if (r.v === "game") { const stay = old && old.k === r.k && (old.sub || "") === (r.sub || "") && (recent || (r.g && old.g === r.g) || now - old.s <= SAME); r.pt = stay ? old.pt || now : now; r.px = stay ? (old.pt ? old.px || 0 : 0) : recent ? 1 : 0; }
                // ra = since when they're really playing, after being AFK in this same game
                if (r.v === "game" && L.inAfk(r)) delete r.ra; else if (r.v === "game" && afk && (oldAfk || old.v !== "game")) r.ra = now;
                // AFK since when (af), through every rejoin. afx = we saw it start; otherwise it's at least this long
                if (r.v !== "game" || !L.inAfk(r)) { delete r.af; delete r.afx; return; }
                const same = afk && afk.k === r.k; const on = same && afk.af; r.af = on ? afk.af : r.pt || now; r.afx = on ? afk.afx || 0 : r.px || 0; straight(r);
            };
            if (!keep.last) delete keep.last; if (!keep.o) delete keep.o; if (!keep.h || !keep.h.length) delete keep.h;
            if (kind !== "game") {
                if (old && old.k && recent && (!old.a || now - old.a <= HICCUP)) {
                    if (!old.a) changed = true;
                    out[id] = { ...old, a: old.a || now, s: now, v: kind };
                } else {
                    if (!old || old.k || old.v !== kind) changed = true;
                    out[id] = { k: "", s: now, v: kind, ...keep };
                    if (kind === "offline" && !out[id].o) out[id].fo = old && old.v === "offline" && old.fo && recent ? old.fo : now; // offline since we first looked
                    if (old && old.k) { // the session that just ended
                        out[id].last = { k: old.k, pl: old.pl || "", n: old.n || "", t: old.t, x: old.x || 0, f: old.f, c: old.c, end: old.a || old.s, w: old.w || [] };
                        // Activity history (Settings): past sessions, for stats; off = 0 days
                        const h = (old.h || []).concat(keepDays > 0 ? [out[id].last] : []).filter(x => now - x.end < keepDays * 86_400_000).slice(-20);
                        if (h.length) out[id].h = h; else delete out[id].h;
                        if (kind === "offline" && !out[id].o) out[id].o = old.a || now;
                        if (old.sub) out[id].last.sub = old.sub; if (old.pp) out[id].last.pp = old.pp; if (old.ra) out[id].last.ra = old.ra;
                    }
                }
                setAfk();
                continue;
            }
            const k = String(p.universeId || p.rootPlaceId || p.placeId || "hidden"), g = p.gameId || "";
            const n = p.lastLocation || "", mates = (servers[g] || []).filter(x => x !== id);
            // which place of the game (pp) and, when it's a sub-place, its name (sub)
            const pp = String(p.placeId || ""), sub = L.inSubPlace(p) ? p.sub || (old && old.pp === pp && old.sub) || L.NO_NAME : "", where = { ...(pp ? { pp } : {}), ...(sub ? { sub } : {}) }; // pp missing = which place wasn't known (an older version, or the helper's short note)
            if (old && (old.sub || "") !== sub) changed = true;
            if (old && old.k === k && (recent || (g && old.g === g) || now - old.s <= SAME)) { // same game as before a pause in looking: still the same session, even on another server (it used to start over)
                const w = [...new Set([...(old.w || []), ...mates])].slice(0, 12);
                if (old.g !== g || old.a || w.length !== (old.w || []).length) changed = true;
                out[id] = { ...old, k, g, s: now, v: kind, n: n || old.n || "", w, pl: String(p.rootPlaceId || p.placeId || old.pl || "") };
                delete out[id].a; delete out[id].o; delete out[id].pp; delete out[id].sub; Object.assign(out[id], where);
            } else {
                out[id] = { k, g, t: now, x: recent ? 1 : 0, s: now, v: kind, n, w: mates.slice(0, 12), pl: String(p.rootPlaceId || p.placeId || ""), ...where };
                if (old && old.last) out[id].last = old.last;
                if (old && old.h && keepDays > 0) out[id].h = old.h;
                if (!recent && old && old.s && old.k !== k) out[id].f = old.a || old.s;
                changed = true;
            }
            setAfk();
        }
        return { play: out, changed };
    };
    // The helper's log, read back in: each change in time order, skipping anything older than what we already know
    // (the browser's own checks win), so the two can never mix each other up.
    L.replayHelper = function (play, events, picked, opts, keepDays = 30) {
        let out = play || {}; const news = [], activity = [];
        // Everyone the helper saw in the same check goes in together (and friends already in that server are counted),
        // so "Played With" works for time the helper tracked too
        const sorted = (events || []).slice().filter(e => /^\d+$/.test(String(e.id)) && e.t).sort((a, b) => a.t - b.t), batches = [];
        for (const e of sorted) { const last = batches[batches.length - 1]; if (last && e.t - last.t <= 3000) last.list.push(e); else batches.push({ t: e.t, list: [e] }); }
        for (const { list } of batches) {
            const t = list[list.length - 1].t, presence = {};
            for (const e of list) {
                const id = String(e.id), have = out[id];
                if (have && have.s >= e.t) continue;
                // Already known exactly like this (same game + server, or same online/offline): not a real change, so the
                // exact start time Roblarx has is kept (the helper only thought it changed because it was standing by)
                const kind = Number(e.p) === 2 ? "game" : Number(e.p) === 1 ? "online" : Number(e.p) === 3 ? "studio" : "offline";
                if (have && have.v === kind && (kind !== "game" || String(have.g || "") === String(e.g || ""))) continue;
                // the helper saw their old status until e.prev: count that time (it checks every 2 minutes or faster)
                if (have && e.prev > have.s && e.prev < e.t) out = { ...out, [id]: { ...have, s: e.prev } };
                presence[id] = { userId: Number(id), userPresenceType: Number(e.p) || 0, universeId: Number(e.k) || null, gameId: e.g || null, lastLocation: e.n || "", rootPlaceId: Number(e.pl) || null, placeId: Number(e.pp) || null, sub: e.sub || "" };
            }
            if (!Object.keys(presence).length) continue;
            const servers = new Set(Object.values(presence).map(p => p.gameId).filter(Boolean));
            for (const [id, r] of Object.entries(out)) // friends already in one of those servers: still there, and they count as "with"
                if (!presence[id] && r && r.v === "game" && r.g && servers.has(r.g)) presence[id] = { userId: Number(id), userPresenceType: 2, universeId: Number(r.k) || null, gameId: r.g, lastLocation: r.n || "", rootPlaceId: Number(r.pl) || null, placeId: Number(r.pp) || null, sub: r.sub || "" };
            const before = out; out = L.trackPlaying(out, presence, t, keepDays).play;
            activity.push(...L.activityFrom(before, out, t).filter(a => list.some(e => String(e.id) === a.id)));
            for (const n of L.alertsFrom(before, out, (picked || []).filter(id => list.some(e => String(e.id) === String(id))), opts || {}, t)) news.push({ ...n, at: t });
        }
        return { play: out, news, activity };
    };
    // Notifications: who just joined a game or came online, among the people you picked. Only real changes we saw
    // happen (their status a few minutes ago is known), so opening the browser never sends a burst of old news.
    // No repeats: being moved to another server of the same game, or dropping out and coming back to it within 10 minutes
    // (AFK worlds do this all day), isn't "joined" again. The same for a short blip offline.
    const stillIn = (b, a, now) => !!b && !!a.k && (b.k === a.k || (b.v !== "game" && !!b.last && b.last.k === a.k && now - b.last.end < RETURN));
    const wasBlip = (b, now) => { const off = b.o || b.a || 0; return off > 0 && now - off < RETURN; };
    L.alertsFrom = function (before, after, watch, opts, now) {
        const out = [];
        for (const id of watch || []) {
            const a = after && after[id], b = before && before[id];
            if (!a || !b || !b.v || now - b.s > GAP) continue;
            // Follows your switches: both on + straight from offline into a game = one "is on, playing <game>";
            // game only = "joined <game>"; online only = "is online"
            const game = opts.game !== false, online = opts.online !== false, fromOff = b.v === "offline" && !wasBlip(b, now);
            if (a.v === "game" && stillIn(b, a, now)) { // "Switches sub-places" (off unless turned on): moved to another part of the same game
                const was = b.k === a.k ? b : b.last;
                if (opts.subplaces === true && b.v === "game" && was.pp && (a.sub || "") !== (was.sub || "") && !L.inAfk(a) && !(L.inAfk(was) && !a.sub)) out.push({ id, kind: "game", game: a.n || "", moved: true, ...(a.sub ? { sub: a.sub } : {}), on: false });
                continue;
            }
            // AFK worlds never notify. Neither does the main place of a game they were only AFK in: that's the rejoin passing through
            if (a.v === "game" && (L.inAfk(a) || (!a.sub && b.last && b.last.k === a.k && L.inAfk(b.last)))) continue;
            if (a.v !== "game" && b.last && L.inAfk(b.last) && now - b.last.end < 3 * RETURN) continue; // back online for a moment, on the way into the AFK world again
            // "joined Ari in <game>": a friend who was already in that same server
            const host = a.v === "game" && a.g ? (a.w || []).find(m => m !== id && before && before[m] && before[m].v === "game" && before[m].g === a.g) : null;
            if (a.v === "game" && b.v !== "game" && game) out.push({ id, kind: "game", game: a.n || "", ...(a.sub ? { sub: a.sub } : {}), on: fromOff && online, ...(host ? { with: String(host) } : {}) });
            else if (fromOff && a.v !== "offline" && online) out.push({ id, kind: "online" });
        }
        return out;
    };
    // Activity log: what changed between two snapshots (game / who with / online / offline / left a game). Everything counts, AFK too:
    // who is AFK only matters for notifications (alertsFrom), never for the log
    L.activityFrom = function (before, after, now) {
        const out = [];
        for (const [id, a] of Object.entries(after || {})) {
            const b = before && before[id]; if (!a || !b || !b.v || !a.v) continue;
            if (a.v !== "game") { if (a.v !== b.v) out.push({ t: now, id, kind: b.v === "game" && a.v === "online" ? "left" : a.v }); continue; }
            const same = stillIn(b, a, now), was = !same ? "" : (b.k === a.k ? b.sub : b.last.sub) || "", knew = same && !!(b.k === a.k ? b.pp : b.last.pp), moved = knew && (a.sub || "") !== was; // moved = another place of the same game (only when their last place was known: just finding out isn't moving)
            // Another server of the same place isn't news, except in an AFK place: that's the rejoin
            if (b.v === "game" && b.k === a.k && !moved && !(L.inAfk(a) && L.inAfk(b) && a.g && b.g && a.g !== b.g)) continue;
            const host = a.g ? (a.w || []).find(m => m !== id && before[m] && before[m].v === "game" && before[m].g === a.g) : null;
            out.push({ t: now, id, kind: "game", game: a.n || "", pl: a.pl || "", k: a.k || "", on: b.v === "offline", ...(a.sub ? { sub: a.sub } : {}), ...(moved ? { moved: true } : {}), ...(L.inAfk(a) ? { rest: 1 } : host ? { with: String(host) } : {}) });
        }
        return out;
    };
    // Roblox shows people as gone for a few seconds while they switch servers or places: that's not leaving, so back within BLINK
    // takes that line out again. Everything else stays in the log, always. The helper has the same rule (Helper.cs, Settle)
    const BLINK = 20_000, inPlace = (x, y) => !!x && x.kind === "game" && x.k === y.k && (x.sub || "") === (y.sub || ""), afkLine = e => L.isAfkPlace(e.sub) || L.isAfk(e.game);
    // A full log: the oldest entries go, your bell people's last
    // "Log size" in %: 100% = 20,000 lines (about 3 MB of the 10 MB a browser gives an extension), 1% = 200
    L.logMax = share => Math.round(200 * Math.max(1, Math.min(100, Number(share ?? 100) || 1)));
    L.trimLog = function (list, max) {
        let over = list.length - max; if (over <= 0) return list;
        const kept = list.filter(e => e.bell || over-- <= 0);
        return kept.slice(-max);
    };
    L.addActivity = function (list, entries) {
        let out = list || [];
        const lastOf = id => out.reduce((a, x) => (x.id === id && (!a || x.t >= a.t) ? x : a), null);
        for (const { ...e } of entries || []) {
            let blink = false, last = lastOf(e.id);
            if (e.kind !== "offline" && e.kind !== "left") while (last && (last.kind === "offline" || last.kind === "left") && e.t - last.t < BLINK) { const gone = last; out = out.filter(x => x !== gone); blink = true; last = lastOf(e.id); }
            if (e.kind === "game") {
                if (inPlace(last, e) && !afkLine(e)) continue; // still where they were
                if (blink) e.on = false; else if (last && last.kind !== "game") delete e.moved; // really gone in between: they joined again
                if (e.rest && e.bell !== undefined) e.bell = false; // AFK never notifies
            } else if (e.kind === "online" && blink) { if (!last || last.kind !== "game") continue; e.kind = "left"; } // they were never off, only out of their game
            out = out.concat(e);
        }
        return out;
    };
    // "Everyone" was just picked: what they played before that, from the play times that are kept anyway (no extra lookups).
    // Only starts we saw happen; nothing that's in the log already
    L.sessionsToLog = function (play, have, from) {
        const out = [], mine = {}, near = 5 * 60_000; for (const e of have || []) (mine[e.id] = mine[e.id] || []).push(e);
        for (const [id, r] of Object.entries(play || {})) {
            const all = [...(r.h || []), ...(r.last && !(r.h || []).some(h => h.end === r.last.end) ? [r.last] : []), ...(r.v === "game" && r.k ? [{ k: r.k, n: r.n, pl: r.pl, t: r.t, x: r.x, sub: r.sub, ra: r.ra }] : [])].map(s => ({ ...s }));
            for (const s of all) {
                if (!s.k || s.k === "hidden" || L.inAfk(s)) continue; // AFK sessions never count
                if (s.ra) { if (!s.end && Date.now() - s.ra < PASSING) continue; s.t = s.ra; s.x = 1; } // AFK first: from when they really started playing
                if (!(s.t > from) || !s.x) continue;
                if (!(mine[id] || []).some(e => e.kind === "game" && e.k === s.k && Math.abs(e.t - s.t) < near)) out.push({ t: s.t, id, kind: "game", game: s.n || "", pl: s.pl || "", k: s.k, on: false, ...(s.sub ? { sub: s.sub } : {}) });
                if (s.end && !(mine[id] || []).some(e => Math.abs(e.t - s.end) < near)) out.push({ t: s.end, id, kind: "left" });
            }
        }
        return out;
    };
    // ---------- The same times in the helper and here, always (only when there is a helper) ----------
    // Two starts for the same thing: is theirs better? t = start, x = really seen starting, s = when that one last looked.
    // The helper has exactly the same rule (Helper.cs, TakeTheirs)
    L.takeTheirs = function (mt, mx, ms, ot, ox, os) {
        if (os < mt - SAME) return false; // they had stopped looking long before mine began: another visit
        if (ms < ot - SAME) return true; // the other way around
        if (!!mx !== !!ox) return !!ox; // who saw it start knows, the other one only guesses
        if (ox) return Math.abs(ot - mt) < HICCUP ? ot < mt : ot > mt; // both saw it: the same moment = who looked first; else the later one saw them not there before
        return ot < mt; // both guess "at least": the longest
    };
    // Joined and went straight to the AFK place (within a minute): AFK since they joined, so it's the same time as their Playtime.
    // The helper does the same (Helper.cs, FromLog)
    const straight = r => { if (r.af && r.afx && r.x && r.t && r.af > r.t && r.af - r.t < PASSING) r.af = r.t; return r; };
    const placeName = r => r.sub || (L.isAfk(r.n) ? "AFK" : "");
    // Everyone who's in a game: [game, server, last looked, joined, seen?, place, in this place since, seen?, AFK since, seen?]
    L.clocks = play => Object.fromEntries(Object.entries(play || {}).filter(([, r]) => r && r.v === "game" && r.k).map(([id, r]) => [id, [r.k, r.g || "", r.s || 0, r.t || 0, r.x ? 1 : 0, placeName(r), r.pt || 0, r.px ? 1 : 0, r.af || 0, r.afx ? 1 : 0]]));
    L.mergeClocks = function (play, theirs) {
        let out = play || {}, changed = false;
        for (const [id, c] of Object.entries(theirs || {})) {
            const r = out[id]; if (!r || r.v !== "game" || !Array.isArray(c) || String(c[0]) !== String(r.k)) continue; // only about the game they're in now
            const n = { ...r }, better = (t, x, i) => c[i] > 0 && (!r[t] || L.takeTheirs(r[t], r[x], r.s, c[i], c[i + 1], c[2])) && ((r[t] || 0) !== c[i] || !!r[x] !== !!c[i + 1]);
            if (better("t", "x", 3)) { n.t = c[3]; n.x = c[4] ? 1 : 0; delete n.f; delete n.c; }
            if (String(c[5]) === placeName(r)) {
                if (better("pt", "px", 6)) { n.pt = c[6]; n.px = c[7] ? 1 : 0; }
                if (L.inAfk(r) && better("af", "afx", 8)) { n.af = c[8]; n.afx = c[9] ? 1 : 0; }
                if (L.inAfk(r) && !n.afx && n.px && n.af && n.pt <= n.af) { n.af = n.pt; n.afx = 1; } // never a guess when we know when they went into this place
            }
            if (L.inAfk(r)) straight(n);
            if (JSON.stringify(n) !== JSON.stringify(r)) { out = { ...out, [id]: n }; changed = true; }
        }
        return { play: out, changed };
    };
    // Do the helper's times and ours differ for anyone in the same game? (then they sync again right away)
    L.clocksDiffer = (mine, theirs) => Object.entries(theirs || {}).some(([id, c]) => { const m = mine[id]; return m && Array.isArray(c) && String(c[0]) === String(m[0]) && [3, 4, ...(c[5] === m[5] ? [6, 7, 8, 9] : [])].some(i => Number(c[i]) !== Number(m[i])); });
    // Still only a guess? The log may know when they went in (it's asked once per visit)
    L.needsLog = play => Object.values(play || {}).some(r => r && r.v === "game" && L.inAfk(r) && r.sub && !r.afx && r.lt !== r.af);
    L.clocksFromLog = function (play, log) {
        let out = play || {}, changed = false; const last = {};
        for (const e of log || []) if (e.kind === "game" && (!last[e.id] || e.t >= last[e.id].t)) last[e.id] = e; // "left" inside the same visit only means they went AFK
        for (const [id, r] of Object.entries(out)) {
            if (!r || r.v !== "game" || !L.inAfk(r) || !r.sub || r.afx || r.lt === r.af) continue;
            const e = last[id], found = e && String(e.k || "") === String(r.k) && e.sub === r.sub && e.t < r.af && e.t >= r.t - 5000; // the last thing they did, in this same visit
            out = { ...out, [id]: found ? straight({ ...r, af: e.t, afx: 1, pt: e.t, px: 1 }) : { ...r, lt: r.af } }; changed = true;
        }
        return { play: out, changed };
    };
    // Who's AFK right now and since when, longest first. Someone in the middle of a rejoin still counts
    // A sub-place's name without the game's name in front: "Volleyball Legends: Idle" in Volleyball Legends = "Idle"
    L.shortPlace = (game, sub) => { const m = /^(.+?)\s*[:|\u2013\u2014-]\s*(.+)$/.exec(sub || ""), plain = s => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, ""); return m && plain(m[1]) && plain(game).includes(plain(m[1])) ? m[2] : sub || ""; };
    L.afkNow = (play, ids, now) => (ids || []).map(id => { const r = (play || {})[id], a = r && (r.v === "game" && L.inAfk(r) ? r : r.afk && now - r.afk.t < 2 * 60_000 ? r.afk : null); return a && a.af ? { id, t: a.af, exact: !!a.afx, game: r.n || "", sub: L.shortPlace(r.n, a.sub) } : null; }).filter(Boolean).sort((a, b) => a.t - b.t);
    L.ticking = (ms, exact) => { const s = Math.max(0, Math.floor(ms / 1000)), two = n => String(n).padStart(2, "0"); return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}${exact ? "" : "+"}`; };
    // Older versions wrote "left their game" when someone went AFK: for people who are AFK right now, that line says where they went
    L.leftToRest = function (list, play, now) {
        let changed = false; const undo = [];
        const out = (list || []).map(e => { const r = (play || {})[e.id]; if (e.kind !== "left" || !r || r.v !== "game" || !L.inAfk(r) || !r.pt || Math.abs(e.t - r.pt) > 5000) return e; changed = true; undo.push({ id: e.id, t: e.t }); return { t: e.t, id: e.id, kind: "game", game: r.n || "", pl: r.pl || "", k: r.k || "", on: false, moved: true, ...(r.sub ? { sub: r.sub } : {}), rest: 1, bell: false, u: now }; });
        return { list: out, undo, changed };
    };
    // What the log shows: everything, AFK too. Only a line from an older version that says where they already were is left out. Nothing is deleted
    L.logLines = function (list) {
        const last = {}, hide = new Set();
        for (const e of (list || []).slice().sort((a, b) => a.t - b.t)) { if (e.kind === "game" && inPlace(last[e.id], e) && !afkLine(e)) hide.add(e); last[e.id] = e; }
        return hide.size ? list.filter(e => !hide.has(e)) : list || [];
    };
    // Shows offline, but really on? Only with proof: a badge (public on their profile) earned after Roblox already showed them
    // offline. 2 minutes of room, so a slow status never counts. { t: when, recent: in the last half hour } or null
    L.signOfLife = function (e, badges, now) {
        const off = e && e.v === "offline" ? e.o || e.fo || 0 : 0; if (!off) return null;
        const b = (badges || []).map(x => ({ t: new Date(x.at).getTime(), place: x.place, game: x.game || "" })).filter(x => x.t > off + 2 * 60_000 && x.t <= now + 60_000).sort((x, y) => y.t - x.t)[0];
        return b ? { t: b.t, place: String(b.place || ""), game: b.game } : null;
    };
    // Who to look at next: pinned, offline and longest due. Just went offline = every 2 minutes, today = every 5,
    // longer = every 15, no badges to see = every 30
    L.signsDue = function (order, play, asked, now, seen = {}, most = 6) {
        const M = 60_000, rows = [];
        for (const id of (order || []).slice(0, 60).map(String)) {
            const e = (play || {})[id], off = e && e.v === "offline" ? e.o || e.fo || 0 : 0; if (!off) continue;
            const every = (seen[id] === "" ? 30 : now - off < 180 * M ? 2 : now - off < 1440 * M ? 5 : 15) * M, late = (now - ((asked || {})[id] || 0)) / every;
            if (late >= 1) rows.push({ id, every, late });
        }
        return rows.sort((a, b) => a.every - b.every || b.late - a.late).slice(0, most).map(r => r.id);
    };
    // Does that badge still count? Only for the time they're offline now: once they were back on, it's over, and it takes a new badge
    L.signHolds = (e, sign) => { const off = e && e.v === "offline" ? e.o || e.fo || 0 : 0; return !!sign && off > 0 && sign.t > off; };
    L.signText = function (name, sign, now) {
        const m = Math.max(0, Math.round((now - sign.t) / 60_000)), h = Math.round(m / 60), d = Math.round(h / 24), n = (x, w) => `${x} ${w}${x === 1 ? "" : "s"} ago`;
        return `${name} got a badge${sign.game ? ` in ${sign.game}` : ""} ${m < 1 ? "just now" : m < 60 ? n(m, "minute") : h < 24 ? n(h, "hour") : n(d, "day")} (${new Date(sign.t).toLocaleDateString("en-US", { month: "long", day: "numeric" })})`;
    };
    // Hovering a game in the log: how long that session lasted (until their next change), when it started, who with
    L.activityDetails = function (e, all, now) {
        // all = the whole log, or just the time of their next change when that's known already (a long log stays fast)
        const next = Array.isArray(all) ? all.filter(x => x.id === e.id && x.t > e.t).sort((a, b) => a.t - b.t)[0] : all ? { t: all } : null;
        const mins = Math.max(1, Math.round(((next ? next.t : now) - e.t) / 60_000));
        const long = [[Math.floor(mins / 60), "h"], [mins % 60, "m"]].filter(([n]) => n).map(([n, w]) => n + w).join(" ");
        return { played: `Playtime: ${long}`, link: e.pl ? `https://www.roblox.com/games/${e.pl}` : "" };
    };
    L.activityText = function (e, name, withName) {
        if (e.kind === "game" && e.moved) return `${name} is now in ${e.game || "a game"}`;
        if (e.kind === "game" || e.kind === "online") return L.alertText(e, name, withName);
        return `${name} ${e.kind === "left" ? "left their game" : e.kind === "studio" ? "is in Roblox Studio" : "went offline"}`;
    };
    // The words of a notification: "Ari is online" / "Kai joined Tycoon Life" / "Kai joined Ari in Tycoon Life" / "Kai is on, playing Tycoon Life"
    L.alertText = function (n, name, withName) {
        if (n.kind !== "game") return `${name} is online`;
        const g = n.game || "a game"; if (n.moved) return `${name} is now in ${g}`;
        if (withName) return n.on ? `${name} is on, joined ${withName} in ${g}` : `${name} joined ${withName} in ${g}`;
        return n.on ? `${name} is on, playing ${g}` : `${name} joined ${g}`;
    };
    L.clockText = t => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/\s+(?=[AP]M$)/, "");
    // How many midnights ago: 0 = today, 1 = yesterday. The day changes at 12 AM, not 24 hours later
    L.dayGap = (t, now) => Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
    // "Today", "Yesterday", "Dec 23"; with the year when it's another year, or always (year = true)
    L.dayText = function (t, now, year) {
        const gap = L.dayGap(t, now), d = new Date(t);
        if (gap <= 1) return gap === 1 ? "Yesterday" : "Today";
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + (year || d.getFullYear() !== new Date(now).getFullYear() ? `, ${d.getFullYear()}` : "");
    };
    L.whenText = function (t, now) {
        if (!t) return "";
        const at = L.clockText(t);
        return `${L.dayText(t, now)}, ${at}`;
    };
    // A session in two short lines: the day it began ("Today", "Dec 23, 2026"), and "3:10AM - 4:32AM" ("3:10AM - Now")
    L.sessionText = function (from, to, now, playing) {
        const start = from && (playing || to - from >= 60_000) ? from : 0, day = L.dayText(start || to, now, true), a = L.clockText(start || to), b = playing ? "Now" : L.clockText(to);
        if (!start) return { day, time: playing ? "Now" : a };
        return { day, time: `${a} - ${b}` };
    };
    // The card's "Playtime:" value: to the minute. "+" = at least (they were already playing when nobody was looking yet)
    L.liveDuration = ms => {
        const t=Math.max(0,Math.floor(ms/1000)), d=Math.floor(t/86400), h=Math.floor(t/3600)%24, m=Math.floor(t/60)%60, pad=n=>String(n).padStart(2,"0");
        return (d?d+"d ":"")+(d||h?h+"h ":"")+(d||h||m?(d||h?pad(m):m)+"m ":"")+(t>=60?pad(t%60):t%60)+"s";
    };
    L.playText = function (e, now) {
        if (!e || !e.k || !e.t) return "";
        const exact = ms => { const m = Math.floor(ms / 60_000), h = Math.floor(m / 60), d = Math.floor(h / 24); return (d >= 2 ? [[d, "d"], [h % 24, "h"]] : [[h, "h"], [m % 60, "m"]]).filter(([n]) => n).map(([n, w]) => n + w).join(" "); }; // "16h 42m"
        if (e.x) return exact(now - e.t) || "Just Started"; // we saw them start: to the minute
        const since = Math.min(e.t, e.c || e.t), least = exact(now - since); // already playing when we first looked: at least this long (a badge can prove they were on earlier)
        return least ? `${least}+` : "";
    };
    // Badges carry the exact time they were earned. badges = newest first [{ place, at }]. The newest ones from the game
    // they're in now (today, in one go) show they were already on back then. Returns that time, or 0.
    L.badgeClue = function (badges, place, entry, now) {
        let at = 0;
        for (const b of badges || []) {
            const t = new Date(b.at).getTime();
            if (!t || t > now || String(b.place) !== String(place)) break;
            if (now - t > 12 * 3_600_000 || (entry && entry.f && t < entry.f) || (at && at - t > 2 * 3_600_000)) break;
            at = t;
        }
        return at && (!entry || at < entry.t) ? at : 0;
    };
    L.durationText = ms => {
        const m = Math.floor(ms / 60_000);
        if (!(m >= 1)) return "";
        if (m < 60) return `${m}m`;
        const h = Math.floor(m / 60);
        if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
        const d = Math.floor(h / 24);
        return d === 1 ? "1 day" : `${d} days`;
    };
    L.shortNumber = n => {
        n = Number(n) || 0;
        for (const [size, unit] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (n >= size) {
            const v = n / size;
            return (v >= 100 ? String(Math.floor(v)) : (Math.floor(v * 10) / 10).toString()) + unit;
        }
        return String(n);
    };
    L.likedText = (up, down) => (up + down > 0 ? `${Math.round((up / (up + down)) * 100)}% liked` : "");
    L.agoText = (when, now) => {
        const t = Date.parse(when);
        if (Number.isNaN(t)) return "";
        const d = L.dayGap(t, now);
        if (d < 1) return "Today";
        if (d < 2) return "Yesterday";
        if (d < 30) return `${d} days ago`;
        const mo = Math.floor(d / 30.4);
        if (mo < 12) return mo <= 1 ? "1 month ago" : `${mo} months ago`;
        const y = Math.floor(d / 365) || 1;
        return y === 1 ? "1 year ago" : `${y} years ago`;
    };
    // Other connections in the exact same server as this friend
    L.alsoThere = (friends, presence, id) => {
        const g = presence[id] && presence[id].gameId;
        return g ? friends.filter(f => f.id !== String(id) && presence[f.id] && L.presenceKind(presence[f.id]) === "game" && presence[f.id].gameId === g) : [];
    };
    L.whoText = a => (a.username && a.username !== a.name ? `${a.name} (@${a.username})` : a.username ? `@${a.username}` : a.name || "Unknown");
    // Same game, but another server (or one their privacy hides)
    L.alsoPlaying = (friends, presence, id) => {
        const p = presence[id] || {}, near = new Set(L.alsoThere(friends, presence, id).map(f => f.id));
        return p.universeId && L.presenceKind(p) === "game" ? friends.filter(f => f.id !== String(id) && !near.has(f.id) && L.presenceKind(presence[f.id]) === "game" && presence[f.id].universeId === p.universeId) : [];
    };
    L.namesText = (names, far) => {
        const who = names.length <= 1 ? `${names[0] || ""}'s` : names.length === 2 ? `${names[0]} and ${names[1]} are` : `${names[0]}, ${names[1]} and ${names.length - 2} more are`;
        return `${who} ${far ? "playing this game too" : "in the same server"}`;
    };
    // Roblox only tells you the server when that friend lets you join, so no server = no Join button.
    L.canJoin = p => L.presenceKind(p) === "game" && !!(p && p.gameId);
    // Roblox's own link for joining one exact person (opens the app; follows them if they just switched servers)
    // Friends said to be in this server who really are, as far as Roblox says right now. Its server lists can be minutes behind, someone's own status isn't.
    // No answer about someone, or their server is private = they stay
    L.reallyIn = (people, now, server) => people.filter(f => { const p = now && now[String(f.id)]; return !p || p.isRestricted || (L.presenceKind(p) === "game" && (!p.gameId || p.gameId === server)); });
    L.joinLink = id => (/^\d{1,19}$/.test(String(id)) ? `roblox://userId=${id}` : "");

    // A saved color if it's a real one (#rrggbb), else the normal one
    L.colorOr = (color, normal) => (/^#[0-9a-f]{6}$/i.test(color || "") ? color.toLowerCase() : normal);

    // ---------- Your own theme ----------
    const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const hex = c => "#" + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
    L.mix = (a, b, part) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v * (1 - part) + y[i] * part)); }; // part of b in a
    const light = h => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    L.contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    // The same color if it can be read on all of these, else pushed towards white or black until it can
    L.readable = function (color, on, need) {
        const ok = c => on.every(b => L.contrast(c, b) >= need);
        if (ok(color)) return color;
        const worst = end => Math.min(...on.map(b => L.contrast(end, b)));
        const end = worst("#ffffff") >= worst("#000000") ? "#ffffff" : "#000000";
        for (let p = 0.05; p < 1; p += 0.05) { const c = L.mix(color, end, p); if (ok(c)) return c; }
        return end;
    };
    // 4 colors in, a whole theme out. What you pick is what you get: background, cards and buttons exactly, text and the
    // in-between ones only moved as far as it takes to still see them (3:1)
    L.customTheme = function (g) {
        const pick = k => L.colorOr(g[k], globalThis.RoblarxDefaults().general[k]);
        const bg = pick("customBg"), surface = pick("customCard"), accent = pick("customAccent"), text = L.readable(pick("customText"), [bg, surface], 3);
        const raised = L.mix(surface, text, 0.08);
        return {
            light: light(text) < light(bg), fixed: /* dark text on a lighter page = Roblox's light side, so its icons always fit your text */ text !== pick("customText"),
            vars: {
                "--rxc-bg": bg, "--rxc-surface": surface, "--rxc-raised": raised, "--rxc-border": L.mix(surface, text, 0.16), "--rxc-text": text,
                "--rxc-muted": L.readable(L.mix(text, surface, 0.35), [bg, surface, raised], 3), "--rxc-accent": accent,
                "--rxc-on-accent": L.contrast("#ffffff", accent) >= 3 ? "#ffffff" : "#101114", "--rxc-link": L.readable(accent, [bg, surface], 3),
            },
        };
    };

    // ---------- Server search ----------
    // rows = Roblox's server list, used = servers you were already sent to (newest first), by = "ping" | "decent" | "worst" | "most" | "least" | "random"
    const canJoin = s => s && /^[\w-]{1,64}$/.test(s.id || "") && s.maxPlayers > 0 && s.playing >= 0 && s.playing < s.maxPlayers, pingOf = s => (Number.isFinite(s.ping) && s.ping > 0 ? s.ping : Infinity);
    const byPing = (a, b) => (pingOf(a) === pingOf(b) ? b.playing - a.playing : pingOf(a) - pingOf(b));
    // Ping settings and Random: a server with under 5 people only when there's no other new one
    L.pickServer = function (rows, used = [], by = "ping") {
        const open = (rows || []).filter(canJoin), roomy = open.filter(s => s.maxPlayers - s.playing >= 2); // one free spot is often gone by the time you're in
        const fresh = list => list.filter(s => !used.includes(s.id)), lively = by === "most" || by === "least" ? roomy : roomy.filter(s => s.playing >= 5), pool = [fresh(lively), fresh(roomy), fresh(open), open.filter(s => s.id !== used[0]), open].find(l => l.length) || [];
        if (by === "random") return pool[Math.floor(Math.random() * pool.length)] || null;
        const known = s => (pingOf(s) === Infinity ? 1 : 0), middle = s => Math.abs(pingOf(s) - 90); // decent = in the middle of "Moderate" (60 to 120 ms)
        const order = { most: (a, b) => b.playing - a.playing || byPing(a, b), least: (a, b) => a.playing - b.playing || byPing(a, b), worst: (a, b) => known(a) - known(b) || pingOf(b) - pingOf(a) || 0, decent: (a, b) => known(a) - known(b) || middle(a) - middle(b) || 0 }[by] || byPing;
        return [...pool].sort(order)[0] || null;
    };
    // The server with the most friends, then the best ping. A full one can't be joined
    L.pickFriendServer = rows => (rows || []).filter(s => canJoin(s) && (s.players || []).some(p => p && p.id)).map(s => ({ ...s, players: s.players.filter(p => p && p.id) })).sort((a, b) => b.players.length - a.players.length || byPing(a, b))[0] || null;
    // ---------- Account safety ----------
    // The ONLY requests Roblarx can make: looking things up, the same way Roblox's own pages do. Anything that could
    // change something on the account (friend, message, trade, buy, settings...) isn't on the list, so it's refused.
    // The two POSTs are lookups too (Roblox wants the list of people in the request body).
    const ALLOWED = {
        GET: [
            /^thumbnails\.roblox\.com\/v1\/places\/gameicons$/,
            /^thumbnails\.roblox\.com\/v1\/assets$/,
            /^games\.roblox\.com\/v1\/games\/\d+\/servers\/(Public|Friend)$/, // the server lists on a game's page
            /^apis\.roblox\.com\/search-api\/omni-search$/, // Roblox's own search
            /^thumbnails\.roblox\.com\/v1\/games\/icons$/,
            /^users\.roblox\.com\/v1\/users\/authenticated$/,
            /^friends\.roblox\.com\/v1\/users\/\d+\/friends(\/find)?$/,
            /^thumbnails\.roblox\.com\/v1\/users\/avatar-headshot$/,
            /^thumbnails\.roblox\.com\/v1\/games\/multiget\/thumbnails$/,
            /^badges\.roblox\.com\/v1\/users\/\d+\/badges(\/awarded-dates)?$/,
            /^games\.roblox\.com\/v1\/games(\/votes)?$/,
            /^apis\.roblox\.com\/universes\/v1\/places\/\d+\/universe$/, // which game a badge's place belongs to
            /^economy\.roblox\.com\/v2\/assets\/\d+\/details$/, // a sub-place's name when that list doesn't have it
            /^develop\.roblox\.com\/v1\/universes\/\d+\/places$/, // the public list of a game's places (sub-place names)
        ],
        POST: [/^users\.roblox\.com\/v1\/users$/, /^presence\.roblox\.com\/v1\/presence\/users$/, /^thumbnails\.roblox\.com\/v1\/batch$/],
    };
    L.isAllowedRequest = function (url, method = "GET") {
        let u;
        try { u = new URL(url); } catch { return false; }
        return u.protocol === "https:" && !u.port && !u.username && (ALLOWED[String(method).toUpperCase()] || []).some(r => r.test(u.host + u.pathname));
    };
    // Is version a newer than b? ("0.12.0" is newer than "0.11.99")
    L.newerVersion = (a, b) => { const p = v => (/^\d+(\.\d+){0,3}$/.test(v || "") ? v.split(".").map(Number) : null), x = p(a), y = p(b); if (!x || !y) return false; for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
    // The bar under the version: does Roblarx work on the page you're on, and if not, what's wrong (the worst thing first).
    // page = what the page itself answered (content.js), null = no answer
    const PARTS = { friendPins: "The friends list", homeLayout: "The Home layout", continueLive: "Continue live", joinPop: "The Join window", activityLook: "The new look", quickCards: "Quick Play", myPlaytime: "My Playtime", yearRecap: "The yearly recap", robuxUsd: "Robux prices", searchTop: "Search", serverPick: "Server picks", servers: "The server list" };
    L.pageStatus = ({ url = "", loading = false, page = null, version = "", watch = {}, online = true, me = true, background = true, full = false, now = Date.now() }) => {
        const HELP = [[/loading|working/, "Refresh the page and check if it helps"], [/Older version/, "Refresh the page to get the new one"], [/internet/, "Check your Wi-Fi or cable"], [/signed in/, "Sign in on roblox.com"], [/slow down/, "Wait a few minutes, it goes on by itself"], [/full/, "Lower \"Delete stats after\" in Settings"], [/./, "Wait a few minutes, Roblox may be having problems"]];
        const bad = text => ({ text, look: "warn", help: HELP.find(h => h[0].test(text))[1] }); // the bar says what's wrong, its i has one short tip
        if (!/^https:\/\/www\.roblox\.com\//.test(url)) return { text: /^https:\/\/([a-z0-9-]+\.)*roblox\.com\//.test(url) ? "Roblarx isn't used on this Roblox page" : "Roblox.com not detected", look: "" };
        if (!online) return bad("No internet");
        if (loading && !(page && page.started)) return { text: "Loading…", look: "" };
        if (!page || !page.started) return page && now - page.since < 5000 ? { text: "Loading…", look: "" } : bad("Roblarx isn't loading");
        if (page.version !== version) return bad("Older version on this page");
        const broke = [...new Set(page.broke || [])];
        if (broke.length) return bad(`${broke.length > 1 ? `${broke.length} parts of Roblarx aren't` : `${PARTS[broke[0]] || "A part of Roblarx"} isn't`} working`);
        if (full) return bad("Storage is full, new stats can't be saved");
        if (page.slow) return bad("Roblox said slow down");
        if (background && watch.ok === false && now - watch.at < 15 * 60_000) { if (watch.text !== "Open Roblox once") return bad(watch.text || "Friends can't be checked"); if (!me) return bad("Not signed in"); }
        return { text: "Working on roblox.com", look: "on" };
    };
    L.LISTED = 2000; // above this it's only "2,000+": Roblox doesn't list every server of a giant game, and where it stops differs (143,000 playing: about 2,000 listed, 303,000 playing: more than 3,300)
    // How many public servers a game has. near = the ones loaded so far, far = the hundred from the other end of the list, players = everyone in the game
    L.serverTotal = (near, far, players, { done = false, fresh = true, count = near.length, least = 0 } = {}) => {
        const num = n => n.toLocaleString("en-US"), say = (servers, exact) => { const pages = Math.max(1, Math.ceil(servers / 10)), a = exact ? "" : "~"; return { servers, pages, exact, text: `${a}${num(pages)} (${a}${num(servers)} ${servers === 1 ? "server" : "servers"})` }; };
        const atLeast = n => ({ servers: n, pages: Math.ceil(n / 10), exact: null, text: `${num(Math.ceil(n / 10))}+ (${num(n)}+ servers)` });
        const have = near.length, ids = new Set(near.map(s => s.id)), rest = far.filter(s => !ids.has(s.id)), both = have + rest.length;
        if (done) return say(count, true);
        if (rest.length < far.length) return say(both, fresh); // the two ends meet: that's all of them
        const left = players - [...near, ...rest].reduce((n, s) => n + s.playing, 0);
        if (!far.length || !(players > 0)) return atLeast(Math.max(least, have));
        const sorted = list => list.map(s => s.playing).sort((a, b) => a - b), n = sorted(near), f = sorted(far), full = n[n.length >> 1] >= f[f.length >> 1];
        const hi = full ? n[0] : f[0], lo = full ? f[f.length - 1] : n[n.length - 1], between = Math.max(1, (hi + lo) / 2); // the ones in the middle are as full as something between the two ends
        const servers = both + Math.max(0, left) / between; if (servers > L.LISTED) return atLeast(Math.max(L.LISTED, least, have));
        const step = servers >= 500 ? 50 : 10;
        return say(Math.max(both + 1, least + 10, Math.round(servers / step) * step), false);
    };
    // How long `looks` more looks at a server list take: Roblox allows 3 a minute and counts from the full minute
    L.lookWait = (looks, now, held = true) => { const minutes = Math.ceil((held ? looks : looks - 3) / 3); if (minutes < 1) return ""; const s = Math.ceil((60_000 - now % 60_000) / 1000) + 60 * (minutes - 1); return s < 60 ? `${s}s` : `${Math.ceil(s / 60)}m`; }; // held = this minute's three are used up
    // Hard speed limit: how long to wait so no 60 seconds ever hold more than `max` requests (times = past requests)
    L.waitForSlot = (times, now, max = 60) => {
        const recent = times.filter(t => now - t < 60_000);
        return recent.length < max ? 0 : recent[recent.length - max] + 60_000 - now;
    };

    // ---------- Keeping your data safe ----------
    // The part of the saved data that's really yours: settings and your order for every account. Not the lists and
    // counters that Roblarx can load again by itself.
    L.yourData = all => Object.fromEntries(Object.entries(all || {}).filter(([k]) => k === "settings" || k === "dataVersion" || k.startsWith("order:") || k.startsWith("layout:") || k.startsWith("personal:") || k.startsWith("year:") || k.startsWith("yearSmall:") || k.startsWith("yearMute:") || k.startsWith("yearHead:") || k.startsWith("playView:") || k.startsWith("serverSort:")));
    // Bring the second copy back only when the main data is completely gone (never over anything that's still there).
    L.shouldRestore = (all, copy) => Object.keys(L.yourData(all)).length === 0 && !!copy && copy.app === "Roblarx" && !!copy.data
        && typeof copy.data === "object" && Object.keys(L.yourData(copy.data)).length > 0;

    // Recover missing account records without rolling back surviving settings or timers.
    L.recoveryData = (all, copy) => {
        if (all?.settings?.general?.secondCopy === false || copy?.app !== "Roblarx" || !copy.data) return {};
        if (L.shouldRestore(all, copy)) return L.yourData(copy.data);
        return Object.fromEntries(Object.entries(copy.data).filter(([key,value]) =>
            !Object.hasOwn(all,key) && (/^personal:\d+$/.test(key) && value?.games && typeof value.games === "object" ||
                /^year:\d+:\d{4}$/.test(key) && value?.d && typeof value.d === "object" ||
                /^yearHead:\d+:\d{4}$/.test(key) && /^data:image\//.test(value?.img || "") ||
                /^year(?:Small|Mute):\d+$/.test(key) && Number.isInteger(value) ||
                (/^serverSort:(?:guest|\d+)$/.test(key) && ["players","open","ping","recommended"].includes(value)) ||
                /^playView:\d+$/.test(key) && ["month","all","recent"].includes(value))));
    };
    root.RoblarxLogic = L;
    if (typeof module !== "undefined" && module.exports) module.exports = L;
})(typeof globalThis !== "undefined" ? globalThis : this);
