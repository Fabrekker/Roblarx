// Roblarx - "Loading Roblox Launcher": a small pop-up in the middle of the page after you click Join in Roblarx.
// It only shows that something is happening: the join itself is Roblox's own link and goes on whatever happens here.
// Gone 2 seconds after Roblox's window covers the browser. Roblox running, its small loading window or the server's ping being there
// is not "open": it stays. A Roblox window that doesn't cover everything: once it's in front and Roblox says you're in the game.
// Also with the X or Esc, or after 25 seconds (a minute if Roblox is still loading in front). Switch: Website > Joining pop-up.
// Roblox's own "Roblox is now loading" (its Join and Play buttons) is never seen, this one is there instead. Roblox checks inside
// that box if it's installed, so the box goes on out of sight; when it turns into "Download Roblox", it's shown, untouched.
// After a Join of ours nobody checks that, so we do: the helper knows it right away. Without it (a page can't look for a program),
// "Download Roblox" comes for the last 7 of the 25 seconds if nothing opened.
(function () {
    const R = globalThis.Roblarx, L = globalThis.RoblarxLogic, el = R.el, EVERY = 2500, LONGEST = 25_000, SLOWEST = 35_000, COVERED = 2000, LAST = 7000, SURE = 30_000, MOST = 6500, QUICK = 1000, SLOW = 1500;
    const on = () => R.settings.of("general").joinPop !== false;
    const svg = (box, cls, inner) => document.importNode(new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" class="${cls}" fill="none" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`, "image/svg+xml").documentElement, true);
    const LETTER = "M42 98V34H64a17 17 0 0 1 0 34H42M60 68L88 98"; // our own sticker R (icons/icon.svg)
    const sticker = () => svg("14 8 100 112", "roblarx-join-r", `<g transform="translate(1 -1) rotate(-6 64 64)"><path d="${LETTER}" stroke="#fff" stroke-width="34"/><path d="${LETTER}" stroke="#0b0d12" stroke-width="26"/><path d="${LETTER}" stroke="#2f6bff" stroke-width="16"/><path d="M42 84V40H62" stroke="#fff" stroke-width="4" opacity=".55"/></g>`);

    function start() {
        let pop = null, timers = [], turn = 0, holding = 0, began = 0, theirs = null, instead = false, leaving = 0;
        // front = another window is the active one: Roblox's small loading window, or your browser asking "Open Roblox?".
        // covered = nothing of this page can be seen anymore: that's Roblox's real window
        const front = () => document.visibilityState === "hidden" || !document.hasFocus(), covered = () => document.visibilityState === "hidden";
        const leave = still => { if (!leaving) leaving = setTimeout(() => { leaving = 0; if (still()) close(); }, COVERED); }; // seen again within those 2 seconds: it stays
        const away = () => {
            if (!pop || (holding && holding === turn)) return; // Roblox isn't asked to open yet, so that window isn't Roblox
            if (covered()) leave(covered); else { clearTimeout(leaving); leaving = 0; }
        };
        const installed = async () => { try { return (await Promise.race([chrome.runtime.sendMessage({ type: "hasRoblox" }), new Promise(r => setTimeout(r, 4000))]))?.roblox ?? null; } catch { return null; } };
        function box(label, title, ...rest) {
            pop = R.theme.apply(el("div", { class: "roblarx-joinpop" }, el("div", { class: "roblarx-join-box", role: "dialog", "aria-label": label },
                el("button", { class: "roblarx-join-x", type: "button", "aria-label": "Close", onclick: quit }, svg("0 0 14 14", "", '<path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="2"/>')),
                sticker(), el("div", { class: "roblarx-join-title", text: title }), ...rest)));
            for (const t of ["pointerdown", "focusin"]) pop.addEventListener(t, e => e.stopPropagation()); // to Roblox's box this is "clicked next to it"
            document.body.append(pop); void pop.offsetWidth; pop.classList.add("is-on");
        }
        // The same download Roblox's own box gives
        function missing(sure) {
            close(); const os = /Windows/.test(navigator.userAgent) ? "/client?os=win" : /Macintosh/.test(navigator.userAgent) ? "/client?os=mac" : "", title = sure ? "Roblox isn't installed" : "Roblox didn't open?";
            box(title, title, el("div", { class: "roblarx-join-who", text: sure ? "Download it, then press Join again." : "If you don't have it yet, download it and press Join again." }),
                el("a", { class: "roblarx-join-btn roblarx-join-get", href: "https://www.roblox.com/download" + os, text: "Download Roblox", onclick: () => setTimeout(close, 300) }));
            if (!sure) timers.push(setTimeout(close, LAST));
        }
        const open = link => { const a = el("a", { href: link, hidden: true }); document.body.append(a); a.click(); a.remove(); };
        const goneText = who => `${who || "Your friend"} has left the experience`;
        // Since when they aren't in a game as far as we saw (0 = not known)
        async function outSince(id) {
            const me = ((await R.store.get("me")) || {}).id, r = me && ((await R.store.get("play:" + me)) || {})[id];
            return r && r.v !== "game" ? (r.k ? r.a : r.last && r.last.end) || 0 : 0;
        }
        const whereNow = id => Promise.race([R.api.presence([id], true).then(r => r[String(id)] || null, () => null), new Promise(r => setTimeout(r, SLOW, null))]);
        // Are they still in a game? Switching sub-places looks like leaving for a moment, so "left" is only said once they've been out
        // for 30 seconds (real switches took up to that), looked at 3 times or more. In any game or sub-place = there. No answer = never "left".
        // In a game, but Roblox gives no server 3 times in a row: nobody can join them there (blocked)
        async function stillThere(id, alive, slow) {
            const began = Date.now(), before = await outSince(id).catch(() => 0), since = before > 0 && before < began ? before : began;
            for (let i = 0, hidden = 0; alive(); i++) {
                const p = await whereNow(id); if (!alive()) return null;
                if (!p || p.isRestricted || L.canJoin(p)) return { p };
                if (L.presenceKind(p) === "game") { if (++hidden >= 3) return { blocked: true, sub: L.inSubPlace(p), p }; await new Promise(r => setTimeout(r, QUICK)); continue; }
                hidden = 0;
                if (i >= 2 && Date.now() - since >= SURE) return { left: true };
                if (i >= 2 && Date.now() - began >= MOST) return { away: true }; // nobody waits longer than about 7 seconds: say only what's sure
                if (i === 1) slow();
                await new Promise(r => setTimeout(r, i < 2 ? QUICK : EVERY));
            }
            return null;
        }
        // Join on a friend's server: is one of them still in it? The card can be older than where they are, and that link only knows the old server.
        // Not in there anymore = the normal Join on that friend, which goes where they are now (or says they left)
        async function stillIn(s, href) {
            const place = (/placeId=(\d+)/.exec(href) || [])[1];
            const ids = s.who.map(w => String(w.id)), now = await Promise.race([R.api.presence(ids.slice(0, 50), true).catch(() => null), new Promise(r => setTimeout(r, SLOW * 2, null))]), at = id => now && now[id];
            if (ids.some(id => at(id)?.gameId === s.id && L.presenceKind(at(id)) === "game")) return null;
            if (ids.some(id => at(id) && (at(id).isRestricted || (L.presenceKind(at(id)) === "game" && !at(id).gameId)))) { // Roblox keeps their server private: its own list decides
                const list = await Promise.race([R.liveLookup(`https://games.roblox.com/v1/games/${place}/servers/Friend?limit=25`).then(r => r?.data, () => null), new Promise(r => setTimeout(r, SLOW, null))]);
                if (list?.some(x => x.id === s.id)) return null;
            }
            return s.who.find(w => L.canJoin(at(String(w.id)))) || s.who.find(w => L.presenceKind(at(String(w.id))) === "game") || s.who[0];
        }
        // A sub-place only the game itself lets you into: Roblox lists no public servers for it at all, and the friend's isn't in the
        // friends' list either. Looked at twice; anything that isn't clear counts as open, so then it's a normal join
        async function closedPlace(p, alive) {
            const place = Number(p.placeId), ask = url => Promise.race([R.liveLookup(url).then(r => (Array.isArray(r?.data) ? r.data : null), () => null), new Promise(r => setTimeout(r, SLOW, null))]);
            for (let i = 0; i < 2 && alive(); i++) {
                if (i) await new Promise(r => setTimeout(r, QUICK));
                const theirs = await ask(`https://games.roblox.com/v1/games/${place}/servers/Friend?limit=25`); if (!theirs || theirs.some(x => x.id === p.gameId)) return false;
                const all = await ask(`https://games.roblox.com/v1/games/${place}/servers/Public?sortOrder=Desc&excludeFullGames=false&limit=100`); if (!all || all.length) return false;
            }
            return true;
        }
        // The server a friend is in, from Roblox's own list of friends' servers. The answer can come late or without the ping, so it's
        // asked up to 3 times (the second time the public list helps out). tell gets { server } or { sub: in a sub-place that isn't in any list, often one only the game itself lets you into }
        async function friendServer(id, alive, tell, known) {
            const list = async (place, which) => (await R.liveLookup(which === "Friend" ? `https://games.roblox.com/v1/games/${place}/servers/Friend?limit=25` : `https://games.roblox.com/v1/games/${place}/servers/Public?sortOrder=Desc&excludeFullGames=false&limit=100`).catch(() => null))?.data || [];
            const pinged = s => Number.isFinite(s?.ping) && s.ping >= 0; let found = null, sub = false;
            for (let i = 0; i < 3 && alive(); i++) {
                if (i) { await new Promise(r => setTimeout(r, EVERY)); if (!alive()) return; }
                const p = !i && known ? known : await R.api.presence([id], true).then(r => r[String(id)], () => null); if (!alive()) return;
                if (!p || L.presenceKind(p) !== "game") continue; // no answer, or on the way to another sub-place
                if (!p.gameId || !p.placeId) break; // Roblox doesn't say which server
                sub = L.inSubPlace(p); const place = Number(p.placeId), is = x => x.id === p.gameId; if (found && found.id !== p.gameId) found = null;
                let s = (await list(place, "Friend")).find(is); if (!pinged(s) && i === 1) { const pub = (await list(place, "Public")).find(is); if (pinged(pub)) s = pub; }
                if (!alive()) return; if (s && s.maxPlayers > 0) found = s;
                if (pinged(found)) return tell({ server: found });
                if (found && i < 2) tell({ server: { ...found, checking: true } });
            }
            if (alive()) tell(found ? { server: found } : { sub });
        }
        function close() {
            turn++; timers.forEach(clearTimeout); timers = []; clearTimeout(leaving); leaving = 0; if (!pop) return;
            const old = pop; pop = null; old.classList.remove("is-on"); setTimeout(() => old.remove(), 200);
        }
        let job = null; // a server we're still picking: closing the pop-up calls it off
        const quit = () => { const own = instead && theirs; if (job) job.stop = true; close(); if (own) own.querySelector(".foundation-web-dialog-close-container button")?.click(); }; // you closed it, or it took too long: Roblox's goes too
        const loading = box => ![...box.querySelectorAll("button")].some(b => b.textContent.trim()); // its button only has words once there's something to press (any language)
        function swap() {
            const box = document.querySelector(".download-dialog");
            if (box !== theirs) { inside.disconnect(); theirs = box; if (box) inside.observe(box, { childList: true, subtree: true, characterData: true }); }
            const hide = !!box && on() && loading(box), was = instead; instead = hide;
            for (const x of document.querySelectorAll(".roblarx-theirs")) if (!hide || !x.contains(box)) x.classList.remove("roblarx-theirs");
            if (hide) (box.closest(".foundation-web-dialog-overlay") || box).classList.add("roblarx-theirs");
            document.documentElement.classList.toggle("roblarx-unlocked", hide);
            if (hide && !was) { if (!pop) theirJoin().catch(() => { }); }
            else if (was && !hide && (box || !on())) close(); // it isn't installed: its download box is there now. Box gone = Roblox is starting, ours stays until it's really open
        }
        // Roblox's own Join: on someone's profile it's their server, on a game's page Roblox picks one once it's open
        async function theirJoin() {
            const friend = (/\/users\/(\d+)\/profile/.exec(location.pathname) || [])[1], game = /\/games\/\d+/.test(location.pathname) ? document.querySelector("h1")?.textContent.trim() || "" : "";
            if (!friend) return show("", game);
            const me = ((await R.store.get("me")) || {}).id, f = me && ((await R.store.get("friends:" + me))?.list || []).find(x => String(x.id) === friend);
            if (instead && !pop) await show(f ? f.displayName || f.name : "", "", null, friend);
        }
        const inside = new MutationObserver(swap), outside = new MutationObserver(r => { if (r.some(x => [...x.addedNodes, ...x.removedNodes].some(n => n.nodeType === 1 && !n.classList.contains("roblarx-joinpop")))) { swap(); requestAnimationFrame(swap); } });
        async function show(who, game, server, friend, pick, link, check) { // pick = Server search is still looking (features/server-pick.js); link = a friend's Join, opened from here once it's sure they're there
            close(); const mine = turn; began = performance.now(); job = pick ? pick.job : null;
            const ping = !server && (friend || pick) ? el("span", { text: pick ? "Finding a server..." : "Checking..." }) : null;
            const joining = (name, place) => name ? el("div", { class: "roblarx-join-who" }, "Joining ", el("b", { text: name }), place ? [" in ", el("b", { text: place })] : null) : place ? el("div", { class: "roblarx-join-who" }, "Joining ", el("b", { text: place })) : null, line = server ? null : joining(who, game);
            box("Loading Roblox Launcher", server ? "Joining Server…" : "Loading Roblox Launcher",
                server ? el("div", { class: "roblarx-join-who", text: game }) : line,
                server ? R.serverInfo(server) : ping ? el("div", { class: "roblarx-join-ping rxsv" }, pick ? null : "Ping:", ping) : null,
                el("div", { class: "roblarx-join-btn", role: "status" }, el("span", { class: "roblarx-join-spin" }), "Loading..."));
            if (check) { // { href, server }: a friend's server, only opened once they're really in it
                holding = mine; const went = await stillIn(check.server, check.href).catch(() => check.server.who[0]); if (mine !== turn) return; holding = 0; // closed: called off
                if (went) { const id = String(went.id); return show(went.name, "", null, id, null, { href: L.joinLink(id), done: false }); }
                open(check.href); began = performance.now();
            }
            let known = null, main = false;
            if (link) { // { href, done }: done = opened, or not going to be
                const row = ping.parentElement; holding = mine; let r = await stillThere(friend, () => mine === turn, () => row.replaceChildren(el("span", { text: "Checking if they're still in the game..." })));
                if (r && r.p && !r.blocked && L.inSubPlace(r.p) && await closedPlace(r.p, () => mine === turn)) r = { blocked: true, sub: true, p: r.p };
                if (mine !== turn) { link.done = true; if (!on()) open(link.href); return; } holding = 0; // closed: called off
                // Can't be joined there: into the main game instead, maybe they come back to it (switch: Home > Server search)
                const g = R.settings.of("general"), root = r && r.blocked && r.sub && g.serverPick !== false && g.serverPickMain !== false ? Number(r.p.rootPlaceId) || 0 : 0;
                if (root) {
                    row.replaceChildren(el("span", { text: "Redirecting to the main game" })); const went = el("div", { class: "roblarx-join-who" }, el("b", { text: who || "Your friend" }), " went in a sub-place"); if (line) line.replaceWith(went); else row.before(went);
                    link.done = true; main = true; open("roblox://experiences/start?placeId=" + root); began = performance.now();
                } else if (r && (r.left || r.away || r.blocked)) { const say = r.left ? goneText(who) : r.away ? `${who || "Your friend"} isn't in a game right now` : `${who || "Your friend"} is in a ${r.sub ? "sub-place" : "server"} you can't join`; link.done = true; close(); box(say, say, el("div", { class: "roblarx-join-who", text: r.away ? "Switching places? Try again in a sec." : "Roblox wasn't opened." })); timers.push(setTimeout(close, LAST)); return; }
                else { known = r && r.p; if (known && line && known.lastLocation && known.lastLocation !== game) line.replaceWith(joining(who, known.lastLocation)); // they went somewhere else since
                row.replaceChildren("Ping:", ping); link.done = true; open(link.href); began = performance.now(); }
            }
            away(); timers.push(setTimeout(() => { if (front()) timers.push(setTimeout(quit, SLOWEST)); else quit(); }, LONGEST));
            // Is Roblox there? Roblox's own box finds out by itself
            const has = instead ? Promise.resolve(true) : installed();
            has.then(yes => {
                if (mine !== turn || yes === true) return;
                if (yes === false) return missing(true);
                timers.push(setTimeout(() => { if (mine === turn && !front()) missing(false); }, Math.max(0, LONGEST - LAST - (performance.now() - began))));
            });
            if (pick) pick.found.then(r => {
                if (mine !== turn) return; job = null; began = performance.now(); // only now Roblox is asked to open
                if (!r) return ping.parentElement.remove();
                if (r.who) line ? line.replaceWith(joining(r.who, game)) : ping.parentElement.before(joining(r.who, game));
                ping.parentElement.replaceWith(R.serverInfo(r.server));
            });
            else if (ping && !main) {
                let row = ping.parentElement; const put = node => { row.replaceWith(node); row = node; };
                friendServer(friend, () => mine === turn, r => {
                    if (r.server) put(R.serverInfo(r.server)); else put(el("div", { class: "roblarx-join-ping rxsv" }, "Ping:", el("span", {}, R.pingValue(NaN), r.sub ? " / Sub-place, might not be joinable" : null)));
                }, known).catch(() => { });
            }
            // Where you are now, so being in another game already doesn't count as "loaded"
            const me = ((await R.store.get("me")) || {}).id; if (!me) return;
            const where = async () => { const p = (await R.api.presence([me], true))[String(me)]; if(p&&String(p.userId)===String(me)&&mine===turn)
                chrome.runtime.sendMessage({type:"playtimeObservation",presence:p}).catch(()=>{});
                return p ? (L.presenceKind(p) === "game" ? p.gameId || "game" : "") : null; };
            let before = null; try { before = await where(); } catch { }
            const look = async () => {
                if (mine !== turn) return;
                try { const now = await where(); if (mine !== turn) return; if (before === null) before = now; else if (now && now !== before) { if (front()) leave(front); } else if (now === "") before = ""; } catch { } // no answer this time: the next one
                timers.push(setTimeout(look, EVERY));
            };
            timers.push(setTimeout(look, EVERY));
        }
        const click = e => {
            const a = e.button === 0 && e.target.closest && e.target.closest("a.roblarx-gc-join, a.roblarx-alert-join, a.roblarx-server-join, a.roblarx-play-join, a.roblarx-topgame-join");
            if (!a) return;
            if (a.rxServer?.who?.length) { // also with the pop-up switched off: never into a server they left
                const s = a.rxServer, href = a.getAttribute("href") || ""; e.preventDefault();
                if (on()) return void show("", s.game || "", s, null, null, null, { href, server: s }).catch(() => { holding = 0; open(L.joinLink(s.who[0].id)); });
                return void stillIn(s, href).catch(() => s.who[0]).then(went => open(went ? L.joinLink(went.id) : href));
            }
            if (!on()) return; const href = a.getAttribute("href") || "", friend = (/userId=(\d+)/i.exec(href) || [])[1], link = friend && !a.rxServer ? { href, done: false } : null;
            if (link) e.preventDefault(); // opened from the pop-up in a moment, unless they left
            show(a.dataset.who || "", a.rxServer?.game || a.dataset.game || "", a.rxServer, friend, null, link).catch(() => { holding = 0; if (link && !link.done) { link.done = true; open(href); } }); // whatever goes wrong: the join itself always goes on
        };
        const key = e => { if (e.key === "Escape" && pop) { e.stopPropagation(); quit(); } };
        R.joinPop = (...a) => { if (on()) show(...a).catch(() => { }); };
        document.addEventListener("click", click, true); document.addEventListener("keydown", key, true);
        window.addEventListener("blur", away); document.addEventListener("visibilitychange", away);
        outside.observe(document.body, { childList: true }); swap();
        R.store.watch(ch => { if (ch.settings && (pop || theirs)) R.settings.load().then(() => { swap(); if (!on()) close(); else if (pop) R.theme.apply(pop); }); });
        return () => { R.joinPop = null; close(); inside.disconnect(); outside.disconnect(); instead = false; document.querySelectorAll(".roblarx-theirs").forEach(x => x.classList.remove("roblarx-theirs")); document.documentElement.classList.remove("roblarx-unlocked"); document.removeEventListener("click", click, true); document.removeEventListener("keydown", key, true); window.removeEventListener("blur", away); document.removeEventListener("visibilitychange", away); };
    }
    R.feature({ id: "joinPop", matches: () => true, start });
})();
