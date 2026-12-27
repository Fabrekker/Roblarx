// Roblarx - Friend Pins: your Connections row on the home page, arranged your way, with live status.
// Also: a live search and the game card on Home, and Pin buttons + a search on the Connections page. Only reads what
// you can already see; never clicks, joins or sends anything by itself.
(function () {
    const R = globalThis.Roblarx, L = globalThis.RoblarxLogic, el = R.el;
    const isHome = () => /^\/(home)?\/?$/i.test(location.pathname);
    const isConnections = () => /\/users\/(\d+\/)?friends/i.test(location.pathname);
    const HEADING = /^(connections|friends)\s*(\([\d,]+\))?$/i;
    const FRIENDS_FRESH_MS = 10 * 60_000, HEADS_MS = 15_000;
    // No picture yet: initials on a soft color picked from the user ID (always the same color for the same person)
    const INITIAL_COLORS = ["#7c6cff", "#26c3d9", "#ff8048", "#49c977", "#ff6aa0", "#c9a227", "#8b92a4"];
    const initialsColor = id => { const c = INITIAL_COLORS[Number(String(id).slice(-3)) % INITIAL_COLORS.length]; return `color:${c};background:${c}33`; };

    R.feature({
        id: "friendPins",
        matches: () => isHome() || isConnections(),
        start,
    });

    function start() {
        const st = { me: null, friends: [], heads: {}, presence: {}, order: [], alerts: [], play: {}, turn: 0, stopped: false };
        const cfg = () => R.settings.of("friendPins");
        const cleanups = [];
        const picks = () => [...st.order, ...st.alerts]; // pinned, then belled: they always go first
        const orderKey = () => `order:${st.me.id}`;
        const friendsKey = () => `friends:${st.me.id}`;
        const playKey = () => `play:${st.me.id}`;
        const friendOf = id => { if (st.byIdFrom !== st.friends) { st.byId = new Map(st.friends.map(f => [f.id, f])); st.byIdFrom = st.friends; } return st.byId.get(id); };
        const LIST_VERSION = 2; // 2 = the full list (over 200 people)
        let redraw = () => { }, refreshCard = () => { }, repaint = () => { }; // repaint = the page's own colors changed

        async function saveOrder(order, calm) { st.order = order; redraw(!calm); await R.store.set(orderKey(), order); }
        // The bell: get notifications about this person (the same list as Settings > Notifications)
        const alertsKey = () => `alerts:${st.me.id}`, bellOn = () => R.settings.of("alerts").enabled !== false;
        const cardBellOn = () => bellOn() && cfg().cardBells !== false, pinOn = () => cfg().pinButtons !== false; // Connections > Bell buttons / Pin buttons: on Home and on the Connections page
        const toggleBell = id => { id = String(id); st.alerts = st.alerts.includes(id) ? st.alerts.filter(x => x !== id) : st.alerts.concat(id); redraw(); R.store.set(alertsKey(), st.alerts); };
        const togglePin = (id, calm) => saveOrder(st.order.includes(String(id)) ? L.unpin(st.order, id) : L.pin(st.order, id), calm);

        async function loadFriends(force) {
            const cached = await R.store.get(friendsKey());
            if (cached && cached.list && !force) { st.friends = cached.list; st.heads = cached.heads || {}; }
            if (force || !cached || cached.v !== LIST_VERSION || Date.now() - cached.at > FRIENDS_FRESH_MS) {
                if (st.friends.length) redraw(); // show the list we have while the full one loads
                st.friends = await R.api.friends(st.me.id, st.friends);
                st.heads = { ...st.heads, ...(await R.api.headshots(st.friends.map(f => f.id).filter(id => !st.heads[id])).catch(() => ({}))) };
                await R.store.set(friendsKey(), { v: LIST_VERSION, at: Date.now(), list: st.friends, heads: st.heads });
                redraw();
            }
        }
        // Someone changed their avatar: the new picture shows up by itself. Every 15 seconds while you're looking, everyone at once (100 people fit in one request). Over 300 friends:
        // pinned, belled and online friends every time, the others take turns. The new picture is loaded first, so the old one stays until it's there
        let headsAt = 0, headsTurn = 0, headsBusy = false;
        async function refreshHeads() {
            if (headsBusy || st.stopped || !st.me || !st.friends.length || document.visibilityState !== "visible" || Date.now() - headsAt < 5000) return; // 5 s: going back and forth between tabs doesn't ask every time
            headsBusy = true; headsAt = Date.now();
            try {
                const b = L.checkBatch(st.friends, picks(), st.presence, headsTurn, 100, st.friends.length <= 300 ? 300 : 200), got = await R.api.headshots(b.ids); headsTurn = b.next;
                const changed = Object.entries(got).filter(([id, url]) => url !== st.heads[id]); if (!changed.length) return;
                const ready = (await Promise.all(changed.map(async ([id, url]) => { const i = new Image(); i.src = url; try { await i.decode(); return [id, url]; } catch { return null; } }))).filter(Boolean);
                if (!ready.length || st.stopped) return;
                const fresh = Object.fromEntries(ready); st.heads = { ...st.heads, ...fresh }; redraw(); R.updateGameFriends?.();
                const saved = await R.store.get(friendsKey()); if (saved?.list) await R.store.set(friendsKey(), { ...saved, heads: { ...saved.heads, ...fresh } }); // the pop-up, the server list and notifications use these too
            } catch { /* Roblox is busy: again next time */ } finally { headsBusy = false; }
        }
        const headsTimer = setInterval(refreshHeads, HEADS_MS), headsBack = () => { refreshHeads(); };
        document.addEventListener("visibilitychange", headsBack);
        cleanups.push(() => { clearInterval(headsTimer); document.removeEventListener("visibilitychange", headsBack); });
        // Only use current, directly reported in-game presence. Never infer from another player.
        const observed=new Map();
        const gameFriends=()=>{
            const groups=new Map();
            if(st.stopped)return groups;
            for(const f of st.friends){
                const p=st.presence[f.id];
                if(!observed.has(String(f.id))||Date.now()-observed.get(String(f.id))>180000||p?.userPresenceType!==2||p.isRestricted||!p.universeId)continue;
                const k=String(p.universeId);
                if(!groups.has(k))groups.set(k,[]);
                groups.get(k).push({id:f.id,name:f.displayName||f.name,head:st.heads[f.id]});
            }
            return groups;
        };
        R.gameFriends=gameFriends;
        cleanups.push(()=>{if(R.gameFriends===gameFriends){delete R.gameFriends;R.updateGameFriends?.()}});
        async function refreshPresence(ids, kind) {
            const want = L.pickedFirst(ids || st.friends.map(f => f.id), picks());
            if (!want.length) return;
            const now = await R.api.presence(want, !!kind && kind !== "backup" && want.length <= 100);
            Object.assign(st.presence, now); signsNow();
            for(const id of want)if(now[id])observed.set(String(id),Date.now());else observed.delete(String(id));
            R.updateGameFriends?.();
            // Play time is kept by background.js, which also watches when no Roblox tab is open
            try { chrome.runtime.sendMessage({ type: "presence", me: st.me.id, presence: now })?.catch?.(() => { }); } catch { /* Roblarx was just updated */ }
            if (kind === "live" || kind === "backup") R.stats.bump(kind);
            redraw();
        }

        // Looking at someone, or back on this tab: where they are right now, not at the next round
        const looked = new Map();
        const lookNow1 = id => { id = String(id); if (st.stopped || Date.now() - Math.max(looked.get(id) || 0, observed.get(id) || 0) < 3000) return; looked.set(id, Date.now()); refreshPresence([id], "look").catch(() => { }); };
        let awaySince = 0;
        const backHere = () => {
            if (document.visibilityState !== "visible") { awaySince = Date.now(); return; }
            if (!st.me || st.stopped || !st.friends.length || Date.now() - awaySince < 2000) return;
            const b = L.checkBatch(st.friends, picks(), st.presence, st.turn); st.turn = b.next; refreshPresence(b.ids, "look").catch(() => { });
        };
        document.addEventListener("visibilitychange", backHere); cleanups.push(() => document.removeEventListener("visibilitychange", backHere));

        (async () => {
            // Fast start: draw from what was saved last time (you, your friends, their last statuses) right away, and check
            // who's signed in at the same time. A different account (or signed out) = start over with the right one.
            const asking = R.api.me().catch(() => null), saved = await R.store.get("me");
            const me = saved && saved.id ? saved : await asking;
            if (!me || st.stopped) return; // not signed in
            st.me = { id: String(me.id), name: me.name };
            asking.then(real => {
                if (st.stopped) return;
                if (!real) { if (saved) { R.log("signed out: hiding the row"); stopAll(); } return; }
                if (String(real.id) !== st.me.id) { R.log("another account: starting over"); R.store.set("me", { id: String(real.id), name: real.name }).then(restart); return; }
                if (real.name !== saved?.name) R.store.set("me", { id: String(real.id), name: real.name });
            });
            if (!saved || !saved.id) await R.store.set("me", st.me);
            st.order = ((await R.store.get(orderKey())) || []).map(String);
            st.alerts = ((await R.store.get(alertsKey())) || []).map(String);
            st.play = (await R.store.get(playKey())) || {};
            signs = (await R.store.get(signKey())) || {};
            const last = await R.store.get(`status:${st.me.id}`); // what the background saw a moment ago: shown right away
            if (last && Date.now() - last.at < 10 * 60_000) st.presence = { ...last.map };
            chrome.storage.local.remove(`seen:${st.me.id}`); // play times from 0.4.0 (they only counted while a tab was open)
            const loading = loadFriends(false).catch(e => R.log("couldn't load connections", e));
            if (!(await R.store.get(friendsKey()))) await loading; // first visit: nothing to show until it's here
            if (st.stopped) return;
            if (isHome()) await syncHome();
            if (isConnections()) mountConnectionsPage();
            startUpdates();
            if (st.friends.length) refreshPresence(L.checkBatch(st.friends, picks(), st.presence, 0).ids, "look").catch(() => { }); // the list itself can take a while: where they are doesn't wait for it
            await loading;
            refreshPresence(null).catch(e => R.log("presence failed", e)).then(refreshHeads);
        })();

        // Changes made in the popup (or another tab) show up right away.
        R.store.watch(changes => {
            if (!st.me) return;
            if (changes[alertsKey()]) { st.alerts = (changes[alertsKey()].newValue || []).map(String); redraw(); }
            if (changes[orderKey()]) {
                const order = (changes[orderKey()].newValue || []).map(String);
                if (order.join() !== st.order.join()) { st.order = order; redraw(true); }
            }
            if (changes[playKey()]) { st.play = changes[playKey()].newValue || {}; refreshCard(); }
            if (changes.settings) R.settings.load().then(() => {
                R.theme.applyAll(); setTimeout(repaint, 60); const now = notLook(); if (now === rest) return; rest = now; // only colors changed: nothing to redraw
                restartBackup(); if (isHome()) syncHome(); redraw(true);
            });
        });
        const LOOK = ["theme", "site", ...globalThis.RoblarxSchema.customColors.map(c => c.key), ...globalThis.RoblarxSchema.statusColors.map(c => c.key)];
        const notLook = () => { const { general, ...more } = R.settings.all, g = { ...general }; for (const k of LOOK) delete g[k]; return JSON.stringify([g, more]); };
        let rest = notLook();
        const lookNow = e => { try { Object.assign(R.settings.all.general, JSON.parse(e.detail)); R.theme.applyAll(); } catch { } }; // a color is being picked in the popup
        document.addEventListener("roblarx:look", lookNow); cleanups.push(() => document.removeEventListener("roblarx:look", lookNow));

        // Missed their start? Their newest badge may tell they were already on. Asked once per person, only when you hover them.
        const asked = new Set();
        function lookForClue(id) {
            const e = st.play[id], p = st.presence[id], place = p && p.rootPlaceId;
            if (!e || !e.k || e.x || e.c || !place || L.presenceKind(p) !== "game" || asked.has(id + e.t)) return;
            asked.add(id + e.t);
            R.api.badges(id).then(b => {
                const c = L.badgeClue(b, place, e, Date.now());
                if (c) return chrome.runtime.sendMessage({ type: "clue", me: st.me.id, id, t: e.t, c });
            }).catch(() => { });
        }

        // Pinned people only. Offline on Roblox: their newest badge may show they're on anyway. At most every 2 minutes each
        // Once there's proof it stays with them until Roblox really shows them online again; a newer badge updates it
        let signs = {}; const signAsked = {}, signKey = () => `fake:${st.me.id}`;
        function lookForSign(id) {
            if (!st.order.includes(String(id)) || L.presenceKind(st.presence[id]) !== "offline" || !st.presence[id] || !st.play[id] || Date.now() - (signAsked[id] || 0) < 120_000) return;
            signAsked[id] = Date.now();
            R.api.badges(id).then(async b => {
                signsNow(); const s = L.signOfLife(st.play[id], b, Date.now()), had = signs[id]; if (!s || (had && had.t >= s.t)) return;
                if (!s.game && s.place) s.game = await R.api.gameOfPlace(s.place).catch(() => "");
                signs[id] = s; R.store.set(signKey(), signs); refreshCard(); if (!had) redraw();
            }).catch(() => { });
        }
        const signsNow = () => { let gone = false; for (const id of Object.keys(signs)) if ((st.presence[id] && L.presenceKind(st.presence[id]) !== "offline") || (st.play[id] && !L.signHolds(st.play[id], signs[id]))) { delete signs[id]; gone = true; } if (gone) R.store.set(signKey(), signs); }; // really online: the tag goes
        const isFake = id => !!signs[id] && L.signHolds(st.play[id], signs[id]) && st.order.includes(String(id)) && L.presenceKind(st.presence[id]) === "offline";
        const statusOf = id => (isFake(id) ? "Fake Offline" : L.presenceText(st.presence[id]));
        // The background looks at them by itself and saves what it finds; this shows it right away
        const signFound = (c, area) => {
            const change = area === "local" && st.me && c[signKey()]; if (!change) return;
            const next = Object.fromEntries(Object.entries(change.newValue || {}).map(([id, s]) => [id, signs[id] && signs[id].t > s.t ? signs[id] : s])); // never back to an older sign
            if (JSON.stringify(next) === JSON.stringify(signs)) return;
            const before = st.order.filter(isFake).join(); signs = next; refreshCard(); if (st.order.filter(isFake).join() !== before) redraw();
        };
        chrome.storage.onChanged.addListener(signFound); cleanups.push(() => chrome.storage.onChanged.removeListener(signFound));
        // Background checks are off: one person every 20 seconds, only while you're on this page
        let nextSign = 0;
        const signTimer = setInterval(() => {
            if (document.visibilityState !== "visible" || !st.me || R.settings.of("friendPins").background !== false) return;
            const who = st.order.slice(0, 30).filter(id => st.presence[id] && L.presenceKind(st.presence[id]) === "offline" && Date.now() - (signAsked[id] || 0) > 5 * 60_000);
            if (who.length) lookForSign(who[nextSign++ % who.length]);
        }, 20_000);
        cleanups.push(() => clearInterval(signTimer));

        // ---------- Updates: live first, a backup check on a timer ----------
        let backupTimer, liveTimer, liveAgain, liveIds = new Set(), friendsTimer;
        function restartBackup() {
            clearInterval(backupTimer);
            const secs = Math.max(5, Number(cfg().backupSeconds) || 10);
            backupTimer = setInterval(() => {
                if (document.visibilityState !== "visible") return;
                const b = L.checkBatch(st.friends, picks(), st.presence, st.turn);
                st.turn = b.next;
                refreshPresence(b.ids, "backup").catch(() => { });
            }, secs * 1000);
        }
        function startUpdates() {
            restartBackup();
            cleanups.push(() => { clearInterval(backupTimer); clearTimeout(liveTimer); clearTimeout(liveAgain); });
            cleanups.push(R.live.on(n => {
                if (!cfg().live || !st.me) return;
                if (L.isPresenceNs(n.ns)) {
                    const known = new Set(st.friends.map(f => f.id));
                    const ids = L.idsFromDetail(n.detail).filter(id => known.has(id));
                    if (ids.length) ids.forEach(id => liveIds.add(id)); else liveIds.add("*");
                    clearTimeout(liveTimer);
                    liveTimer = setTimeout(() => { // a burst of changes = one request
                        const all = liveIds.has("*"); const list = [...liveIds].filter(x => x !== "*"); liveIds = new Set();
                        const ids = all ? L.checkBatch(st.friends, picks(), st.presence, st.turn).ids : list, spot = () => ids.map(id => { const p = st.presence[id] || {}; return [p.userPresenceType, p.gameId, p.placeId].join(); }).join("|"), was = spot();
                        // The message can be ahead of Roblox's own answer: still the same = once more in a moment
                        refreshPresence(ids, "live").then(() => { if (spot() === was && !st.stopped) { clearTimeout(liveAgain); liveAgain = setTimeout(() => refreshPresence(ids, "look").catch(() => { }), 2000); } }).catch(() => { });
                    }, 150);
                } else if (L.isFriendsNs(n.ns)) {
                    clearTimeout(friendsTimer);
                    friendsTimer = setTimeout(() => loadFriends(true).then(() => refreshPresence(null)).catch(() => { }), 3000);
                }
            }));
        }

        // ---------- Home page: the Connections row ----------
        let unmountHome = null, mounting = false;
        cleanups.push(() => unmountHome?.());
        // Switching the row on or off in the popup works right away
        async function syncHome() {
            if (!cfg().enabled) { unmountHome?.(); return; }
            if (unmountHome || mounting) return;
            mounting = true;
            try { await mountHome(); } finally { mounting = false; }
            if (st.stopped || !cfg().enabled) unmountHome?.();
        }

        // Read how Roblox draws its own row (font, heading, picture size, background) and use the same, so ours fits in.
        function matchPage(box, theirs) {
            const set = (k, v) => v && box.style.setProperty(k, v);
            const heading = theirs && [...theirs.querySelectorAll("h1, h2, h3, span, div, a")].find(e => e.childElementCount <= 1 && HEADING.test((e.textContent || "").trim()));
            if (heading) {
                const c = getComputedStyle(heading);
                box.style.fontFamily = c.fontFamily;
                set("--rxh-size", c.fontSize); set("--rxh-weight", c.fontWeight); set("--rxh-color", c.color);
            } else box.style.fontFamily = getComputedStyle(document.body).fontFamily;
            const pic = theirs && [...theirs.querySelectorAll("img")].map(i => i.getBoundingClientRect().width).find(w => w >= 56 && w <= 130);
            if (pic) set("--rxh-pic", `${Math.round(pic)}px`);
            for (let e = box.parentElement; e; e = e.parentElement) {
                const bg = getComputedStyle(e).backgroundColor, m = bg.match(/[\d.]+/g);
                if (m && (m.length < 4 || Number(m[3]) === 1)) { set("--rxh-page", bg); break; }
            }
            const more = theirs && [...theirs.querySelectorAll("a[href]")].find(a => /\/friends|\/connections/i.test(a.getAttribute("href")));
            return more ? more.href : "https://www.roblox.com/users/friends#!/friends";
        }

        async function mountHome() {
            let theirs = findTheirRow();
            if (st.stopped) return;
            const box = R.theme.apply(el("div", { class: "roblarx-row" }));
            if (theirs) theirs.before(box);
            // Stay detached until the real Home carousel exists. Never prepend ahead of Home.
            // After an update: the old version's row stays in view (a still picture) until this one has people in it
            let still = document.querySelector(".roblarx-holding");
            if (still) { box.style.display = "none"; setTimeout(() => show(), 6000); }
            const show = () => { if (!still) return; const t = still.querySelector(".roblarx-track"), at = t ? t.scrollLeft : 0; box.style.display = ""; still.remove(); still = null; track.scrollLeft = at; };
            const hidden = theirs && theirs.classList.contains("roblarx-hide"); if (hidden) theirs.classList.remove("roblarx-hide"); // measured, then hidden again before anything is drawn
            const moreHref = matchPage(box, theirs); if (hidden) theirs.classList.add("roblarx-hide");
            repaint = () => { if (box.isConnected) matchPage(box, theirs); };

            const count = el("span");
            const search = el("input", { class: "roblarx-find", type: "search", placeholder: "Search connections", "aria-label": "Search connections", autocomplete: "off" });
            if (still) search.value = still.querySelector(".roblarx-find")?.getAttribute("value") || "";
            const track = el("div", { class: "roblarx-track" });
            box.append(
                el("div", { class: "roblarx-head" }, el("a", { class: "roblarx-title", href: moreHref }, count, el("span", { class: "roblarx-arrow", "aria-hidden": "true" })), search),
                track);
            let dragId = null, shown = [], inside = false, waiting = false, lineAt = 0;
            const tiles = new Map(); // id -> { node, sig }: tiles are kept and updated, never rebuilt under your mouse

            const card = R.friendCard({
                font: box.style.fontFamily,
                tileOf: id => { const t = tiles.get(id); return t && t.node.isConnected ? t.node : null; },
                onClose: () => settle(),
                get(id) {
                    const friend = friendOf(id);
                    if (!friend) return null;
                    lookNow1(id); lookForClue(id); lookForSign(id);
                    return {
                        friend, presence: st.presence[id], play: st.play[id], sign: isFake(id) ? signs[id] : null,
                        lastWith: ((st.play[id] && st.play[id].last && st.play[id].last.w) || []).map(friendOf).filter(Boolean).map(f => ({ id: f.id, name: f.displayName || f.name, username: f.name, head: st.heads[f.id] })),
                        // connections in there with them: same server first, then the same game in another server
                        also: [L.alsoThere(st.friends, st.presence, id), L.alsoPlaying(st.friends, st.presence, id)].flatMap((list, i) => list.map(f => ({ id: f.id, name: f.displayName || f.name, username: f.name, head: st.heads[f.id], far: i === 1 }))),
                    };
                },
            });

            refreshCard = () => card.refresh();
            // force = you changed something yourself. Otherwise people keep their spot while your mouse is on the row (only
            // dots and texts change), so nobody slides in under it; they move once you're done.
            redraw = force => {
                if (!box.isConnected || dragId) { waiting = true; return; }
                R.theme.apply(box);
                search.hidden = cfg().homeSearch === false;
                if (search.hidden) search.value = "";
                const q = search.value.trim(), total = `Connections (${st.friends.length})`;
                if (count.textContent !== total) count.textContent = total;
                const pinned = new Set(st.order), { list, arrangedCount } = L.arrange(st.friends, st.order, st.presence);
                let next = L.findPeople(list, q);
                waiting = false;
                let line = arrangedCount;
                if (!force && (inside || card.isOpen()) && next.length === shown.length) {
                    const fresh = new Map(next.map(f => [f.id, f]));
                    if (shown.every(f => fresh.has(f.id))) { waiting = next.some((f, i) => f.id !== shown[i].id) || line !== lineAt; line = lineAt; next = shown.map(f => fresh.get(f.id)); }
                }
                shown = next;
                lineAt = line;
                const want = [], here = new Set(shown.map(f => f.id));
                shown.forEach((f, i) => {
                    if (!q && i === line && line > 0) want.push(divider);
                    want.push(tile(f, pinned.has(f.id), !q));
                });
                none.textContent = q ? `No connection called "${q}".` : "Loading your connections...";
                if (!want.length) want.push(none);
                for (const [id, t] of tiles) if (!here.has(id)) t.node.remove();
                place(want);
                if (still && st.friends.length) show();
                if (cfg().gameCard === false) card.hide(); else card.refresh();
                if (theirs && st.friends.length && !theirs.classList.contains("roblarx-hide")) theirs.classList.add("roblarx-hide");
            };
            const divider = el("div", { class: "roblarx-divider" }), none = el("p", { class: "roblarx-none" });
            // Puts the row in this order, touching only who actually moved
            function place(want) {
                const keep = track.scrollLeft, set = new Set(want), focus = track.querySelector(":focus-visible");
                for (const n of [divider, none]) if (!set.has(n)) n.remove();
                let at = track.firstChild;
                for (const n of want) {
                    if (n === at) { at = at.nextSibling; continue; }
                    if (at && n === at.nextSibling) { at.remove(); at = n.nextSibling; continue; } // "at" moved further down: it's put back when it's its turn
                    track.insertBefore(n, at);
                }
                if (focus && focus.isConnected && document.activeElement !== focus) focus.focus({ preventScroll: true }); // moving someone drops the keyboard focus
                if (track.scrollLeft !== keep) track.scrollLeft = keep;
            }
            function settle() { if (waiting && !inside && !card.isOpen()) redraw(); }
            track.addEventListener("pointerenter", () => { inside = true; });
            track.addEventListener("pointerleave", () => { inside = false; setTimeout(settle, 400); });

            search.addEventListener("input", () => { card.hide(); redraw(true); track.scrollLeft = 0; });
            search.addEventListener("keydown", e => { if (e.key === "Escape" && search.value) { e.stopPropagation(); search.value = ""; redraw(true); } });

            const over = e => { const t = e.target.closest?.(".roblarx-tile"); if (t && !dragId && cfg().gameCard !== false) card.show(t.dataset.id); };
            track.addEventListener("pointerover", over);
            track.addEventListener("focusin", over);
            track.addEventListener("pointerleave", card.leave);
            track.addEventListener("focusout", () => { if (!inside) card.leave(); }); // with the mouse on the row, the mouse decides
            track.addEventListener("scroll", () => { if (card.isOpen()) card.hide(); }, { passive: true });
            // Dragging: our own, not the browser's built-in one (that only updates now and then, so it felt slow and uneven).
            // Move the actual tile between measured slots. A second floating copy would cover names and avatars.
            let cancelPointer = null;
            const LIFT_PX = 6, EDGE_PX = 80, FASTEST = 1.5; // px before it's a drag; how close to an end it scrolls; px per ms
            track.addEventListener("dragstart", e => e.preventDefault());
            track.addEventListener("pointerdown", e => {
                const t = e.target.closest?.(".roblarx-tile");
                if (!t || e.button !== 0 || e.pointerType === "touch" || dragId || search.value.trim() || e.target.closest("button")) return;
                const x0 = e.clientX, y0 = e.clientY;
                let x = x0, y = y0, slots, lefts, original, drawn = -1, frame = 0, last = 0, area, others, mids, at = 0, over = false;
                const lift = () => {
                    card.hide();
                    dragId = t.dataset.id;
                    area = track.getBoundingClientRect();
                    const zero = area.left - track.scrollLeft;
                    others = shown.filter(f => f.id !== dragId).map(f => tiles.get(f.id).node);
                    mids = others.map(n => { const r = n.getBoundingClientRect(); return r.left + r.width / 2 - zero; });
                    slots = shown.map(f => tiles.get(f.id).node);
                    lefts = slots.map(n => n.getBoundingClientRect().left);
                    original = slots.indexOf(t);
                    t.classList.add("is-dragging"); track.classList.add("is-grabbing");
                    try { track.setPointerCapture(e.pointerId); } catch { /* the button was let go already */ }
                    last = performance.now(); step(last);
                };
                const step = now => {
                    const gap = Math.min(50, now - last); last = now;
                    over = y > area.top - 60 && y < area.bottom + 60;
                    const near = x < area.left + EDGE_PX ? (x - area.left - EDGE_PX) / EDGE_PX : x > area.right - EDGE_PX ? (x - area.right + EDGE_PX) / EDGE_PX : 0;
                    if (over && near) track.scrollLeft += Math.max(-1, Math.min(1, near)) * FASTEST * gap;
                    at = L.dropIndex(mids, x - area.left + track.scrollLeft);
                    const dest = over ? at : original;
                    if (drawn !== dest) {
                        const first = Math.min(original, dest, drawn < 0 ? original : drawn);
                        const lastSlot = Math.max(original, dest, drawn);
                        for (let i = first; i <= lastSlot; i++) {
                            const j = i === original ? dest : i > original && i <= dest ? i - 1 : i >= dest && i < original ? i + 1 : i;
                            slots[i].style.translate = j === i ? "" : (lefts[j] - lefts[i]) + "px 0";
                        }
                        drawn = dest;
                    }
                    frame = requestAnimationFrame(step);
                };
                const move = ev => {
                    if (ev.pointerId !== e.pointerId) return;
                    x = ev.clientX; y = ev.clientY;
                    if (!dragId && Math.hypot(x - x0, y - y0) >= LIFT_PX) lift();
                };
                const end = drop => {
                    cancelAnimationFrame(frame);
                    for (const [n, f] of [["pointermove", move], ["pointerup", up], ["pointercancel", stop], ["blur", away]]) removeEventListener(n, f, true);
                    removeEventListener("keydown", key, true); removeEventListener("wheel", wheel, true); document.removeEventListener("selectstart", noSelect, true);
                    cancelPointer = null;
                    if (!dragId) return; // just a click
                    const id = dragId, ids = shown.map(f => f.id);
                    if (over) at = L.dropIndex(mids, x - area.left + track.scrollLeft);
                    for (const n of slots) n.style.removeProperty("translate");
                    t.classList.remove("is-dragging"); track.classList.remove("is-grabbing");
                    dragId = null; inside = false;
                    const noClick = ev => { ev.preventDefault(); ev.stopPropagation(); }; // letting go isn't a click on their profile
                    addEventListener("click", noClick, { capture: true, once: true }); setTimeout(() => removeEventListener("click", noClick, true), 0);
                    if (drop && over) saveOrder(L.moveTo(ids, st.order, id, at)); else redraw();
                };
                const up = ev => { if (ev.pointerId !== e.pointerId) return; x = ev.clientX; y = ev.clientY; if (dragId) over = y > area.top - 60 && y < area.bottom + 60; end(true); };
                const away = ev => { if (ev.target === window) end(false); }; // you switched to another window. Not: some box on the page (chat, search) losing its focus, which happens on every click
                const stop = () => end(false), noSelect = ev => ev.preventDefault();
                const key = ev => { if (ev.key === "Escape" && dragId) { ev.preventDefault(); ev.stopPropagation(); end(false); } };
                const wheel = ev => { if (dragId) track.scrollLeft += ev.deltaY || ev.deltaX; }; // the mouse wheel moves the row while you hold someone
                for (const [n, f] of [["pointermove", move], ["pointerup", up], ["pointercancel", stop], ["blur", away]]) addEventListener(n, f, true);
                cancelPointer = stop;
                addEventListener("keydown", key, true); addEventListener("wheel", wheel, { capture: true, passive: true }); document.addEventListener("selectstart", noSelect, true);
            });

            function tile(f, arranged, canDrag) {
                const p = st.presence[f.id], kind = L.presenceKind(p), name = f.displayName || f.name || "Unknown", head = st.heads[f.id], noCard = cfg().gameCard === false, word = cfg().pinStyle === "word";
                const status = cfg().showStatus ? statusOf(f.id) : "";
                let t = tiles.get(f.id);
                const belled = st.alerts.includes(f.id), bells = cardBellOn(), pins = pinOn();
                const sig = [name, f.name, head, arranged, noCard, word, kind, status, canDrag, belled, bells, pins].join("\n");
                if (t && t.sig === sig) return t.node;
                if (!t) tiles.set(f.id, t = { node: el("div", { "data-id": f.id }) });
                t.sig = sig;
                t.node.className = `roblarx-tile is-${kind}${t.node.classList.contains("is-open") ? " is-open" : ""}`;
                const look = [name, f.name, !!head, arranged, noCard, word, !!status, belled, bells, pins].join("\n");
                if (t.look === look) { const i = head && t.node.querySelector(".roblarx-avatar img"); if (i && i.getAttribute("src") !== head) i.src = head; if (status) { const s = t.node.querySelector(".roblarx-status"); s.textContent = status; s.classList.toggle("is-fake", status === "Fake Offline"); } return t.node; }
                t.look = look;
                t.node.replaceChildren(...[
                    el("a", { href: `https://www.roblox.com/users/${f.id}/profile`, draggable: "false", title: noCard && f.name ? `@${f.name}` : null },
                        el("div", { class: "roblarx-avatar" },
                            head ? el("img", { src: head, alt: "", draggable: "false", decoding: "async" }) : el("span", { class: "roblarx-initials", style: initialsColor(f.id), text: name.slice(0, 2).toUpperCase() }),
                            el("span", { class: "roblarx-dot" })),
                        el("div", { class: "roblarx-name" }, arranged ? el("span", { class: "roblarx-pin", title: "Pinned" }) : null, name),
                        status ? el("div", { class: `roblarx-status ${status === "Fake Offline" ? "is-fake" : ""}`, text: status }) : null),
                    pins ? el("button", {
                        class: `roblarx-pinbtn ${word ? "" : "is-icon"} ${arranged ? "is-on" : ""}`, type: "button",
                        text: word ? (arranged ? "Unpin" : "Pin") : null, title: word ? null : arranged ? "Unpin" : "Pin", "aria-label": `${arranged ? "Unpin" : "Pin"} ${name}`,
                        onclick: ev => { ev.preventDefault(); ev.stopPropagation(); togglePin(f.id, true); }, // they move to their new spot once your mouse is off the row
                    }) : null,
                    bells ? el("button", {
                        class: `roblarx-pinbtn is-icon roblarx-bell ${belled ? "is-on" : ""}`, type: "button", title: belled ? "Notifications on (click to stop)" : "Notify me when they get on",
                        "aria-label": `${belled ? "Notifications off for" : "Notifications on for"} ${name}`,
                        onclick: ev => { ev.preventDefault(); ev.stopPropagation(); toggleBell(f.id); },
                    }) : null,
                ].filter(Boolean));
                return t.node;
            }

            // React can replace the carousel or its parent without changing routes.
            const attach = () => {
                if (st.stopped || !isHome()) return;
                const next = findTheirRow();
                if (next !== theirs) {
                    theirs?.classList.remove("roblarx-hide");
                    theirs = next;
                }
                if (!theirs) { if (box.isConnected) box.remove(); return; }
                if (box.nextElementSibling !== theirs || box.parentElement !== theirs.parentElement) {
                    theirs.before(box);
                    matchPage(box, theirs);
                }
                if (st.friends.length && !theirs.classList.contains("roblarx-hide")) theirs.classList.add("roblarx-hide");
            };
            const rowObserver = new MutationObserver(() => {
                if (!theirs?.isConnected || !box.isConnected || box.nextElementSibling !== theirs ||
                    (st.friends.length && !theirs.classList.contains("roblarx-hide"))) attach();
            });
            rowObserver.observe(document.body, {childList:true,subtree:true});
            attach();
            unmountHome = () => { rowObserver.disconnect(); cancelPointer?.(); unmountHome = null; redraw = refreshCard = repaint = () => { }; card.destroy(); box.remove(); if (!R.leaving) theirs?.classList.remove("roblarx-hide"); };
            redraw();
        }

        // Roblox's own Connections row: a short heading "Connections (N)" / "Friends (N)" and the block around it
        // with profile links. Only hidden once ours shows, and only if it's clearly just that row.
        function findTheirRow() {
            return document.querySelector("#HomeContainer .friend-carousel-container");
        }

        // ---------- Connections page: Pin buttons + search ----------
        // One pin per person on the Connections page, in the top corner of their card, in the same style as on Home.
        // (No search of our own here: Roblox's page has one.)
        function mountConnectionsPage() {
            const userOf = a => (a.getAttribute("href").match(/\/users\/(\d+)\/profile/) || [])[1];
            // A card holds several links to the same person (picture, name): take the biggest box that is only about them
            function cardOf(a, id) {
                let card = a;
                for (let up = a.parentElement; up && up !== document.body && !up.matches("main, #content, ul, ol"); up = up.parentElement) {
                    const ids = new Set([...up.querySelectorAll('a[href*="/users/"][href*="/profile"]')].map(userOf).filter(Boolean));
                    if (ids.size !== 1 || !ids.has(id) || up.getBoundingClientRect().width > 700) break;
                    card = up;
                }
                return card === a ? null : card;
            }
            // Live status on each card: our ring around the picture + Roblox's own status line kept current
            const STATUS = /^(offline|online|website|in studio|in game|playing|creating)$/i;
            function liveStatus(card, id) {
                const on = cfg().liveCards !== false, p = st.presence[id], kind = L.presenceKind(p);
                const pic = card.querySelector("img") && card.querySelector("img").closest("[class*=image], [class*=avatar], span, div");
                if (pic && pic !== card) {
                    let ring = pic.querySelector(":scope > .roblarx-cardring");
                    if (on && cfg().cardRings !== false && p) {
                        if (!ring) { pic.classList.add("roblarx-cardpic"); pic.append(ring = el("span", { class: "roblarx-cardring" })); }
                        ring.className = `roblarx-cardring is-${kind}`;
                    } else { ring?.remove(); pic.classList.remove("roblarx-cardpic"); }
                }
                let line = card.querySelector("[data-roblarx-status]");
                if (!line) line = [...card.querySelectorAll("div, span, p")].find(e => !e.children.length && !e.closest(".roblarx-cardpin") && STATUS.test(e.textContent.trim()));
                if (!line || !p) return;
                if (!line.dataset.roblarxStatus) line.dataset.roblarxStatus = line.textContent; // Roblox's own text, to put back
                line.textContent = on ? statusOf(id) : line.dataset.roblarxStatus;
                line.classList.toggle("roblarx-cardstatus", on);
                line.dataset.kind = kind;
            }
            const bellFor = id => R.theme.apply(el("button", { type: "button", class: "roblarx-cardpin roblarx-cardbell", "data-id": id, onclick: e => { e.preventDefault(); e.stopPropagation(); toggleBell(id); } }));
            const pinFor = id => R.theme.apply(el("button", { type: "button", class: "roblarx-cardpin", "data-id": id, onclick: e => { e.preventDefault(); e.stopPropagation(); togglePin(id); } }));
            const addButtons = () => {
                const word = cfg().pinStyle === "word";
                for (const card of document.querySelectorAll(".roblarx-card")) liveStatus(card, card.dataset.roblarxId);
                for (const a of document.querySelectorAll('#content a[href*="/users/"][href*="/profile"], main a[href*="/users/"][href*="/profile"]')) {
                    const id = userOf(a), card = id && id !== st.me.id && cardOf(a, id);
                    if (!card || card.dataset.roblarxId || card.closest(".roblarx-card")) continue;
                    card.classList.add("roblarx-card"); card.dataset.roblarxId = id;
                    liveStatus(card, id);
                    if (cardBellOn()) card.append(bellFor(id));
                    if (pinOn()) card.append(pinFor(id));
                }
                if (!pinOn()) document.querySelectorAll(".roblarx-cardpin:not(.roblarx-cardbell)").forEach(b => b.remove());
                else for (const card of document.querySelectorAll(".roblarx-card")) if (!card.querySelector(".roblarx-cardpin:not(.roblarx-cardbell)")) card.append(pinFor(card.dataset.roblarxId)); // switched back on
                if (!cardBellOn()) document.querySelectorAll(".roblarx-cardbell").forEach(b => b.remove());
                else for (const card of document.querySelectorAll(".roblarx-card")) if (!card.querySelector(".roblarx-cardbell")) { // switched back on: put them back, left of the pin
                    const pin = card.querySelector(".roblarx-cardpin:not(.roblarx-cardbell)"), bell = bellFor(card.dataset.roblarxId);
                    if (pin) pin.before(bell); else card.append(bell);
                }
                for (const b of document.querySelectorAll(".roblarx-cardbell")) {
                    const on = st.alerts.includes(b.dataset.id);
                    b.classList.toggle("is-on", on); b.title = on ? "Notifications on (click to stop)" : "Notify me when they get on";
                    b.setAttribute("aria-label", on ? "Stop notifications" : "Get notifications");
                }
                for (const b of document.querySelectorAll(".roblarx-cardpin:not(.roblarx-cardbell)")) {
                    const on = st.order.includes(b.dataset.id), name = b.closest(".roblarx-card").querySelector("[class*=name]")?.textContent.trim() || "them";
                    b.classList.toggle("is-on", on); b.classList.toggle("is-word", word);
                    b.textContent = word ? (on ? "Pinned" : "Pin") : "";
                    b.title = on ? "Pinned to your Home row (click to unpin)" : "Pin to your Home row";
                    b.setAttribute("aria-label", `${on ? "Unpin" : "Pin"} ${name}`);
                }
            };
            const obs = new MutationObserver(() => { clearTimeout(obs.t); obs.t = setTimeout(addButtons, 300); });
            obs.observe(document.body, { childList: true, subtree: true });
            const prev = redraw;
            redraw = force => { prev(force); addButtons(); };
            addButtons();
            cleanups.push(() => { obs.disconnect(); document.querySelectorAll(".roblarx-cardpin").forEach(b => b.remove()); document.querySelectorAll(".roblarx-cardring").forEach(r => r.remove()); document.querySelectorAll("[data-roblarx-status]").forEach(l => { l.textContent = l.dataset.roblarxStatus; l.classList.remove("roblarx-cardstatus"); delete l.dataset.roblarxStatus; }); document.querySelectorAll(".roblarx-card").forEach(c => { c.classList.remove("roblarx-card"); delete c.dataset.roblarxId; }); });
        }

        function stopAll() { st.stopped = true; cleanups.forEach(f => { try { f(); } catch { } }); }
        function restart() { stopAll(); stopNow = start(); }
        let stopNow = stopAll;
        return () => stopNow();
    }
})();
