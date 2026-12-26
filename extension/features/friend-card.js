// Roblarx - the game card: hover (or tab to) a friend to see their game, who else is there, and join them.
// Joining only ever happens when you click the button; it's a plain link to Roblox's own "join this person".
(function () {
    const R = globalThis.Roblarx, L = globalThis.RoblarxLogic, el = R.el;
    const OPEN_MS = 250, SWITCH_MS = 150, CLOSE_MS = 260;
    const icon = d => {
        const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        s.setAttribute("viewBox", "0 0 16 16"); s.setAttribute("aria-hidden", "true");
        const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
        p.setAttribute("d", d); s.append(p); return s;
    };
    const PERSON = "M8 1.500a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7zM1.500 15a6.500 5.500 0 0 1 13 0z";
    const THUMB = "M1 7h3v8H1zM5.500 7l3-6c1.600 0 2.200 1 1.900 2.500L10 6h4.200c.9 0 1.300.8 1.100 1.600l-1.500 6.200c-.2.8-.7 1.200-1.500 1.200H5.500z";

    function badgeHeader(friend, name, sign) {
        const minutes = Math.max(0, Math.floor((Date.now() - sign.t) / 60000));
        const ago = minutes < 1 ? "Just now" : minutes < 60 ? minutes + "m ago" :
            minutes < 1440 ? Math.floor(minutes / 60) + "h ago" : Math.floor(minutes / 1440) + "d ago";
        const date = new Date(sign.t);
        const short = date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        return [
            el("div", { class: "roblarx-gc-identity" },
                el("div", {}, el("div", { class: "roblarx-gc-title", text: name }),
                    friend.name ? el("div", { class: "roblarx-gc-by", title: "@" + friend.name, text: "@" + friend.name }) : null),
                el("b", { text: "Fake Offline" })),
            el("div", { class: "roblarx-gc-badge" },
                el("div", {}, el("strong", { text: "Badge Earned" }),
                    el("time", { datetime: date.toISOString(), title: date.toLocaleString(), text: ago + " · " + short })),
                sign.game ? el(/^\d+$/.test(sign.place || "") ? "a" : "div", { class: "roblarx-gc-source", ...(/^\d+$/.test(sign.place || "") ? { href: `https://www.roblox.com/games/${sign.place}`, title: "Open the game's page" } : {}), text: sign.game.replace(/([^\s]+) (\S+)$/, "$1\u00a0$2") }) : null)
        ];
    }

    // get(id) -> { friend, presence, play, also: [{ id, name, username, head }], pinned } or null; tileOf(id) -> the hovered tile
    R.friendCard = function ({ get, tileOf, onClose, font }) {
        const FULL = 486; // about how tall a card with every detail is
        let id = null, placed = null, onCard = false, away = false, sig = "", day = "", lastY = 0, side = "", openTimer, closeTimer, games = {};
        const card = el("div", { class: "roblarx-gamecard", hidden: true });
        card.style.fontFamily = font || "";
        R.theme.apply(card);
        document.body.append(card);

        // Below them, or above if there's more room there - never over the row, so the next person is always reachable.
        // The side is picked once per person (with room for the full card) and the card grows away from them, so it stays
        // put while details arrive. Too little room: the middle of the card scrolls.
        function place(big) {
            const t = id && tileOf(id);
            if (!t) return hide();
            t.classList.add("is-open");
            if (placed === id) { if (!side || onCard) return; } else {
                for (const x of document.querySelectorAll(".roblarx-tile.is-open")) if (x !== t) x.classList.remove("is-open");
            }
            const r = t.getBoundingClientRect(), under = innerHeight - r.bottom - 16, over = r.top - 16, need = big ? FULL : card.scrollHeight;
            // Above or under the person, where there's the most room (again when the row moved). Never over anyone in the row
            if (placed !== id || (!onCard && (side === "under" ? under : over) < need)) side = under >= need || under >= over ? "under" : "over";
            placed = id;
            const room = Math.max(150, side === "under" ? under : over), tall = () => card.offsetHeight, scrolled = card.querySelector(".roblarx-gc-body")?.scrollTop || 0;
            card.style.left = `${Math.max(12, Math.min(r.left + r.width / 2 - card.offsetWidth / 2, innerWidth - card.offsetWidth - 12))}px`;
            card.style.top = side === "under" ? `${r.bottom + 8}px` : "auto";
            card.style.bottom = side === "over" ? `${innerHeight - r.top + 8}px` : "auto";
            // Short on room, one step at a time: packed closer, a lower picture, then without the description. Only then it scrolls
            card.style.maxHeight = "none"; card.style.removeProperty("--gc-pic"); card.classList.remove("is-tight", "is-short");
            if (tall() > room) card.classList.add("is-tight");
            const lower = least => { const pic = card.querySelector(".roblarx-gc-img"); if (pic && tall() > room) card.style.setProperty("--gc-pic", `${Math.max(least, pic.offsetHeight - (tall() - room))}px`); };
            lower(84);
            if (tall() > room) { card.classList.add("is-short"); card.style.removeProperty("--gc-pic"); lower(64); }
            card.style.maxHeight = `${room}px`; const body = card.querySelector(".roblarx-gc-body"); if (body && scrolled) body.scrollTop = scrolled;
        }
        function draw() {
            const d = id && get(id);
            if (!d || !tileOf(id)) return hide();
            const p = d.presence || {}, name = d.friend.displayName || d.friend.name || "Unknown";
            const kind = L.presenceKind(p), uni = kind === "game" && p.universeId ? String(p.universeId) : "";
            const g = uni && games[uni];
            const started = kind === "game" && d.play?.k && d.play.t ? Math.min(d.play.t,d.play.c||d.play.t) : 0;
            const played = started ? L.liveDuration(Date.now()-started)+(d.play.x?"":"+") : "";
            const before = d.play && d.play.last, seen = kind === "offline" && d.play && d.play.o;
            const was = kind !== "game" && before && Date.now() - before.end < 7 * 86_400_000 ? before : null; // their last session, up to a week back
            day = new Date(Date.now()).toDateString(); // "Today" in the card is only right for this day
            const now = JSON.stringify([id, day, p, d.sign, d.sign && Math.floor((Date.now() - d.sign.t) / 60_000), d.play && d.play.sub, g || 0, played, d.also, was, seen, d.lastWith]);
            if (now === sig && !card.hidden) return place(!!uni); // nothing new: leave it alone
            sig = now;
            const people = list => el("div", { class: "roblarx-gc-people" },
                list.slice(0, 4).map(a => el("a", { class: "roblarx-gc-person", href: `https://www.roblox.com/users/${a.id}/profile`, title: L.whoText(a) },
                    el("span", { class: "roblarx-gc-face" }, a.head ? el("img", { src: a.head, alt: "" }) : (a.name || "?").slice(0, 1).toUpperCase()),
                    el("span", { class: "roblarx-gc-pname", text: a.name }),
                    a.username && a.username !== a.name ? el("span", { class: "roblarx-gc-user", text: `@${a.username}` }) : null)),
                list.length > 4 ? R.more(list.length - 4, { key: "card:" + id + (list[0].far ? ":far" : ""), people: list.slice(4), cls: "roblarx-gc-more", text: `+${list.length - 4} more` }) : null);
            // What a game's card says: who made it, what it is, how many play it
            const aboutGame = g => [
                g.by ? el("div", { class: "roblarx-gc-by", text: `By ${g.by}` }) : null,
                g.about ? el("p", { class: "roblarx-gc-about", text: g.about }) : null,
                el("div", { class: "roblarx-gc-counts" }, el("span", {}, icon(PERSON), `${L.shortNumber(g.playing)} playing`), L.likedText(g.up, g.down) ? el("span", {}, icon(THUMB), L.likedText(g.up, g.down)) : null)];
            // The last game: a link to its Roblox page; hovering it opens the game's own card next to this one
            let beside = null;
            const lastGame = w => {
                if (!/^\d+$/.test(w.k)) return w.n || "A game (kept private)";
                const a = el("a", { class: "roblarx-gc-game", href: w.pl ? `https://www.roblox.com/games/${w.pl}` : "#", text: w.n || "This game" });
                const peek = beside = el("div", { class: "roblarx-gc-peek", hidden: true });
                let on = false;
                // Right of the card, or left when there's no room; moved up as far as it takes to fit the window
                const put = () => {
                    const c = card.getBoundingClientRect(), right = innerWidth - c.right >= peek.offsetWidth + 18 || innerWidth - c.right >= c.left;
                    peek.classList.toggle("is-left", !right);
                    peek.style.top = `${Math.round(Math.max(8 - c.top, Math.min(0, innerHeight - 8 - c.top - peek.offsetHeight)))}px`;
                };
                const fill = info => {
                    if (!info) return;
                    if (!w.pl && info.place) a.href = `https://www.roblox.com/games/${info.place}`;
                    if (!w.n) a.textContent = info.name;
                    peek.replaceChildren(el("div", { class: "roblarx-gc-img" }, info.image ? el("img", { src: info.image, alt: "" }) : null), el("div", { class: "roblarx-gc-body" }, el("div", { class: "roblarx-gc-title", text: info.name }), ...aboutGame(info).filter(Boolean)));
                    if (!peek.hidden) put();
                };
                a.addEventListener("pointerenter", () => { on = true; peek.hidden = false; if (!peek.childElementCount) { const note = text => peek.replaceChildren(el("div", { class: "roblarx-gc-img" }), el("div", { class: "roblarx-gc-body" }, el("div", { class: "roblarx-gc-by", text }))); note("Loading..."); R.api.game(w.k, fill).then(fill, () => { note("Couldn't load the game"); }); } put(); });
                a.addEventListener("pointerleave", () => { on = false; setTimeout(() => { if (!on) peek.hidden = true; }, 120); });
                a.addEventListener("click", e => { if (a.getAttribute("href") === "#") e.preventDefault(); });
                return el("span", { class: "roblarx-gc-gamewrap" }, a);
            };
            const row = (label, value) => el("div", { class: `roblarx-gc-row ${typeof value === "string" || value.classList.contains("roblarx-gc-gamewrap") ? "" : "is-people"}` }, el("span", { class: "roblarx-gc-label", text: d.sign && kind === "offline" ? label.replace(/:$/, "") : label }), typeof value === "string" ? el("span", { class: "roblarx-gc-time", text: value }) : value);
            const shown = was && (!d.sign || kind !== "offline" || d.lastWith.length) ? was : null; // Fake Offline: the last game only when another friend was in it with them
            const facts = g ? [["Genre", g.genre], ["Updated", L.agoText(g.updated, Date.now())]].filter(x => x[1]) : [];
            const sub = L.inSubPlace(p) ? L.subText({ sub: (d.play && d.play.pp === String(p.placeId) && d.play.sub) || p.sub || "..." }) : kind === "game" && p.placeId && p.rootPlaceId ? "Main Game" : ""; // which part of the game they're in, kept current while the card is open
            const canJoin = L.canJoin(p);
            // The game (picture + name): opens the game's own page (About). Never joins: only Join does
            const gamePlace = (g && g.place) || p.rootPlaceId || p.placeId || "", gamePage = gamePlace ? `https://www.roblox.com/games/${gamePlace}` : "";
            const toGame = child => gamePage ? el("a", { class: "roblarx-gc-gamelink", href: gamePage, title: "Open the game's page" }, child) : child;
            const stay = placed === id && !card.hidden ? card.querySelector(".roblarx-gc-body")?.scrollTop || 0 : 0; // the same person again: the card stays scrolled where it was
            card.replaceChildren(...[
                uni ? toGame(el("div", { class: "roblarx-gc-img" }, g && g.image ? el("img", { src: g.image, alt: "" }) : null)) : null,
                el("div", { class: "roblarx-gc-body" },
                    uni || (kind === "game" && p.lastLocation)
                        ? [
                            toGame(el("div", { class: "roblarx-gc-title", text: (g && g.name) || p.lastLocation || "In game" })),
                            sub ? el("div", { class: "roblarx-gc-sub", text: sub }) : null,
                            ...(g ? aboutGame(g) : []),
                            facts.length ? el("dl", { class: "roblarx-gc-facts" }, facts.map(([k, v]) => [el("dt", { text: k }), el("dd", { text: v })]).flat()) : null,
                        ]
                        : [
                            ...(d.sign ? badgeHeader(d.friend, name, d.sign) : [
                            el("div", { class: "roblarx-gc-title", text: name }),
                            d.friend.name ? el("div", { class: "roblarx-gc-by", text: `@${d.friend.name}` }) : null,
                            el("div", { class: "roblarx-gc-by", text: kind === "game" ? "In a game (they keep which one private)" : L.presenceText(p) }),
                            ]),
                            // what Roblarx saw last time (Roblox itself keeps no history)
                            was || seen ? el("div", { class: "roblarx-gc-here" },
                                shown ? row("Last Played:", lastGame(shown)) : null,
                                shown && L.playText(shown, shown.end) ? row("Playtime:", L.playText(shown, shown.end)) : null,
                                shown && d.lastWith.length ? row("Played With:", people(d.lastWith)) : null,
                                seen ? row("Last Online:", L.whenText(seen, Date.now())) : was && kind === "offline" ? row("Last Online:", L.whenText(was.end, Date.now())) : null) : null,
                        ],
                    played || d.also.length ? el("div", { class: "roblarx-gc-here" },
                        played ? el("div", { class: "roblarx-gc-row" }, el("span", { class: "roblarx-gc-label", text: "Playtime:" }), el("span", { class: "roblarx-gc-time", text: played, "data-rx-start": started, "data-lower-bound": d.play.x?"no":"yes" })) : null,
                        // friends playing the same game: in their server ("Playing With:"), then in another server ("Other Servers:")
                        ...[[false, "Playing With:"], [true, "Other Servers:"]].map(([far, label]) => {
                            const list = d.also.filter(a => a.far === far); // same server, then the same game in another server
                            if (!list.length) return null;
                            return el("div", { class: "roblarx-gc-row is-people" }, el("span", { class: "roblarx-gc-label", text: label }),
                                el("div", { class: "roblarx-gc-people" },
                                    list.slice(0, 4).map(a => el("a", { class: "roblarx-gc-person", href: `https://www.roblox.com/users/${a.id}/profile`, title: L.whoText(a) },
                                        el("span", { class: "roblarx-gc-face" }, a.head ? el("img", { src: a.head, alt: "" }) : (a.name || "?").slice(0, 1).toUpperCase()),
                                        el("span", { class: "roblarx-gc-pname", text: a.name }),
                                        a.username && a.username !== a.name ? el("span", { class: "roblarx-gc-user", text: `@${a.username}` }) : null)),
                                    list.length > 4 ? R.more(list.length - 4, { key: "card:" + id + (list[0].far ? ":far" : ""), people: list.slice(4), cls: "roblarx-gc-more", text: `+${list.length - 4} more` }) : null));
                        })) : null),
                canJoin ? el("div", { class: "roblarx-gc-actions" }, el("a", { class: "roblarx-gc-join", "data-who": name, "data-game": p.lastLocation || null, href: L.joinLink(d.friend.id), text: `Join ${name}` })) : null,
                uni && !canJoin ? el("div", { class: "roblarx-gc-why", text: "You can't join them right now (their privacy settings)" }) : null,
            ].filter(Boolean)); if (beside) card.append(beside); // next to the card, so nothing cuts it off
            card.hidden = false;
            place(!!uni); if (stay) { const b = card.querySelector(".roblarx-gc-body"); if (b) b.scrollTop = stay; }
            if (uni && games[uni] === undefined) {
                games[uni] = null; // asked; filled in when it arrives
                const got = info => { if (info) games[uni] = info; if (id === asked) draw(); };
                const asked = id;
                R.api.game(uni, got).then(got, () => { setTimeout(() => { delete games[uni]; }, 15_000); }); // failed: try again on a later hover
            }
        }
        let pending = null;
        const openNext = () => { if (pending) { id = pending; pending = null; away = false; draw(); } };
        function show(next) {
            clearTimeout(closeTimer);
            clearTimeout(openTimer); pending = null;
            if (next === id && !card.hidden) return;
            next = String(next);
            pending = next;
            openTimer = setTimeout(openNext, card.hidden ? OPEN_MS : SWITCH_MS);
        }
        function hide() {
            clearTimeout(openTimer); clearTimeout(closeTimer);
            const was = !card.hidden;
            id = placed = pending = null; onCard = false; sig = ""; card.hidden = true;
            for (const x of document.querySelectorAll(".roblarx-tile.is-open")) x.classList.remove("is-open");
            if (was) onClose?.();
        }
        const ours = t => card.contains(t) || !!R.more.of(card)?.list.contains(t); // the +n list that came out of the card belongs to it
        function leave() { clearTimeout(openTimer); pending = null; clearTimeout(closeTimer); closeTimer = setTimeout(() => { if (onCard || R.more.of(card)?.held || card.querySelector(":focus-visible")) away = false; else hide(); }, CLOSE_MS); }

        // Open while the pointer is on the card or its tile. Checked on every move, because the card can change size
        // (details arriving) without the pointer ever "entering" or "leaving" it.
        const onMove = e => {
            if (card.hidden) return;
            onCard = ours(e.target);
            if (onCard) { clearTimeout(openTimer); pending = null; }
            // Passing over someone else on the way to the card isn't picking them: wait until the mouse stops heading there
            else if (pending && (side === "under" ? e.clientY > lastY : e.clientY < lastY)) { clearTimeout(openTimer); openTimer = setTimeout(openNext, SWITCH_MS); }
            lastY = e.clientY;
            if (onCard || (tileOf(id) || card).contains(e.target)) { clearTimeout(closeTimer); away = false; } else if (!away && !pending) { away = true; leave(); } // pending = on someone else already: theirs opens instead
        };
        const onGone = () => { onCard = false; if (!card.hidden) leave(); }; // the mouse left the window
        const onPress = e => { if (!card.hidden && !ours(e.target)) hide(); }; // a click anywhere else closes it (and the game next to it)
        document.addEventListener("pointerdown", onPress, true);
        document.addEventListener("pointermove", onMove, { passive: true });
        document.addEventListener("pointerover", onMove, { passive: true }); // also fires when the card changes under a still mouse
        document.documentElement.addEventListener("pointerleave", onGone);
        card.addEventListener("focusin", () => clearTimeout(closeTimer));
        card.addEventListener("focusout", leave);
        const onKey = e => { if (e.key === "Escape") hide(); };
        const onScroll = e => { if (!card.hidden && !(e.target instanceof Node && R.more.of(card)?.list.contains(e.target))) hide(); };
        document.addEventListener("keydown", onKey);
        window.addEventListener("scroll", onScroll, { passive: true });
        // Game details go stale: forget them now and then so a long-open tab shows fresh numbers
        const seconds = setInterval(()=>{if(document.hidden||card.hidden)return;R.tickDurations?.(card);if(day!==new Date(Date.now()).toDateString())draw()},1000);
        const fresh = setInterval(() => { games = {}; if (!card.hidden) draw(); }, 5 * 60_000);

        return {
            show, leave, hide, isOpen: () => !card.hidden,
            refresh: () => { if (!card.hidden) draw(); },
            destroy() { hide(); clearInterval(seconds); clearInterval(fresh); document.removeEventListener("keydown", onKey); document.removeEventListener("pointermove", onMove); document.removeEventListener("pointerdown", onPress, true); document.removeEventListener("pointerover", onMove); document.documentElement.removeEventListener("pointerleave", onGone); window.removeEventListener("scroll", onScroll); card.remove(); },
        };
    };
})();
