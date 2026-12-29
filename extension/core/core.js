// Roblarx - the core every feature uses: saved data, settings, a gentle Roblox data helper, the live listener,
// small page helpers and the feature list.
(function () {
    const L = globalThis.RoblarxLogic;
    const R = (globalThis.Roblarx = globalThis.Roblarx || {});
    const log = (...a) => console.debug("[Roblarx]", ...a);
    R.log = log;

    // ---------- Saved data (this browser only) ----------
    R.store = {
        get: async key => (await chrome.storage.local.get(key))[key],
        set: (key, value) => chrome.storage.local.set({ [key]: value }),
        watch(fn) { chrome.storage.onChanged.addListener((changes, area) => { if (area === "local") fn(changes); }); },
    };

    // ---------- Second copy of your data ----------
    // Your order and settings are also kept in roblox.com's own storage in this browser. If the extension's data is
    // ever gone (removed, or wiped), the next visit to roblox.com brings everything back from there.
    const COPY_KEY = "roblarx-copy";
    R.safety = {
        async restoreIfGone() {
            try {
                const copy = JSON.parse(localStorage.getItem(COPY_KEY) || "null");
                const missing = L.recoveryData(await chrome.storage.local.get(null), copy);
                if (!Object.keys(missing).length) return false;
                await chrome.storage.local.set(missing);
                log("your data was gone; brought it back from the second copy");
                return true;
            } catch (e) { log("second copy not readable", e); return false; }
        },
        async save() {
            try {
                const keys = chrome.storage.local.getKeys ? Object.keys(L.yourData(Object.fromEntries((await chrome.storage.local.getKeys()).map(k => [k, 1])))) : null; // just these, not the whole log
                const data = L.yourData(await chrome.storage.local.get(keys));
                if (Object.keys(data).length) localStorage.setItem(COPY_KEY, JSON.stringify({ app: "Roblarx", savedAt: Date.now(), data }));
            } catch (e) { log("couldn't save the second copy", e); }
        },
        // Only if "Keep a second copy" is on (Settings > Your data); off = the copy is deleted
        wanted: () => ((R.settings.all.general || {}).secondCopy !== false),
        keep() {
            let t;
            const now = () => { if (R.safety.wanted()) R.safety.save(); else try { localStorage.removeItem(COPY_KEY); } catch { } };
            now();
            R.store.watch(ch => { if (ch.settings || Object.keys(L.yourData(ch)).length) { clearTimeout(t); t = setTimeout(() => R.settings.load().then(now), 500); } });
        },
    };

    // ---------- Settings ----------
    R.settings = {
        all: globalThis.RoblarxDefaults(),
        async load() {
            const saved = (await R.store.get("settings")) || {};
            const d = globalThis.RoblarxDefaults();
            for (const f of Object.keys(d)) d[f] = { ...d[f], ...(saved[f] || {}) };
            this.all = d;
            return d;
        },
        of: id => R.settings.all[id] || {},
    };

    // ---------- Themes ----------
    R.theme = {
        name: () => (R.settings.all.general && R.settings.all.general.theme) || "auto",
        pageIsDark() {
            const b = document.body;
            if (b && b.classList.contains("dark-theme")) return true;
            if (b && b.classList.contains("light-theme")) return false;
            for (const e of [b, document.documentElement]) {
                const m = e && getComputedStyle(e).backgroundColor.match(/[\d.]+/g);
                if (m && (m.length < 4 || Number(m[3]) > 0)) return 0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2] < 128;
            }
            return true;
        },
        apply(e) {
            const theme = "roblarx-theme-" + R.theme.name(), mode = R.theme.pageIsDark() ? "dark" : "light";
            if (!e.classList.contains(theme)) {
                for (const c of [...e.classList]) if (c.startsWith("roblarx-theme-")) e.classList.remove(c);
                e.classList.add("roblarx-themed", theme);
            }
            if (e.dataset.rxMode !== mode) e.dataset.rxMode = mode;
            for (const c of globalThis.RoblarxSchema.statusColors) {
                const v = L.colorOr((R.settings.all.general || {})[c.key], c.default);
                if (e.style.getPropertyValue(`--st-${c.kind}`) !== v) e.style.setProperty(`--st-${c.kind}`, v);
            }
            return e;
        },
        applyAll: () => document.querySelectorAll(".roblarx-themed").forEach(e => R.theme.apply(e)),
    };

    // ---------- Stats shown in the popup ----------
    let statsTimer;
    const stats = { live: 0, backup: 0, last: 0, liveKinds: [] };
    R.stats = {
        async load() { Object.assign(stats, (await R.store.get("stats")) || {}); },
        bump(kind) {
            stats[kind] = (stats[kind] || 0) + 1;
            stats.last = Date.now();
            clearTimeout(statsTimer);
            statsTimer = setTimeout(() => R.store.set("stats", { ...stats }), 2000);
        },
        sawKind(ns) { // only the NAME of a kind of live message, never its content
            if (!stats.liveKinds.includes(ns)) { stats.liveKinds = stats.liveKinds.concat(ns).slice(-30); R.stats.bump("kinds"); }
        },
    };

    // ---------- Roblox lookups (the gentle request helper itself is core/net.js) ----------
    R.request = globalThis.RoblarxNet.request; R.liveLookup = globalThis.RoblarxNet.live; R.recentLookups = globalThis.RoblarxNet.recent;
    const chunks = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };

    const games = new Map();
    let asking = null;
    R.api = {
        me: () => asking ||= R.request("https://users.roblox.com/v1/users/authenticated").finally(() => { asking = null; }), // several parts want to know when a page opens: one lookup for all of them
        // Everyone you're connected with. Roblox's older list stops at 200 people, so the newer one is read page by
        // page until the end. `known` = the list we already had: if Roblox cuts us off halfway, nobody disappears.
        async friends(userId, known = []) {
            const first = await R.request(`https://friends.roblox.com/v1/users/${userId}/friends`).then(r => r.data || [], () => []);
            const paged = [];
            let cursor = "", done = false;
            const used = new Set();
            for (let i = 0; i < 60; i++) {
                const r = await R.request(`https://friends.roblox.com/v1/users/${userId}/friends/find?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`).catch(() => null);
                if (!r || !Array.isArray(r.PageItems)) break;
                paged.push(...r.PageItems);
                if (!r.NextCursor || used.has(r.NextCursor)) { done = true; break; }
                used.add(cursor = r.NextCursor);
            }
            if (!first.length && !paged.length && !done) throw new Error("couldn't load connections");
            const names = new Map(known.map(f => [String(f.id), f]));
            const list = L.mergePeople(first, paged, done ? [] : known).filter(f => Number(f.id) > 0);
            for (const f of list) if (!f.name && !f.displayName && names.has(f.id)) Object.assign(f, { name: names.get(f.id).name, displayName: names.get(f.id).displayName });
            const missing = list.filter(f => !f.name && !f.displayName).map(f => Number(f.id));
            for (const part of chunks(missing, 100)) { // newer answers leave names out: look them up
                const u = await R.request("https://users.roblox.com/v1/users", { method: "POST", body: JSON.stringify({ userIds: part, excludeBannedUsers: false }) }).catch(() => null);
                for (const x of (u && u.data) || []) { const f = list.find(y => y.id === String(x.id)); if (f) { f.name = x.name; f.displayName = x.displayName; } }
            }
            log(`connections: ${list.length} (older list ${first.length}, paged ${paged.length}, ${done ? "all of them" : "cut off, kept the ones we knew"})`);
            return list;
        },
        // Someone's newest badges with the time they earned them (empty if their privacy hides it)
        badges: userId => globalThis.RoblarxNet.badges(userId, true),
        async gameOfPlace(place) { const u = await R.request(`https://apis.roblox.com/universes/v1/places/${Number(place)}/universe`, {}, true); const g = u && u.universeId ? await R.api.game(u.universeId) : null; return g ? g.name : ""; },
        presence: (ids, first) => globalThis.RoblarxNet.presence(ids, first),
        async headshots(ids) {
            const out = {};
            for (const part of chunks(ids, 100)) {
                const r = await R.request(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${part.join(",")}&size=150x150&format=Png&isCircular=false`);
                for (const t of r.data || []) if (t.imageUrl) out[String(t.targetId)] = t.imageUrl;
            }
            return out;
        },
        // Everything the game card shows (kept for 5 minutes, so hovering around stays light)
        // onPart gets called as soon as something is known (the text first, then likes and the picture)
        async game(universeId, onPart) {
            const id = Number(universeId);
            const hit = games.get(id);
            if (hit && Date.now() - hit.at < 5 * 60_000) return hit.info;
            const base = `https://games.roblox.com/v1/games`;
            const details = R.request(`${base}?universeIds=${id}`, {}, true);
            const picture = R.request(`https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${id}&countPerUniverse=1&defaults=true&size=384x216&format=Png&isCircular=false`, {}, true).catch(() => null);
            const likes = R.request(`${base}/votes?universeIds=${id}`, {}, true).catch(() => null);
            const g = ((await details).data || [])[0];
            if (!g) return null;
            const info = {
                name: g.name || "", place: String(g.rootPlaceId || ""), by: (g.creator && g.creator.name) || "", about: (g.description || "").replace(/\s+/g, " ").trim().slice(0, 200),
                playing: g.playing || 0, size: g.maxPlayers || 0, genre: g.genre_l1 || g.genre || "", updated: g.updated || "", up: 0, down: 0, image: "",
            };
            onPart?.(info);
            const thumb = await picture;
            info.image = (((((thumb && thumb.data) || [])[0] || {}).thumbnails || [])[0] || {}).imageUrl || "";
            onPart?.(info);
            const votes = await likes, v = ((votes && votes.data) || [])[0] || {};
            info.up = v.upVotes || 0; info.down = v.downVotes || 0;
            games.set(id, { at: Date.now(), info });
            return info;
        },
    };

    // ---------- Live listener ----------
    // Gets what the page's own live connection receives (see page/live-tap.js) and tells the features.
    const liveSubs = new Set();
    R.live = { on(fn) { liveSubs.add(fn); return () => liveSubs.delete(fn); } };
    window.addEventListener("message", e => {
        if (R.leaving || e.source !== window || !e.data || e.data.source !== "roblarx-tap") return;
        for (const n of L.parseRealtime(e.data.data)) {
            R.stats.sawKind(n.ns);
            for (const fn of liveSubs) { try { fn(n); } catch (err) { log("live handler failed", err); } }
        }
    });

    // ---------- Page helpers ----------
    R.el = (tag, props = {}, ...kids) => {
        const e = document.createElement(tag);
        for (const [k, v] of Object.entries(props)) {
            if (k === "class") e.className = v;
            else if (k === "text") e.textContent = v;
            else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2).toLowerCase(), v);
            else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
        }
        for (const k of kids.flat()) if (k != null && k !== false) e.append(k);
        return e;
    };
    // Every "+3" in Roblarx: hover shows who that is and goes away again, a click keeps it open until you click somewhere else.
    // people = [{ id, name, head, text }] (without an id it's only a picture), rest = how many more there are that nobody can name
    let list = null, plus = null, held = false, soon = 0, look = 0; const about = new WeakMap();
    const profile = id => "https://www.roblox.com/users/" + id + "/profile";
    const shut = () => { clearTimeout(soon); clearInterval(look); plus?.setAttribute("aria-expanded", "false"); list?.remove(); list = plus = null; held = false; };
    const away = () => { if (!held) { clearTimeout(soon); soon = setTimeout(shut, 200); } };
    const put = () => {
        if (!list) return; if (!plus.isConnected) { const again = [...document.querySelectorAll(".rx-plus")].find(b => about.get(b)?.key === about.get(plus).key); if (!again) return shut(); const old = JSON.stringify(about.get(plus)); plus = again; plus.setAttribute("aria-expanded", "true"); if (JSON.stringify(about.get(again)) !== old) fill(); } // drawn again while it was open: it stays open
        const r = plus.getBoundingClientRect(), w = list.offsetWidth, h = list.offsetHeight; list.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right + w + 16 <= innerWidth ? r.right + 7 : r.left - w - 7)) + "px"; list.style.top = Math.max(8, Math.min(innerHeight - h - 8, r.top + (r.height - h) / 2)) + "px";
    };
    const face = p => { const n = R.el("span", { class: "rx-face", text: (p.name || "").slice(0, 1) }); if (p.head) n.append(R.el("img", { src: p.head, alt: "", onerror: e => e.target.remove() })); return n; };
    const fill = () => { const a = about.get(plus), known = a.people.filter(p => p.id), faces = a.people.filter(p => !p.id && p.head); list.setAttribute("aria-label", a.title);
        list.replaceChildren(R.el("strong", { text: a.title }), ...known.map(p => R.el("a", { href: profile(p.id) }, face(p), R.el("span", {}, p.name, p.text ? R.el("small", { text: p.text }) : null))), ...(faces.length ? [R.el("div", { class: "rx-menu-faces" }, faces.map(face))] : []), ...(a.rest > 0 ? [R.el("small", { text: a.rest + (a.rest === 1 ? " more player" : " more players") })] : [])); };
    const reveal = (b, hold) => { clearTimeout(soon); if (b === plus) { if (hold) held = true; return; } if (held && !hold) return; shut(); plus = b; held = hold; b.setAttribute("aria-expanded", "true"); list = R.theme.apply(R.el("div", { class: "rx-friend-menu", role: "region", onmouseenter: () => clearTimeout(soon), onmouseleave: away })); fill(); document.body.append(list); put(); look = setInterval(put, 250); };
    R.more = (n, { key, title = "More Friends", people = [], rest = 0, cls = "", text = "+" + n, label = n + " more" }) => { const b = R.el("button", { type: "button", class: "rx-plus " + cls, text, "aria-expanded": "false", "aria-label": label, onmouseenter: () => reveal(b, false), onmouseleave: away, onclick: e => { e.preventDefault(); e.stopPropagation(); reveal(b, true); } }); about.set(b, { key, title, people, rest }); return b; };
    R.more.of = box => !!list && box.contains(plus) ? { list, held } : null; // the list that came out of this box, while it's open
    const elsewhere = e => { if (list && !list.contains(e.target) && !plus.contains(e.target)) shut(); }, esc = e => { if (list && e.key === "Escape") { const b = plus; shut(); b.focus(); } };
    document.addEventListener("pointerdown", elsewhere, true); document.addEventListener("keydown", esc, true); addEventListener("resize", put); addEventListener("scroll", put, true);
    document.addEventListener("roblarx:bye", () => { shut(); document.removeEventListener("pointerdown", elsewhere, true); document.removeEventListener("keydown", esc, true); removeEventListener("resize", put); removeEventListener("scroll", put, true); }, { once: true });
    // Is this one of our own pieces on the page? (Roblox's own boxes can carry a roblarx- class too, so these are named one by one)
    const OURS = ".rxmv, .rxmv-done, .rx-friend-menu, .roblarx-row, .roblarx-panel, .roblarx-gamecard, .roblarx-toast, .roblarx-alerts, .roblarx-joinpop, .roblarx-sectools, .roblarx-layoutbar, .roblarx-layouttop, .roblarx-layoutbtn, .roblarx-dropline, .roblarx-cardpin, .roblarx-cardring";
    R.isOurs = n => !!(n && n.closest && n.closest(OURS));
    R.waitFor = (find, timeoutMs = 20_000) => new Promise(resolve => {
        const hit = find();
        if (hit) return resolve(hit);
        let busy = false; // look once per frame at most: fast, but not on every tiny page change
        const obs = new MutationObserver(() => {
            if (busy) return;
            busy = true;
            requestAnimationFrame(() => { busy = false; const h = find(); if (h) { obs.disconnect(); resolve(h); } });
        });
        obs.observe(document.documentElement, { childList: true, subtree: true });
        setTimeout(() => { obs.disconnect(); resolve(null); }, timeoutMs);
    });

    // ---------- Features ----------
    // Each feature: { id, matches(url) -> bool, start(ctx) -> stop function }.
    R.features = [];
    R.feature = f => R.features.push(f);
})();
