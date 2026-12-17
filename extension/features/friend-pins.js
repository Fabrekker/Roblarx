// Roblarx - Friend Pins: your Connections row on the home page, arranged your way, with live status.
// Also: a live search and the game card on Home, and Pin buttons + a search on the Connections page. Only reads what
// you can already see; never clicks, joins or sends anything by itself.
(function () {
    const R = globalThis.Roblarx, L = globalThis.RoblarxLogic, el = R.el;
    const isHome = () => /^\/(home)?\/?$/i.test(location.pathname);
    const isConnections = () => /\/users\/(\d+\/)?friends/i.test(location.pathname);
    const HEADING = /^(connections|friends)\s*(\([\d,]+\))?$/i;
    const FRIENDS_FRESH_MS = 10 * 60_000;
    // No picture yet: initials on a soft color picked from the user ID (always the same color for the same person)
    const INITIAL_COLORS = ["#7c6cff", "#26c3d9", "#ff8048", "#49c977", "#ff6aa0", "#c9a227", "#8b92a4"];
    const initialsColor = id => { const c = INITIAL_COLORS[Number(String(id).slice(-3)) % INITIAL_COLORS.length]; return `color:${c};background:${c}33`; };

    R.feature({
        id: "friendPins",
        matches: () => isHome() || isConnections(),
        start,
    });

    function start() {
        const st = { me: null, friends: [], heads: {}, presence: {}, order: [], play: {}, turn: 0, stopped: false };
        const cfg = () => R.settings.of("friendPins");
        const cleanups = [];
        const orderKey = () => `order:${st.me.id}`;
        const friendsKey = () => `friends:${st.me.id}`;
        const playKey = () => `play:${st.me.id}`;
        const friendOf = id => { if (st.byIdFrom !== st.friends) { st.byId = new Map(st.friends.map(f => [f.id, f])); st.byIdFrom = st.friends; } return st.byId.get(id); };
        const LIST_VERSION = 2; // 2 = the full list (over 200 people)
        let redraw = () => { }, refreshCard = () => { }, repaint = () => { }; // repaint = the page's own colors changed

        async function saveOrder(order, calm) { st.order = order; redraw(!calm); await R.store.set(orderKey(), order); }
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
        async function refreshPresence(ids, kind) {
            const want = ids || st.friends.map(f => f.id);
            if (!want.length) return;
            const now = await R.api.presence(want, kind === "live" && want.length <= 50);
            Object.assign(st.presence, now);
            // Play time is kept by background.js, which also watches when no Roblox tab is open
            try { chrome.runtime.sendMessage({ type: "presence", me: st.me.id, presence: now })?.catch?.(() => { }); } catch { /* Roblarx was just updated */ }
            if (kind) R.stats.bump(kind);
            redraw();
        }

        (async () => {
            const me = await R.api.me().catch(() => null);
            if (!me || st.stopped) return; // not signed in
            st.me = { id: String(me.id), name: me.name };
            await R.store.set("me", st.me);
            st.order = ((await R.store.get(orderKey())) || []).map(String);
            st.play = (await R.store.get(playKey())) || {};
            const last = await R.store.get(`status:${st.me.id}`); // what the background saw a moment ago: shown right away
            if (last && Date.now() - last.at < 10 * 60_000) st.presence = { ...last.map };
            chrome.storage.local.remove(`seen:${st.me.id}`); // play times from 0.4.0 (they only counted while a tab was open)
            const loading = loadFriends(false).catch(e => R.log("couldn't load connections", e));
            if (!(await R.store.get(friendsKey()))) await loading; // first visit: nothing to show until it's here
            if (st.stopped) return;
            if (isHome()) await syncHome();
            if (isConnections() && (cfg().searchBox !== false || cfg().pinButtons !== false)) mountConnectionsPage();
            startUpdates();
            await loading;
            refreshPresence(null).catch(e => R.log("presence failed", e));
        })();

        // Changes made in the popup (or another tab) show up right away.
        R.store.watch(changes => {
            if (!st.me) return;
            if (changes[orderKey()]) {
                const order = (changes[orderKey()].newValue || []).map(String);
                if (order.join() !== st.order.join()) { st.order = order; redraw(true); }
            }
            if (changes[playKey()]) { st.play = changes[playKey()].newValue || {}; refreshCard(); }
            if (changes.settings) R.settings.load().then(() => { R.theme.applyAll(); restartBackup(); setTimeout(repaint, 60); if (isHome()) syncHome(); redraw(true); });
        });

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

        // ---------- Updates: live first, a backup check on a timer ----------
        let backupTimer, liveTimer, liveIds = new Set(), friendsTimer;
        function restartBackup() {
            clearInterval(backupTimer);
            const secs = Math.max(5, Number(cfg().backupSeconds) || 10);
            backupTimer = setInterval(() => {
                if (document.visibilityState !== "visible") return;
                const b = L.checkBatch(st.friends, st.order, st.presence, st.turn);
                st.turn = b.next;
                refreshPresence(b.ids, "backup").catch(() => { });
            }, secs * 1000);
        }
        function startUpdates() {
            restartBackup();
            cleanups.push(() => clearInterval(backupTimer));
            cleanups.push(R.live.on(n => {
                if (!cfg().live || !st.me) return;
                if (L.isPresenceNs(n.ns)) {
                    const known = new Set(st.friends.map(f => f.id));
                    const ids = L.idsFromDetail(n.detail).filter(id => known.has(id));
                    if (ids.length) ids.forEach(id => liveIds.add(id)); else liveIds.add("*");
                    clearTimeout(liveTimer);
                    liveTimer = setTimeout(() => { // a burst of changes = one request
                        const all = liveIds.has("*"); const list = [...liveIds].filter(x => x !== "*"); liveIds = new Set();
                        refreshPresence(all ? L.checkBatch(st.friends, st.order, st.presence, st.turn).ids : list, "live").catch(() => { });
                    }, 400);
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
            const theirs = await findTheirRow();
            if (st.stopped) return;
            const box = R.theme.apply(el("div", { class: "roblarx-row" }));
            if (theirs) theirs.before(box);
            else (document.querySelector("#HomeContainer, main, #content") || document.body).prepend(box);
            const moreHref = matchPage(box, theirs);
            repaint = () => { if (box.isConnected) matchPage(box, theirs); };

            const count = el("span");
            const search = el("input", { class: "roblarx-find", type: "search", placeholder: "Search connections", "aria-label": "Search connections", autocomplete: "off" });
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
                    lookForClue(id);
                    return {
                        friend, presence: st.presence[id], play: st.play[id],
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
            // Dragging: everyone's spot is measured once when you pick someone up, not on every move
            let others = [], mids = [], mark = null, dropAt = 0;
            const showMark = (node, cls) => {
                if (mark && (mark.node !== node || mark.cls !== cls)) { mark.node.classList.remove(mark.cls); mark = null; }
                if (node && !mark) { node.classList.add(cls); mark = { node, cls }; }
            };
            const findSpot = e => { dropAt = L.dropIndex(mids, e.clientX - track.getBoundingClientRect().left + track.scrollLeft); };
            track.addEventListener("dragstart", e => {
                const t = e.target.closest?.(".roblarx-tile");
                if (!t || search.value.trim()) return;
                card.hide();
                dragId = t.dataset.id; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", dragId);
                const zero = track.getBoundingClientRect().left - track.scrollLeft;
                others = shown.filter(f => f.id !== dragId).map(f => tiles.get(f.id).node);
                mids = others.map(n => { const r = n.getBoundingClientRect(); return r.left + r.width / 2 - zero; });
                requestAnimationFrame(() => { if (dragId) t.classList.add("is-dragging"); }); // after the browser took its picture of them
            });
            track.addEventListener("dragover", e => {
                if (!dragId) return;
                e.preventDefault();
                findSpot(e);
                if (dropAt < others.length) showMark(others[dropAt], "roblarx-drop-before"); else showMark(others.at(-1), "roblarx-drop-after");
            });
            track.addEventListener("dragleave", e => { if (!track.contains(e.relatedTarget)) showMark(null); });
            const endDrag = () => { showMark(null); if (dragId) tiles.get(dragId)?.node.classList.remove("is-dragging"); dragId = null; inside = false; };
            track.addEventListener("dragend", () => { if (!dragId) return; endDrag(); redraw(); });
            track.addEventListener("drop", e => {
                if (!dragId) return;
                e.preventDefault();
                findSpot(e);
                const id = dragId, ids = shown.map(f => f.id);
                endDrag();
                saveOrder(L.moveTo(ids, st.order, id, dropAt));
            });

            function tile(f, arranged, canDrag) {
                const p = st.presence[f.id], kind = L.presenceKind(p), name = f.displayName || f.name || "Unknown", head = st.heads[f.id], noCard = cfg().gameCard === false, word = cfg().pinStyle === "word";
                const status = cfg().showStatus ? L.presenceText(p) : "";
                let t = tiles.get(f.id);
                const sig = [name, f.name, head, arranged, noCard, word, kind, status, canDrag].join("\n");
                if (t && t.sig === sig) return t.node;
                if (!t) tiles.set(f.id, t = { node: el("div", { "data-id": f.id }) });
                t.sig = sig;
                t.node.className = `roblarx-tile is-${kind}${t.node.classList.contains("is-open") ? " is-open" : ""}`;
                t.node.draggable = canDrag;
                const look = [name, f.name, head, arranged, noCard, word, !!status].join("\n");
                if (t.look === look) { if (status) t.node.querySelector(".roblarx-status").textContent = status; return t.node; }
                t.look = look;
                t.node.replaceChildren(...[
                    el("a", { href: `https://www.roblox.com/users/${f.id}/profile`, draggable: "false", title: noCard && f.name ? `@${f.name}` : null },
                        el("div", { class: "roblarx-avatar" },
                            head ? el("img", { src: head, alt: "", draggable: "false", decoding: "async" }) : el("span", { class: "roblarx-initials", style: initialsColor(f.id), text: name.slice(0, 2).toUpperCase() }),
                            el("span", { class: "roblarx-dot" })),
                        el("div", { class: "roblarx-name" }, arranged ? el("span", { class: "roblarx-pin", title: "Pinned" }) : null, name),
                        status ? el("div", { class: "roblarx-status", text: status }) : null),
                    el("button", {
                        class: `roblarx-pinbtn ${word ? "" : "is-icon"} ${arranged ? "is-on" : ""}`, type: "button",
                        text: word ? (arranged ? "Unpin" : "Pin") : null, title: word ? null : arranged ? "Unpin" : "Pin", "aria-label": `${arranged ? "Unpin" : "Pin"} ${name}`,
                        onclick: ev => { ev.preventDefault(); ev.stopPropagation(); togglePin(f.id, true); }, // they move to their new spot once your mouse is off the row
                    }),
                ].filter(Boolean));
                return t.node;
            }

            unmountHome = () => { unmountHome = null; redraw = refreshCard = repaint = () => { }; card.destroy(); box.remove(); theirs?.classList.remove("roblarx-hide"); };
            redraw();
        }

        // Roblox's own Connections row: a short heading "Connections (N)" / "Friends (N)" and the block around it
        // with profile links. Only hidden once ours shows, and only if it's clearly just that row.
        function findTheirRow() {
            return R.waitFor(() => {
                const heads = [...document.querySelectorAll("h1, h2, h3, span, div, a")].filter(e =>
                    e.childElementCount <= 1 && HEADING.test((e.textContent || "").trim()));
                for (const h of heads) {
                    let box = h.parentElement;
                    for (let i = 0; box && i < 5; i++, box = box.parentElement) {
                        const links = box.querySelectorAll('a[href*="/users/"][href*="/profile"]').length;
                        const tall = box.getBoundingClientRect().height;
                        if (links >= 1 && tall > 0 && tall < 600) return box;
                    }
                }
                return null;
            }, 15_000);
        }

        // ---------- Connections page: Pin buttons + search ----------
        function mountConnectionsPage() {
            const panel = R.theme.apply(el("div", { class: "roblarx-panel" }));
            panel.style.fontFamily = getComputedStyle(document.body).fontFamily;
            const input = el("input", { class: "roblarx-search", type: "search", placeholder: "Search your connections to pin" });
            const results = el("div", { class: "roblarx-results" });
            panel.append(el("div", { class: "roblarx-title", text: "Pin to your Home row" }), input, results);
            if (cfg().searchBox !== false) (document.querySelector("#content, main") || document.body).prepend(panel);
            const showResults = () => {
                const q = input.value.trim().toLowerCase();
                results.replaceChildren(...(!q ? [] : st.friends
                    .filter(f => `${f.displayName} ${f.name}`.toLowerCase().includes(q)).slice(0, 8)
                    .map(f => {
                        const on = st.order.includes(f.id);
                        return el("div", { class: "roblarx-result" },
                            el("span", { text: `${f.displayName || f.name}` }, el("small", { text: f.name ? ` @${f.name}` : "" })),
                            el("button", { type: "button", class: `roblarx-btn ${on ? "is-on" : ""}`, text: on ? "Pinned" : "Pin", onclick: () => togglePin(f.id) }));
                    })));
            };
            input.addEventListener("input", showResults);

            const addButtons = () => {
                if (cfg().pinButtons === false) return;
                for (const a of document.querySelectorAll('#content a[href*="/users/"][href*="/profile"], main a[href*="/users/"][href*="/profile"]')) {
                    const id = (a.getAttribute("href").match(/\/users\/(\d+)\/profile/) || [])[1];
                    const card = a.closest("li, [class*='card'], [class*='Card']");
                    if (!id || !card || id === st.me.id || card.querySelector(".roblarx-cardpin") || panel.contains(card)) continue;
                    card.classList.add("roblarx-card");
                    card.append(R.theme.apply(el("button", { type: "button", class: "roblarx-btn roblarx-cardpin", "data-id": id, onclick: e => { e.preventDefault(); e.stopPropagation(); togglePin(id); } })));
                }
                for (const b of document.querySelectorAll(".roblarx-cardpin")) { const on = st.order.includes(b.dataset.id); b.textContent = on ? "Pinned" : "Pin"; b.classList.toggle("is-on", on); }
            };
            const obs = new MutationObserver(() => { clearTimeout(obs.t); obs.t = setTimeout(addButtons, 300); });
            obs.observe(document.body, { childList: true, subtree: true });
            const prev = redraw;
            redraw = force => { prev(force); addButtons(); showResults(); };
            addButtons();
            cleanups.push(() => { obs.disconnect(); panel.remove(); document.querySelectorAll(".roblarx-cardpin").forEach(b => b.remove()); });
        }

        return () => { st.stopped = true; cleanups.forEach(f => { try { f(); } catch { } }); };
    }
})();
