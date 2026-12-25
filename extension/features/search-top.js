// Roblarx - the top game for what you type in Roblox's search box: its picture, name, likes and players, as the first row.
// The game comes from Roblox's own search (the same answer as its results page, without sponsored games). It changes with
// every letter: games already found show at once, Roblox's own answer follows (it allows 4 a second, this asks 3 at most). The row or Enter opens the game's page, Join joins it. Switch: Website > Top game in search.
(function () {
    const R = globalThis.Roblarx, L = globalThis.RoblarxLogic, el = R.el, GAP = 340, AT_ONCE = 3, FRESH = 60_000, PATIENT = 2500;
    const on = () => R.settings.of("general").searchTop !== false;
    const picture = u => /^https:\/\/[a-z0-9.-]+\.rbxcdn\.com\//i.test(u || "");
    const page = g => "https://www.roblox.com/games/" + g.place, clean = t => String(t || "").trim().toLowerCase();
    const plain = n => String(n || "").toLowerCase().replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim().replace(/^the /, ""); // "[NEW] Blox Fruits!" is found by "blox"

    function start() {
        const icons = new Map(), pictured = new Set(); // a game's picture is looked up once
        const known = new Map(); // what was typed -> its game, for a minute: the players stay right
        const seen = new Map(); // every game in Roblox's answers so far
        let typed = "", row = null, shown = null, timer = 0, header = null, due = 0;
        let best = 0; // how many of the typed letters the shown answer is for
        let flying = 0, last = 0, failed = "";
        let first = true; // our row is the one Enter opens, until you pick another with the arrows
        const fits = (g, text) => !!g && plain(g.name).startsWith(plain(text) || "?");
        async function find(text) {
            const res = await R.liveLookup("https://apis.roblox.com/search-api/omni-search?searchQuery=" + encodeURIComponent(text) + "&pageToken=&sessionId=" + crypto.randomUUID() + "&pageType=all");
            const all = (res?.searchResults || []).filter(x => x.contentGroupType === "Game").flatMap(x => x.contents || []).filter(x => !x.isSponsored && x.universeId && x.rootPlaceId && x.name)
                .map(g => ({ universe: Number(g.universeId), place: Number(g.rootPlaceId), name: g.name, playing: g.playerCount, liked: L.likedText(g.totalUpVotes, g.totalDownVotes) }));
            if (seen.size > 300) seen.clear();
            for (const g of all) seen.set(g.universe, g);
            return all[0] || null;
        }
        // The shown game's picture, and in the same lookup those of the others found, so they're there when they come up
        function pictures(g) {
            if (icons.has(g.universe) || pictured.has(g.universe)) return;
            const ids = [g.universe, ...[...seen.keys()].reverse().filter(id => id !== g.universe && !pictured.has(id))].slice(0, 50); ids.forEach(id => pictured.add(id));
            R.liveLookup("https://thumbnails.roblox.com/v1/games/icons?universeIds=" + ids.join(",") + "&size=150x150&format=Png&isCircular=false").then(t => {
                for (const p of t?.data || []) if (picture(p.imageUrl)) icons.set(Number(p.targetId), p.imageUrl);
                if (shown && icons.has(shown.universe)) row?.querySelector(".roblarx-topgame-noart")?.replaceWith(art(shown));
            }).catch(() => { }).finally(() => { for (const id of ids) if (!icons.has(id)) pictured.delete(id); });
        }
        function gameFor(text) { // one lookup per text, also when Enter comes before the row
            const had = known.get(text); if (had && Date.now() - had.at < FRESH) return had;
            const one = { at: Date.now(), done: false, game: null }; known.set(text, one); if (known.size > 60) known.delete(known.keys().next().value);
            one.wait = find(text).then(g => { one.done = true; return one.game = g; }, e => { one.again = e?.again || 0; known.delete(text); return null; }); // no answer: asked again next time
            return one;
        }
        const art = g => icons.has(g.universe) ? el("img", { src: icons.get(g.universe), alt: "" }) : el("span", { class: "roblarx-topgame-noart" });
        const stats = g => [g.liked, Number.isFinite(g.playing) ? L.shortNumber(g.playing) + " playing" : ""].filter(Boolean).join(" · ");
        const draw = g => el("li", { class: "navbar-search-option rbx-clickable-li roblarx-topgame" },
            el("a", { class: "roblarx-topgame-page", href: page(g) }, art(g), el("b", { text: g.name }), el("small", { text: stats(g) })),
            R.theme.apply(el("a", { class: "roblarx-topgame-join", href: "roblox://experiences/start?placeId=" + g.place, "data-game": g.name, "aria-label": "Join " + g.name, text: "Join" })));
        const theirs = () => document.querySelector("li.navbar-search-option:not(.roblarx-topgame)");
        // Roblox draws its list again as you type: the row goes back on top each time
        function place() {
            due = 0; const list = theirs()?.parentElement;
            for (const old of document.querySelectorAll(".roblarx-topgame")) if (old !== row) old.remove(); // from before an update
            if (!row || !list || !on()) { row?.remove(); document.querySelector(".roblarx-topfirst")?.classList.remove("roblarx-topfirst"); return; }
            if (list.firstElementChild !== row) list.prepend(row);
            list.classList.toggle("roblarx-topfirst", first); row.classList.toggle("new-selected", first);
        }
        const watcher = new MutationObserver(() => { if (!due) due = requestAnimationFrame(place); }); // once per picture at most, so it can never hold up the page
        function show(g) {
            if (g && row && shown?.universe === g.universe) row.querySelector("small").textContent = stats(g); // still the same game: nothing jumps
            else { row?.remove(); row = g ? draw(g) : null; }
            shown = g; place(); if (g) pictures(g);
        }
        function look(text) {
            text = clean(text); if (text === typed) return place();
            const before = typed, same = !!before && (text.startsWith(before) || before.startsWith(text)); if (!before || !text.startsWith(before)) best = 0;
            typed = text; first = true; failed = "";
            if (!text || !on()) return show(null);
            const had = known.get(text); if (had?.done && Date.now() - had.at < FRESH) { best = text.length; return show(had.game); }
            if (text.length < 2 || !fits(shown, text)) { // a game already found that starts with this shows right away
                const g = text.length < 2 ? null : [...seen.values()].filter(g => fits(g, text)).sort((a, b) => (b.playing || 0) - (a.playing || 0))[0];
                if (g) show(g); else if (!same) show(null); // something else: the old game doesn't belong to it
            }
            ask();
        }
        // Asks while you type, a few at a time and never faster than GAP; what comes back late never replaces something newer
        function ask() {
            clearTimeout(timer); const text = typed, had = known.get(text);
            if (!text || !on() || text === failed || flying >= AT_ONCE || (had && Date.now() - had.at < FRESH)) return;
            const wait = last + (R.recentLookups() > 35 ? 450 : GAP) - Date.now(); // a lot of typing: slower, so the limit is never reached
            if (wait > 0) { timer = setTimeout(ask, wait); return; }
            last = Date.now(); flying++; const one = gameFor(text);
            one.wait.then(g => {
                flying--; if (!one.done) { if (one.again) last = Math.max(last, Date.now() + one.again); else failed = text; } // told to wait: it asks again by itself
                else if (text === typed) { best = text.length; show(g); }
                else if (g && typed.startsWith(text) && text.length > best) { best = text.length; if (fits(g, typed) || !fits(shown, typed)) show(g); }
                ask();
            });
        }
        const isBox = e => e.target?.id === "navbar-search-input";
        const onType = e => {
            if (!isBox(e)) return;
            const h = document.getElementById("header") || document.body; if (h !== header || !h.isConnected) { watcher.disconnect(); header = h; watcher.observe(h, { childList: true, subtree: true }); }
            look(e.target.value);
        };
        const taken = new Set(); // Roblox acts when the key comes up again: that half is ours too
        const onKeyUp = e => { if (taken.delete(e.key) && isBox(e)) { e.preventDefault(); e.stopImmediatePropagation(); } };
        const onKey = e => {
            if (!isBox(e) || !on() || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
            const mine = () => { taken.add(e.key); e.preventDefault(); e.stopImmediatePropagation(); }, there = !!row?.isConnected;
            if (e.key === "ArrowDown") { if (there && first) mine(); first = false; place(); }
            else if (e.key === "ArrowUp") { if (there && !first && theirs()?.classList.contains("new-selected")) { mine(); first = true; } else first = false; place(); }
            else if (e.key === "Enter" && first) {
                const text = clean(e.target.value); if (!text) return;
                if (there && text === typed && (best === text.length || (text.length > 1 && fits(shown, text)))) { mine(); location.assign(page(shown)); return; } // what you see is what opens
                const one = gameFor(text); if (one.done && !one.game) return; // no such game: Roblox's own search
                mine(); Promise.race([one.wait, new Promise(r => setTimeout(r, PATIENT))]).then(g => location.assign(g ? page(g) : "https://www.roblox.com/discover/?Keyword=" + encodeURIComponent(text)));
            }
        };
        document.addEventListener("input", onType, true); document.addEventListener("focusin", onType, true); window.addEventListener("keydown", onKey, true); window.addEventListener("keyup", onKeyUp, true);
        R.store.watch(ch => { if (ch.settings) R.settings.load().then(() => { if (!on()) { typed = ""; show(null); } }); });
        return () => { clearTimeout(timer); cancelAnimationFrame(due); watcher.disconnect(); document.removeEventListener("input", onType, true); document.removeEventListener("focusin", onType, true); window.removeEventListener("keydown", onKey, true); window.removeEventListener("keyup", onKeyUp, true); typed = ""; show(null); };
    }
    R.feature({ id: "searchTop", matches: () => true, start });
})();
