// Roblarx - pure logic (no browser APIs), shared by the content script, the popup and the tests.
(function (root) {
    const L = {};

    // ---------- Presence ----------
    // Roblox presence types: 0 offline, 1 online (website/app), 2 in game, 3 in Studio, 4 invisible.
    L.presenceKind = p => {
        const t = p && p.userPresenceType;
        return t === 2 ? "game" : t === 3 ? "studio" : t === 1 ? "online" : "offline";
    };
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
    L.checkBatch = function (friends, order, presence, from, first = 100, turn = 50) {
        const all = friends.map(f => String(f.id)), has = new Set(all);
        const front = [...new Set([...(order || []).map(String).filter(id => has.has(id)), ...all.filter(id => L.presenceKind(presence[id]) !== "offline")])].slice(0, first);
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
    const GAP = 6 * 60_000, HICCUP = 3 * 60_000;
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
            if (!keep.last) delete keep.last; if (!keep.o) delete keep.o; if (!keep.h || !keep.h.length) delete keep.h;
            if (kind !== "game") {
                if (old && old.k && recent && (!old.a || now - old.a <= HICCUP)) {
                    if (!old.a) changed = true;
                    out[id] = { ...old, a: old.a || now, s: now, v: kind };
                } else {
                    if (!old || old.k || old.v !== kind) changed = true;
                    out[id] = { k: "", s: now, v: kind, ...keep };
                    if (old && old.k) { // the session that just ended
                        out[id].last = { k: old.k, pl: old.pl || "", n: old.n || "", t: old.t, x: old.x || 0, f: old.f, c: old.c, end: old.a || old.s, w: old.w || [] };
                        // Activity history (Settings): past sessions, for stats; off = 0 days
                        const h = (old.h || []).concat(keepDays > 0 ? [out[id].last] : []).filter(x => now - x.end < keepDays * 86_400_000).slice(-20);
                        if (h.length) out[id].h = h; else delete out[id].h;
                        if (kind === "offline" && !out[id].o) out[id].o = old.a || now;
                    }
                }
                continue;
            }
            const k = String(p.universeId || p.rootPlaceId || p.placeId || "hidden"), g = p.gameId || "";
            const n = p.lastLocation || "", mates = (servers[g] || []).filter(x => x !== id);
            if (old && old.k === k && (recent || (g && old.g === g))) {
                const w = [...new Set([...(old.w || []), ...mates])].slice(0, 12);
                if (old.g !== g || old.a || w.length !== (old.w || []).length) changed = true;
                out[id] = { ...old, k, g, s: now, v: kind, n: n || old.n || "", w, pl: String(p.rootPlaceId || p.placeId || old.pl || "") };
                delete out[id].a; delete out[id].o;
            } else {
                out[id] = { k, g, t: now, x: recent ? 1 : 0, s: now, v: kind, n, w: mates.slice(0, 12), pl: String(p.rootPlaceId || p.placeId || "") };
                if (old && old.last) out[id].last = old.last;
                if (old && old.h && keepDays > 0) out[id].h = old.h;
                if (!recent && old && old.s && old.k !== k) out[id].f = old.a || old.s;
                changed = true;
            }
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
                presence[id] = { userId: Number(id), userPresenceType: Number(e.p) || 0, universeId: Number(e.k) || null, gameId: e.g || null, lastLocation: e.n || "", rootPlaceId: Number(e.pl) || null };
            }
            if (!Object.keys(presence).length) continue;
            const servers = new Set(Object.values(presence).map(p => p.gameId).filter(Boolean));
            for (const [id, r] of Object.entries(out)) // friends already in one of those servers: still there, and they count as "with"
                if (!presence[id] && r && r.v === "game" && r.g && servers.has(r.g)) presence[id] = { userId: Number(id), userPresenceType: 2, universeId: Number(r.k) || null, gameId: r.g, lastLocation: r.n || "", rootPlaceId: Number(r.pl) || null };
            const before = out; out = L.trackPlaying(out, presence, t, keepDays).play;
            activity.push(...L.activityFrom(before, out, t).filter(a => list.some(e => String(e.id) === a.id)));
            for (const n of L.alertsFrom(before, out, (picked || []).filter(id => list.some(e => String(e.id) === String(id))), opts || {}, t)) news.push({ ...n, at: t });
        }
        return { play: out, news, activity };
    };
    // Notifications: who just joined a game or came online, among the people you picked. Only real changes we saw
    // happen (their status a few minutes ago is known), so opening the browser never sends a burst of old news.
    L.alertsFrom = function (before, after, watch, opts, now) {
        const out = [];
        for (const id of watch || []) {
            const a = after && after[id], b = before && before[id];
            if (!a || !b || !b.v || now - b.s > GAP) continue;
            // Follows your switches: both on + straight from offline into a game = one "is on, playing <game>";
            // game only = "joined <game>"; online only = "is online"
            const game = opts.game !== false, online = opts.online !== false, fromOff = b.v === "offline";
            // "joined Ari in <game>": a friend who was already in that same server
            const host = a.v === "game" && a.g ? (a.w || []).find(m => m !== id && before && before[m] && before[m].v === "game" && before[m].g === a.g) : null;
            if (a.v === "game" && b.v !== "game" && game) out.push({ id, kind: "game", game: a.n || "", on: fromOff && online, ...(host ? { with: String(host) } : {}) });
            else if (fromOff && a.v !== "offline" && online) out.push({ id, kind: "online" });
        }
        return out;
    };
    // Activity log: what changed between two snapshots (game / who with / online / offline / left a game)
    L.activityFrom = function (before, after, now) {
        const out = [];
        for (const [id, a] of Object.entries(after || {})) {
            const b = before && before[id]; if (!a || !b || !b.v || !a.v) continue;
            if (a.v === "game" && (b.v !== "game" || b.g !== a.g)) {
                const host = a.g ? (a.w || []).find(m => m !== id && before[m] && before[m].v === "game" && before[m].g === a.g) : null;
                out.push({ t: now, id, kind: "game", game: a.n || "", pl: a.pl || "", k: a.k || "", on: b.v === "offline", ...(host ? { with: String(host) } : {}) });
            } else if (b.v === "game" && a.v === "online") out.push({ t: now, id, kind: "left" });
            else if (b.v === "offline" && a.v === "online") out.push({ t: now, id, kind: "online" });
            else if (b.v !== "offline" && a.v === "offline") out.push({ t: now, id, kind: "offline" });
            else if (a.v === "studio" && b.v !== "studio") out.push({ t: now, id, kind: "studio" });
        }
        return out;
    };
    // Hovering a game in the log: how long that session lasted (until their next change), when it started, who with
    L.activityDetails = function (e, all, now) {
        const next = (all || []).filter(x => x.id === e.id && x.t > e.t).sort((a, b) => a.t - b.t)[0];
        const mins = Math.max(1, Math.round(((next ? next.t : now) - e.t) / 60_000));
        const long = mins < 60 ? `~${mins} min` : `~${Math.round(mins / 6) / 10} h`;
        return { played: next ? `Played ${long}` : `Playing for ${long} so far`, link: e.pl ? `https://www.roblox.com/games/${e.pl}` : "" };
    };
    L.activityText = function (e, name, withName) {
        if (e.kind === "game" || e.kind === "online") return L.alertText(e, name, withName);
        return `${name} ${e.kind === "left" ? "left their game" : e.kind === "studio" ? "is in Roblox Studio" : "went offline"}`;
    };
    // The words of a notification: "Ari is online" / "Kai joined Tycoon Life" / "Kai joined Ari in Tycoon Life" / "Kai is on, playing Tycoon Life"
    L.alertText = function (n, name, withName) {
        if (n.kind !== "game") return `${name} is online`;
        const g = n.game || "a game";
        if (withName) return n.on ? `${name} is on, joined ${withName} in ${g}` : `${name} joined ${withName} in ${g}`;
        return n.on ? `${name} is on, playing ${g}` : `${name} joined ${g}`;
    };
    // "Today, 3:12 PM" / "Yesterday, 11:40 PM" / "Dec 15, 9:03 PM"
    L.whenText = function (t, now) {
        if (!t) return "";
        const d = new Date(t), days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
        const at = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ");
        return `${days <= 0 ? "Today" : days === 1 ? "Yesterday" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${at}`;
    };
    // The card's "Time:" value. "~" = about. Minutes only under an hour when we saw them start; else whole hours.
    L.playText = function (e, now) {
        if (!e || !e.k || !e.t) return "";
        const H = 3_600_000, unit = (n, one, many) => `${n}${n === 1 ? ` ${one}` : ` ${many}`}`;
        const hours = ms => { const h = Math.max(1, Math.round(ms / H)); return h < 48 ? unit(h, "hour", "hours") : unit(Math.round(h / 24), "day", "days"); };
        const about = ms => (ms < H ? "under an hour" : "~" + hours(ms));
        if (e.x) { const m = Math.floor((now - e.t) / 60_000); return m < 1 ? "just started" : m < 60 ? unit(m, "minute", "minutes") : about(now - e.t); }
        const latest = Math.min(e.t, e.c || e.t); // they were on by then for sure
        if (e.f && latest - e.f <= 2 * H) return about(now - (e.f + latest) / 2);
        if (e.c) return about(now - e.c);
        if (e.f) { const lo = Math.max(1, Math.round((now - latest) / H)), hi = Math.max(lo + 1, Math.round((now - e.f) / H)); return hi < 48 ? `${lo} to ${hi} hours` : `${lo}+ hours`; }
        return now - e.t >= H ? `${Math.floor((now - e.t) / H)}+ ${Math.floor((now - e.t) / H) === 1 ? "hour" : "hours"}` : ""; // no clue yet: nothing rather than something useless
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
        if (m < 60) return `${m} min`;
        const h = Math.floor(m / 60);
        if (h < 24) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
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
        const d = Math.floor((now - t) / 86_400_000);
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
    // 4 colors in, a whole theme out
    L.customTheme = function (g) {
        const pick = k => L.colorOr(g[k], globalThis.RoblarxDefaults().general[k]);
        const bg = pick("customBg"), surface = pick("customCard"), accent = pick("customAccent"), text = L.readable(pick("customText"), [bg, surface], 7);
        const raised = L.mix(surface, text, 0.08);
        return {
            light: light(bg) > 0.3, fixed: text !== pick("customText"),
            vars: {
                "--rxc-bg": bg, "--rxc-surface": surface, "--rxc-raised": raised, "--rxc-border": L.mix(surface, text, 0.16), "--rxc-text": text,
                "--rxc-muted": L.readable(L.mix(text, surface, 0.35), [bg, surface, raised], 4.5), "--rxc-accent": accent,
                "--rxc-on-accent": L.contrast("#ffffff", accent) >= 3 ? "#ffffff" : "#101114", "--rxc-link": L.readable(accent, [bg, surface], 4.5),
            },
        };
    };

    // ---------- Account safety ----------
    // The ONLY requests Roblarx can make: looking things up, the same way Roblox's own pages do. Anything that could
    // change something on the account (friend, message, trade, buy, settings...) isn't on the list, so it's refused.
    // The two POSTs are lookups too (Roblox wants the list of people in the request body).
    const ALLOWED = {
        GET: [
            /^users\.roblox\.com\/v1\/users\/authenticated$/,
            /^friends\.roblox\.com\/v1\/users\/\d+\/friends(\/find)?$/,
            /^thumbnails\.roblox\.com\/v1\/users\/avatar-headshot$/,
            /^thumbnails\.roblox\.com\/v1\/games\/multiget\/thumbnails$/,
            /^badges\.roblox\.com\/v1\/users\/\d+\/badges(\/awarded-dates)?$/,
            /^games\.roblox\.com\/v1\/games(\/votes)?$/,
        ],
        POST: [/^users\.roblox\.com\/v1\/users$/, /^presence\.roblox\.com\/v1\/presence\/users$/],
    };
    L.isAllowedRequest = function (url, method = "GET") {
        let u;
        try { u = new URL(url); } catch { return false; }
        return u.protocol === "https:" && !u.port && !u.username && (ALLOWED[String(method).toUpperCase()] || []).some(r => r.test(u.host + u.pathname));
    };
    // Hard speed limit: how long to wait so no 60 seconds ever hold more than `max` requests (times = past requests)
    L.waitForSlot = (times, now, max = 60) => {
        const recent = times.filter(t => now - t < 60_000);
        return recent.length < max ? 0 : recent[recent.length - max] + 60_000 - now;
    };

    // ---------- Keeping your data safe ----------
    // The part of the saved data that's really yours: settings and your order for every account. Not the lists and
    // counters that Roblarx can load again by itself.
    L.yourData = all => Object.fromEntries(Object.entries(all || {}).filter(([k]) => k === "settings" || k === "dataVersion" || k.startsWith("order:") || k.startsWith("layout:")));
    // Bring the second copy back only when the main data is completely gone (never over anything that's still there).
    L.shouldRestore = (all, copy) => Object.keys(L.yourData(all)).length === 0 && !!copy && copy.app === "Roblarx" && !!copy.data
        && typeof copy.data === "object" && Object.keys(L.yourData(copy.data)).length > 0;

    root.RoblarxLogic = L;
    if (typeof module !== "undefined" && module.exports) module.exports = L;
})(typeof globalThis !== "undefined" ? globalThis : this);
