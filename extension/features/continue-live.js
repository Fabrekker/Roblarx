// Roblarx - Continue on Home keeps up by itself. Roblox only fills that row when Home loads; the moment you play something,
// the game goes to the front here, without a refresh. Already in the row: it moves up. New: it gets a tile that looks like
// its neighbors (copied from one of them), and the last one makes room. As soon as Roblox puts the game there itself,
// ours goes away. No extra lookups to notice it: My Playtime already keeps up with the game you're in.
(function () {
    const R = globalThis.Roblarx, LINK = 'a[href*="/games/"]', MINE = "data-roblarx-continue";
    const placeOf = a => new URL(a.href, location.href).pathname.match(/\/games\/(\d+)/)?.[1];
    R.feature({ id: "continueLive", matches: () => /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(home)?\/?$/i.test(location.pathname), start() {
        const opened = Date.now(), made = new Map(), asked = new Map();
        let stopped = false, key = "", state = {}, timer = 0;
        // The tiles of a row: the box where every child holds one game
        const row = section => {
            const links = [...section.querySelectorAll(LINK)].filter(a => a.querySelector("img, .thumbnail-2d-container, .game-card-thumb-container") && !a.closest(".roblarx-panel, .rxplay-actions"));
            const other = links.find(a => placeOf(a) !== placeOf(links[0])); if (!other) return null;
            let box = links[0].parentElement; while (box && !box.contains(other)) box = box.parentElement;
            return box && section.contains(box) ? { box, tiles: [...box.children].filter(t => t.querySelector(LINK)) } : null;
        };
        // "Continue". Roblox in another language: the row that's mostly games you've played
        const find = () => {
            const heads = [...document.querySelectorAll("#HomeContainer .home-sort-header-container, #HomeContainer h2")], up = h => { let n = h; while (n.parentElement && n.parentElement.id !== "HomeContainer" && !n.querySelector(LINK)) n = n.parentElement; return n.querySelector(LINK) && !heads.some(x => n.contains(x) && !x.contains(h) && !h.contains(x)) ? n : null; }; // never a box with other rows in it
            for (const h of heads) if (/^continue\b/i.test(h.textContent.trim())) { const s = up(h), r = s && row(s); if (r) return r; }
            if (/^en/i.test(document.documentElement.lang || "en")) return null;
            for (const h of heads) { const s = up(h), r = s && row(s); if (!r) continue; const known = r.tiles.filter(t => state.games?.[placeOf(t.querySelector(LINK))]?.last).length; if (known >= 3 && known > r.tiles.length * .6) return r; }
            return null;
        };
        // The name and the picture are saved already (My Playtime has them), so the game is there at once, nothing to look up. Its likes and
        // players come once your friends are there too: neither of them ever waits for the other
        const friendsShown = () => document.querySelector(".friend-carousel-container, .roblarx-row") ? R.waitFor(() => document.querySelector(".roblarx-row .roblarx-tile"), 6000) : null;
        const about = (place, wide, now) => { // now = nothing saved about this game, it can't be shown without this
            if (!asked.has(place)) asked.set(place, (async () => {
                if (!now) { await friendsShown(); if (stopped) return null; }
                const u = (await R.request(`https://apis.roblox.com/universes/v1/places/${place}/universe`))?.universeId; if (!u) return null;
                if (wide) { const g = await R.api.game(u); return g && { ...g, universe: String(u) }; }
                const [g, v] = await Promise.all([R.request(`https://games.roblox.com/v1/games?universeIds=${u}`), R.request(`https://games.roblox.com/v1/games/votes?universeIds=${u}`).catch(() => null)]), d = g?.data?.[0], w = v?.data?.[0] || {};
                return d && { name: d.name, playing: d.playing, up: w.upVotes || 0, down: w.downVotes || 0, universe: String(u) };
            })().catch(() => { setTimeout(() => asked.delete(place), 30_000); return null; }));
            return asked.get(place);
        };
        const iconOf = async place => ((await R.store.get("playIcons").catch(() => null)) || {})[place] || (await R.request(`https://thumbnails.roblox.com/v1/places/gameicons?placeIds=${place}&size=150x150&format=Png&isCircular=false`, {}, true).catch(() => null))?.data?.[0]?.imageUrl || "";
        const short = n => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
        const nameIt = (t, name) => {
            for (const a of t.querySelectorAll(LINK)) { if (a.title) a.title = name; if (a.hasAttribute("aria-label")) a.setAttribute("aria-label", name); }
            for (const n of t.querySelectorAll(".game-card-name, .game-name")) { n.textContent = name; if (n.title) n.title = name; }
            const img = t.querySelector("img"); if (img) { img.alt = name; if (img.title) img.title = name; }
        };
        const numbers = (t, votes, playing) => { for (const [q, v] of [[".vote-percentage-label", votes], [".playing-counts-label", playing]]) t.querySelectorAll(q).forEach(n => n.textContent = v); };
        async function tileFor(place, like) {
            const src = await iconOf(place); if (stopped) return null;
            const pic0 = like.querySelector("img"), box = pic0 && pic0.getBoundingClientRect(), wide = !!box && box.width > box.height * 1.3;
            let g = null, name = state.games?.[place]?.name; if (!src && !wide) return null; const more = about(place, wide, !src || !name); if (!src || !name) { g = await more; if (!g || stopped || !(src || g.image)) return null; name = g.name; } // not saved yet
            const t = like.cloneNode(true); t.setAttribute(MINE, place); t.removeAttribute("id"); t.style.order = "";
            t.querySelectorAll(".rxplay-actions, .rx-card-stats, .rx-friend-strip, .game-card-friend-info, [id]").forEach(n => n.matches("[id]:not(.rxplay-actions)") ? n.removeAttribute("id") : n.remove());
            for (const n of [t, ...t.querySelectorAll(".rxquick, .rxquick-relative, .rx-card-friends")]) n.classList.remove("rxquick", "rxquick-relative", "rx-card-friends");
            for (const a of t.querySelectorAll(LINK)) a.href = `/games/${place}/`;
            t.querySelectorAll("source").forEach(n => n.remove());
            const img = t.querySelector("img"); img.removeAttribute("srcset"); img.src = (wide && g?.image) || src || g?.image; if (wide) img.style.objectFit = "cover"; nameIt(t, name); numbers(t, "--", "--");
            more.then(g => { // the rest, whenever it comes
                if (!g || stopped) return; const votes = g.up + g.down;
                for (const a of t.querySelectorAll(LINK)) a.href = `/games/${place}/?universeId=${g.universe}`;
                nameIt(t, g.name); numbers(t, votes ? Math.round(g.up / votes * 100) + "%" : "--", short(g.playing)); if (wide && g.image && img.src !== g.image) img.src = g.image;
            });
            await img.decode().catch(() => { }); // shown once its picture is there
            return stopped ? null : t;
        }
        // Played since this page opened (or being played right now), newest first
        const fresh = () => Object.entries(state.games || {}).filter(([id, g]) => g.last >= opened || (id === state.place && Date.now() - state.at < 180_000)).sort((a, b) => b[1].last - a[1].last).map(x => x[0]).slice(0, 6);
        let busy = false, again = false;
        async function apply() {
            if (busy) { again = true; return; } busy = true;
            try {
                const games = fresh(); if (!games.length || stopped) return;
                let r = find(); if (!r) return;
                const theirs = r.tiles.filter(t => !t.hasAttribute(MINE)), has = id => theirs.find(t => placeOf(t.querySelector(LINK)) === id);
                for (const id of games) if (!has(id) && !made.has(id) && theirs[0]) { const t = await tileFor(id, theirs[0]); if (t) made.set(id, t); }
                r = find(); if (!r || stopped) return;
                const now = r.tiles.filter(t => !t.hasAttribute(MINE)), at = id => now.find(t => placeOf(t.querySelector(LINK)) === id);
                for (const [id, t] of made) if (at(id) || !games.includes(id)) { t.remove(); made.delete(id); }
                r.box.querySelectorAll(`:scope > [${MINE}]`).forEach(t => { if (![...made.values()].includes(t)) t.remove(); }); // a copy the page made of ours
                const line = games.map(id => at(id) || made.get(id)).filter(Boolean), flex = /flex|grid/.test(getComputedStyle(r.box).display);
                r.box.querySelectorAll(":scope > .roblarx-continue-room").forEach(n => n.classList.remove("roblarx-continue-room"));
                for (const t of made.values()) t.classList.add("roblarx-continue-room"); // how the row is without ours
                const oneRow = now.length > 1 && new Set(now.filter(t => t.offsetHeight).map(t => t.offsetTop)).size === 1;
                for (const t of made.values()) t.classList.remove("roblarx-continue-room");
                for (const t of line) if (made.has(t.getAttribute(MINE)) && t.parentElement !== r.box) r.box.append(t); // Roblox's own tiles stay where they are in the page
                for (const t of r.tiles) if (!line.includes(t) && t.style.order) t.style.order = "";
                if (flex) line.forEach((t, i) => { const o = String(i - line.length); if (t.style.order !== o) t.style.order = o; });
                else if (line.some((t, i) => r.box.children[i] !== t)) r.box.prepend(...line);
                // One row stays one row: the last ones make room
                if (oneRow) for (const t of [...now].reverse()) { if (line.includes(t)) continue; const all = [...r.box.children].filter(x => x.offsetHeight && x.querySelector(LINK)), tops = all.map(x => x.offsetTop); if (Math.max(...tops) - Math.min(...tops) < 20) break; t.classList.add("roblarx-continue-room"); }
            } finally { busy = false; if (again) { again = false; soon(); } }
        }
        const soon = () => { clearTimeout(timer); timer = setTimeout(() => { if (!stopped) apply().catch(() => { }); }, 120); };
        const changed = (c, area) => { if (area === "local" && key && c[key]) { const was = fresh().join(); state = c[key].newValue || {}; if (fresh().join() !== was) soon(); } };
        const watcher = new MutationObserver(records => { if (fresh().length && records.some(r => [...r.addedNodes, ...r.removedNodes].some(n => n.nodeType === 1 && !n.hasAttribute(MINE) && !R.isOurs(n) && (n.matches(LINK) || n.querySelector(LINK))))) soon(); }); // Roblox redrew the row
        const resized = () => { if (fresh().length) soon(); }; addEventListener("resize", resized);
        (async () => {
            const me = await R.api.me().catch(() => null); if (!me?.id || stopped) return;
            key = "personal:" + me.id; state = (await R.store.get(key)) || {}; chrome.storage.onChanged.addListener(changed);
            watcher.observe(document.body, { childList: true, subtree: true }); soon();
        })();
        return () => { stopped = true; clearTimeout(timer); watcher.disconnect(); removeEventListener("resize", resized); chrome.storage.onChanged.removeListener(changed); for (const t of made.values()) t.remove(); document.querySelectorAll(".roblarx-continue-room").forEach(n => n.classList.remove("roblarx-continue-room")); };
    } });
})();
