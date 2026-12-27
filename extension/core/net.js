// Roblarx - the one place every Roblox request goes through, on the page and in the background.
(function (root) {
    const L = root.RoblarxLogic;
    const log = (...a) => console.debug("[Roblarx]", ...a);

    // ---------- Gentle Roblox data helper ----------
    // One request at a time, a short gap between them, and a long pause if Roblox says "slow down" (429).
    const GAP_MS = 300;
    const line = []; // waiting requests; what you're hovering right now goes to the front
    let working = false;
    // "Slow down" only pauses the part of Roblox that said it (its limits are counted per part): one busy list never holds up where your friends are
    const pauses = new Map(), hostOf = url => new URL(url).host, pauseOf = url => (pauses.get(hostOf(url)) || { until: 0 }).until;
    const slowDown = url => { const h = hostOf(url), wait = (pauses.get(h) || {}).next || 15_000; pauses.set(h, { until: Date.now() + wait, next: Math.min(wait * 2, 5 * 60_000) }); return wait; };
    let csrf = "";
    let sent = [];
    async function go(url, opts) { // every single request passes here: only allowed lookups, at most 60 a minute
        if (!L.isAllowedRequest(url, opts.method)) throw new Error(`blocked: not a lookup Roblarx is allowed to make (${opts.method || "GET"} ${url})`);
        const slot = L.waitForSlot(sent, Date.now());
        if (slot > 0) await new Promise(r => setTimeout(r, slot));
        sent = sent.filter(t => Date.now() - t < 60_000).concat(Date.now());
        return fetch(url, opts);
    }
    async function send(url, opts = {}) {
        const wait = Math.max(0, pauseOf(url) - Date.now());
        if (wait) await new Promise(r => setTimeout(r, wait));
        const headers = { Accept: "application/json", ...(opts.body ? { "Content-Type": "application/json" } : {}), ...(csrf && opts.method === "POST" ? { "x-csrf-token": csrf } : {}) };
        let res = await go(url, { credentials: "include", ...opts, headers });
        if (res.status === 403 && opts.method === "POST" && res.headers.get("x-csrf-token")) { // Roblox hands out the token on the first try
            csrf = res.headers.get("x-csrf-token");
            res = await go(url, { credentials: "include", ...opts, headers: { ...headers, "x-csrf-token": csrf } });
        }
        if (res.status === 429) {
            log("Roblox said slow down; pausing", hostOf(url), slowDown(url) / 1000, "s");
            throw new Error("rate limited");
        }
        pauses.delete(hostOf(url));
        if (!res.ok) throw new Error(`${res.status} ${url}`);
        return res.json();
    }
    async function work() {
        if (working) return;
        working = true;
        while (line.length) {
            const at = line.findIndex(j => pauseOf(j.url) <= Date.now()); // the first one that may go; the others keep their place
            if (at < 0) { await new Promise(r => setTimeout(r, Math.min(1000, Math.max(50, Math.min(...line.map(j => pauseOf(j.url))) - Date.now())))); continue; }
            const job = line.splice(at, 1)[0];
            await send(job.url, job.opts).then(job.resolve, job.reject);
            await new Promise(r => setTimeout(r, GAP_MS));
        }
        working = false;
    }
    // Roblox's server lists: 3 looks a minute, so they never stand in the line or hold it up
    const request = (url, opts, first = false) => /\/servers\/\w+$/.test(url.split("?")[0]) ? live(url) : new Promise((resolve, reject) => {
        const job = { url, opts, first, resolve, reject };
        const at = first ? line.findIndex(j => !j.first) : -1; // behind other hover lookups, ahead of the rest
        if (at < 0) line.push(job); else line.splice(at, 0, job);
        work();
    });
    // What you're typing right now can't wait in the line. Same safe list and same 60 a minute, and it leaves the last 10 for the rest
    const recent = () => sent.filter(t => Date.now() - t < 60_000).length;
    const slowed = new Map(); // "slow down" on one of these pauses only that one: your friends don't wait because of a search
    async function live(url) {
        const path = url.split("?")[0], s = slowed.get(path) || { until: 0, next: 3000 }, later = ms => Object.assign(new Error("try again later"), { again: Math.max(500, ms) });
        const until = Math.max(s.until, pauseOf(url)) - Date.now(); if (until > 0) throw later(until);
        if (recent() >= 50) throw later(5000);
        const res = await go(url, { credentials: "include", headers: { Accept: "application/json" } });
        if (res.status === 429) { slowed.set(path, { until: Date.now() + s.next, next: Math.min(s.next * 2, /\/servers\/\w+$/.test(path) ? 5000 : 5 * 60_000) }); log("Roblox said slow down; pausing this lookup", s.next / 1000, "s"); throw later(s.next); }
        if (!res.ok) throw new Error(`${res.status} ${url}`);
        slowed.delete(path); return res.json();
    }
    // Who's offline / online / in which game, 50 people per request
    async function presence(ids, first = false) { // first = someone just changed: ahead of the routine checks
        const out = {};
        for (let i = 0; i < ids.length; i += 50) {
            const r = await request("https://presence.roblox.com/v1/presence/users", { method: "POST", body: JSON.stringify({ userIds: ids.slice(i, i + 50).map(Number) }) }, first);
            for (const p of r.userPresences || []) out[String(p.userId)] = p;
        }
        return out;
    }
    // Someone's newest badges with the time they earned them (empty if their privacy hides it)
    async function badges(userId, first = false, seen = null) { // seen = the badges from last time: still the same = nothing new, so the second lookup (their dates) is skipped
        const base = `https://badges.roblox.com/v1/users/${Number(userId)}/badges`;
        const list = ((await request(`${base}?limit=10&sortOrder=Desc`, {}, first)).data || []).filter(b => b.awarder);
        const same = list.map(b => b.id).join(); if (seen && seen[userId] === same) return [];
        if (!list.length) { if (seen) seen[userId] = ""; return []; }
        const dates = new Map(((await request(`${base}/awarded-dates?badgeIds=${list.map(b => Number(b.id)).join(",")}`, {}, first)).data || []).map(x => [String(x.badgeId), x.awardedDate]));
        if (seen) seen[userId] = same;
        return list.map(b => ({ place: b.awarder.id, name: b.name || "", game: (b.awardingUniverse && b.awardingUniverse.name) || "", at: dates.get(String(b.id)) })).filter(b => b.at).sort((x, y) => new Date(y.at) - new Date(x.at));
    }
    root.RoblarxNet = { badges, request, live, recent, presence, pausedUntil: () => Math.max(pauseOf("https://presence.roblox.com"), pauseOf("https://users.roblox.com")) };
})(typeof globalThis !== "undefined" ? globalThis : this);
