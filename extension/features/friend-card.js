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

    // get(id) -> { friend, presence, play, also: [{ id, name, username, head }], pinned } or null; tileOf(id) -> the hovered tile
    R.friendCard = function ({ get, tileOf, onClose, font }) {
        const FULL = 500; // about how tall a card with every detail is
        let id = null, placed = null, onCard = false, away = false, sig = "", lastY = 0, side = "", openTimer, closeTimer, games = {};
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
            if (placed !== id) side = under >= need || under >= over ? "under" : "over";
            card.classList.toggle("is-tight", need > (side === "under" ? under : over)); // short on room: same info, packed closer
            placed = id;
            card.style.left = `${Math.max(12, Math.min(r.left + r.width / 2 - card.offsetWidth / 2, innerWidth - card.offsetWidth - 12))}px`;
            card.style.top = side === "under" ? `${r.bottom + 8}px` : "auto";
            card.style.bottom = side === "over" ? `${innerHeight - r.top + 8}px` : "auto";
            card.style.maxHeight = `${Math.max(150, side === "under" ? under : over)}px`;
        }
        function draw() {
            const d = id && get(id);
            if (!d || !tileOf(id)) return hide();
            const p = d.presence, name = d.friend.displayName || d.friend.name || "Unknown";
            const kind = L.presenceKind(p), uni = kind === "game" && p.universeId ? String(p.universeId) : "";
            const g = uni && games[uni];
            const played = kind === "game" ? L.playText(name, d.play, Date.now()) : "";
            const now = JSON.stringify([id, p, g || 0, played, d.also]);
            if (now === sig && !card.hidden) return place(!!uni); // nothing new: leave it alone
            sig = now;
            const facts = g ? [["Genre", g.genre], ["Updated", L.agoText(g.updated, Date.now())]].filter(x => x[1]) : [];
            const liked = g ? L.likedText(g.up, g.down) : "";
            const canJoin = L.canJoin(p);
            card.replaceChildren(...[
                uni ? el("div", { class: "roblarx-gc-img" }, g && g.image ? el("img", { src: g.image, alt: "" }) : null) : null,
                el("div", { class: "roblarx-gc-body" },
                    uni || (kind === "game" && p.lastLocation)
                        ? [
                            el("div", { class: "roblarx-gc-title", text: (g && g.name) || p.lastLocation || "In game" }),
                            g && g.by ? el("div", { class: "roblarx-gc-by", text: `By ${g.by}` }) : null,
                            g && g.about ? el("p", { class: "roblarx-gc-about", text: g.about }) : null,
                            g ? el("div", { class: "roblarx-gc-counts" },
                                el("span", {}, icon(PERSON), `${L.shortNumber(g.playing)} playing`),
                                liked ? el("span", {}, icon(THUMB), liked) : null) : null,
                            facts.length ? el("dl", { class: "roblarx-gc-facts" }, facts.map(([k, v]) => [el("dt", { text: k }), el("dd", { text: v })]).flat()) : null,
                        ]
                        : [
                            el("div", { class: "roblarx-gc-title", text: name }),
                            d.friend.name ? el("div", { class: "roblarx-gc-by", text: `@${d.friend.name}` }) : null,
                            el("div", { class: "roblarx-gc-by", text: kind === "game" ? "In a game (they keep which one private)" : L.presenceText(p) }),
                        ],
                    played || d.also.length ? el("div", { class: "roblarx-gc-here" },
                        played ? el("div", { text: played }) : null,
                        d.also.length ? el("div", { class: "roblarx-gc-also" },
                            el("div", { class: "roblarx-gc-faces" },
                                // hover (or tab to) a face to read who it is
                                d.also.slice(0, 8).map(a => el("a", { class: "roblarx-gc-face", href: `https://www.roblox.com/users/${a.id}/profile`, "data-who": L.whoText(a), "aria-label": L.whoText(a) },
                                    a.head ? el("img", { src: a.head, alt: "" }) : (a.name || "?").slice(0, 1).toUpperCase())),
                                d.also.length > 8 ? el("span", { class: "roblarx-gc-by", text: `+${d.also.length - 8}` }) : null),
                            ...[false, true].map(far => d.also.filter(a => a.far === far).map(a => a.name)).map((names, i) => names.length ? el("div", { class: i ? "roblarx-gc-by" : "", text: L.namesText(names, i === 1) }) : null)) : null) : null),
                canJoin ? el("div", { class: "roblarx-gc-actions" }, el("a", { class: "roblarx-gc-join", href: L.joinLink(d.friend.id), text: `Join ${name}` })) : null,
                uni && !canJoin ? el("div", { class: "roblarx-gc-why", text: "You can't join them right now (their privacy settings)" }) : null,
            ].filter(Boolean));
            card.hidden = false;
            place(!!uni);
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
        function leave() { clearTimeout(openTimer); pending = null; clearTimeout(closeTimer); closeTimer = setTimeout(() => { if (onCard || card.querySelector(":focus-visible")) away = false; else hide(); }, CLOSE_MS); }

        // Open while the pointer is on the card or its tile. Checked on every move, because the card can change size
        // (details arriving) without the pointer ever "entering" or "leaving" it.
        const onMove = e => {
            if (card.hidden) return;
            onCard = card.contains(e.target);
            if (onCard) { clearTimeout(openTimer); pending = null; }
            // Passing over someone else on the way to the card isn't picking them: wait until the mouse stops heading there
            else if (pending && (side === "under" ? e.clientY > lastY : e.clientY < lastY)) { clearTimeout(openTimer); openTimer = setTimeout(openNext, SWITCH_MS); }
            lastY = e.clientY;
            if (onCard || (tileOf(id) || card).contains(e.target)) { clearTimeout(closeTimer); away = false; } else if (!away && !pending) { away = true; leave(); } // pending = on someone else already: theirs opens instead
        };
        const onGone = () => { onCard = false; if (!card.hidden) leave(); }; // the mouse left the window
        document.addEventListener("pointermove", onMove, { passive: true });
        document.addEventListener("pointerover", onMove, { passive: true }); // also fires when the card changes under a still mouse
        document.documentElement.addEventListener("pointerleave", onGone);
        card.addEventListener("focusin", () => clearTimeout(closeTimer));
        card.addEventListener("focusout", leave);
        const onKey = e => { if (e.key === "Escape") hide(); };
        const onScroll = () => { if (!card.hidden) hide(); };
        document.addEventListener("keydown", onKey);
        window.addEventListener("scroll", onScroll, { passive: true });
        // Game details go stale: forget them now and then so a long-open tab shows fresh numbers
        const fresh = setInterval(() => { games = {}; if (!card.hidden) draw(); }, 5 * 60_000);

        return {
            show, leave, hide, isOpen: () => !card.hidden,
            refresh: () => { if (!card.hidden) draw(); },
            destroy() { hide(); clearInterval(fresh); document.removeEventListener("keydown", onKey); document.removeEventListener("pointermove", onMove); document.removeEventListener("pointerover", onMove); document.documentElement.removeEventListener("pointerleave", onGone); window.removeEventListener("scroll", onScroll); card.remove(); },
        };
    };
})();
