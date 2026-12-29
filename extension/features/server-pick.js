// Roblarx - Server search: Play on a game's page and our own Join on a game go to a server we picked, instead of Roblox's pick.
// A friend is in the game: their server (unless "Ignore friends" is on). Otherwise the best one in Roblox's list for what you chose (Home > Server search),
// and never one you were sent to before while there are others. Best Ping: Roblox picks, only Roblox knows your ping to a server (the "ping" in its list is the same for everyone). Roblox gives 100 at a time: Random looks at the fullest 100 and the emptiest 100. No answer: asked again, up to 12 seconds. Roblox's own join is only for when there's nothing to pick from (no open server, or still no list).
// Only looks up the two server lists. The join itself is Roblox's own link, the same one as Join on a server.
(function () {
    const R = globalThis.Roblarx, L = globalThis.RoblarxLogic, el = R.el, FRESH = 60_000, SLOW = 12_000, TRIES = 5, MORE = 1200, KEEP = 60;
    const PLAY = '#game-details-play-button-container [data-testid="play-button"]', OURS = "a.roblarx-play-join, a.roblarx-topgame-join"; // Roblox's Buy, Unlock and age buttons have other names: never touched
    const mine = () => R.settings.of("general"), lists = new Map();
    const placeHere = () => (/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?games\/(\d+)/i.exec(location.pathname) || [])[1] || "";

    const wait = ms => new Promise(r => setTimeout(r, ms));
    async function lookUp(place, by, key) {
        const get = order => R.request(`https://games.roblox.com/v1/games/${place}/servers/Public?sortOrder=${order}&excludeFullGames=true&limit=100`, {}, true).then(r => r?.data || []);
        let rows; for (let n = 1; !rows; n++) try { rows = await get(by === "least" ? "Asc" : "Desc"); } catch (e) { if (n >= TRIES) throw e; await wait(1500); }
        const list = { at: Date.now(), rows }; lists.set(key, list);
        if (by === "random" && rows.length >= 100) { // under 100 = that's already all of them
            const more = get("Asc").then(low => { const have = new Set(rows.map(s => s.id)); list.rows = [...rows, ...low.filter(s => !have.has(s.id))]; }).catch(() => { });
            await Promise.race([more, wait(MORE)]); // slow or no answer: the first list is enough
        }
        return list;
    }
    async function find(place) {
        const me = ((await R.store.get("me")) || {}).id;
        let near = mine().serverPickAlone === true ? [] : ((await R.request(`https://games.roblox.com/v1/games/${place}/servers/Friend?limit=25`, {}, true).catch(() => null))?.data || []).map(s => ({ ...s, players: (s.players || []).filter(p => p && p.id) })).filter(s => s.players.length);
        if (near.length) { // that list can be behind: only a server they're in right now
            const ids = [...new Set(near.flatMap(s => s.players.map(p => String(p.id))))].slice(0, 50), now = await Promise.race([R.api.presence(ids, true).catch(() => null), wait(1500).then(() => null)]);
            near = near.map(s => ({ ...s, players: L.reallyIn(s.players, now, s.id) }));
        }
        const friend = L.pickFriendServer(near);
        if (friend) {
            const who = friend.players[0], f = me && ((await R.store.get("friends:" + me))?.list || []).find(x => String(x.id) === String(who.id));
            return { server: friend, who: f?.displayName || f?.name || who.displayName || who.name || "a friend" };
        }
        const by = mine().serverPickBy; if (!["most", "least", "random"].includes(by)) return null; // Best Ping, also for the old Decent and Worst Ping: Roblox's own join
        const key = place + by; let had = lists.get(key);
        if (!had || Date.now() - had.at > FRESH) {
            const old = had && had.rows.length && Date.now() - had.at < 10 * FRESH ? had : null, load = lookUp(place, by, key);
            had = await (old ? Promise.race([load, wait(3500).then(() => old)]) : load).catch(() => old); if (!had) return null; // slow: the list from a few minutes ago is still better than Roblox's pick
        }
        const all = (await R.store.get("pickedServers")) || {}, server = L.pickServer(had.rows, all[place] || [], by); if (!server) return null;
        const next = { ...all }; delete next[place]; // newest game last, the oldest ones go
        await R.store.set("pickedServers", Object.fromEntries([...Object.entries(next).slice(-29), [place, [server.id, ...(all[place] || []).filter(x => x !== server.id)].slice(0, KEEP)]]));
        return { server, who: "" };
    }

    function start() {
        let signedIn = false, busy = false, letGo = false;
        const who = () => R.store.get("me").then(m => { signedIn = !!m?.id; }).catch(() => { }); who();
        const open = link => { const a = el("a", { href: link, hidden: true }); a.rxPicked = true; document.body.append(a); a.click(); a.remove(); };
        const click = e => {
            const t = e.target.closest ? e.target : null; if (!t || letGo || e.button !== 0 || !signedIn || mine().serverPick === false) return;
            const ours = t.closest(OURS), play = ours ? null : t.closest(PLAY); if (!ours && !play) return;
            const place = ours ? (/placeId=(\d+)/.exec(ours.getAttribute("href") || "") || [])[1] : placeHere(); if (!place) return;
            e.preventDefault(); e.stopImmediatePropagation(); if (busy) return; busy = true;
            const job = { stop: false }, found = Promise.race([find(place).catch(() => null), new Promise(r => setTimeout(r, SLOW, null))]);
            R.joinPop?.("", ours ? ours.dataset.game || "" : document.querySelector("h1")?.textContent.trim() || "", null, "", { found, job });
            found.then(r => {
                busy = false; if (job.stop) return; // you closed the pop-up before there was a server
                if (r) return open(`roblox://experiences/start?placeId=${place}&gameInstanceId=${r.server.id}`);
                if (ours) return open(ours.getAttribute("href"));
                letGo = true; try { (play.isConnected ? play : document.querySelector(PLAY))?.click(); } finally { letGo = false; }
            });
        };
        document.addEventListener("click", click, true); R.store.watch(ch => { if (ch.me) who(); });
        return () => document.removeEventListener("click", click, true);
    }
    R.feature({ id: "serverPick", matches: () => true, start });
})();
