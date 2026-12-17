// Roblarx - the one place every Roblox request goes through, on the page and in the background.
(function (root) {
    const L = root.RoblarxLogic;
    const log = (...a) => console.debug("[Roblarx]", ...a);

    // ---------- Gentle Roblox data helper ----------
    // One request at a time, a short gap between them, and a long pause if Roblox says "slow down" (429).
    const GAP_MS = 300;
    const line = []; // waiting requests; what you're hovering right now goes to the front
    let working = false;
    let pauseUntil = 0;
    let backoff = 15_000;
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
        const wait = Math.max(0, pauseUntil - Date.now());
        if (wait) await new Promise(r => setTimeout(r, wait));
        const headers = { Accept: "application/json", ...(opts.body ? { "Content-Type": "application/json" } : {}), ...(csrf && opts.method === "POST" ? { "x-csrf-token": csrf } : {}) };
        let res = await go(url, { credentials: "include", ...opts, headers });
        if (res.status === 403 && opts.method === "POST" && res.headers.get("x-csrf-token")) { // Roblox hands out the token on the first try
            csrf = res.headers.get("x-csrf-token");
            res = await go(url, { credentials: "include", ...opts, headers: { ...headers, "x-csrf-token": csrf } });
        }
        if (res.status === 429) {
            pauseUntil = Date.now() + backoff;
            log("Roblox said slow down; pausing", backoff / 1000, "s");
            backoff = Math.min(backoff * 2, 5 * 60_000);
            throw new Error("rate limited");
        }
        backoff = 15_000;
        if (!res.ok) throw new Error(`${res.status} ${url}`);
        return res.json();
    }
    async function work() {
        if (working) return;
        working = true;
        while (line.length) {
            const job = line.shift();
            await send(job.url, job.opts).then(job.resolve, job.reject);
            await new Promise(r => setTimeout(r, GAP_MS));
        }
        working = false;
    }
    const request = (url, opts, first = false) => new Promise((resolve, reject) => {
        const job = { url, opts, first, resolve, reject };
        const at = first ? line.findIndex(j => !j.first) : -1; // behind other hover lookups, ahead of the rest
        if (at < 0) line.push(job); else line.splice(at, 0, job);
        work();
    });
    // Who's offline / online / in which game, 50 people per request
    async function presence(ids, first = false) { // first = someone just changed: ahead of the routine checks
        const out = {};
        for (let i = 0; i < ids.length; i += 50) {
            const r = await request("https://presence.roblox.com/v1/presence/users", { method: "POST", body: JSON.stringify({ userIds: ids.slice(i, i + 50).map(Number) }) }, first);
            for (const p of r.userPresences || []) out[String(p.userId)] = p;
        }
        return out;
    }
    root.RoblarxNet = { request, presence, pausedUntil: () => pauseUntil };
})(typeof globalThis !== "undefined" ? globalThis : this);
