// Roblarx - "Loading Roblox Launcher": a small pop-up in the middle of the page after you click Join in Roblarx.
// It only shows that something is happening: the join itself is Roblox's own link and goes on whatever happens here.
// Gone when Roblox says you're in the game (your own status: the same kind of lookup as for friends), with the X or Esc,
// or after a minute. Switch: Website > Joining pop-up.
(function () {
    const R = globalThis.Roblarx, L = globalThis.RoblarxLogic, el = R.el, EVERY = 2500, LONGEST = 60_000;
    const on = () => R.settings.of("general").joinPop !== false;
    const svg = (box, cls, inner) => document.importNode(new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" class="${cls}" fill="none" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`, "image/svg+xml").documentElement, true);
    const LETTER = "M42 98V34H64a17 17 0 0 1 0 34H42M60 68L88 98"; // our own sticker R (icons/icon.svg)
    const sticker = () => svg("14 8 100 112", "roblarx-join-r", `<g transform="translate(1 -1) rotate(-6 64 64)"><path d="${LETTER}" stroke="#fff" stroke-width="34"/><path d="${LETTER}" stroke="#0b0d12" stroke-width="26"/><path d="${LETTER}" stroke="#2f6bff" stroke-width="16"/><path d="M42 84V40H62" stroke="#fff" stroke-width="4" opacity=".55"/></g>`);

    function start() {
        let pop = null, timers = [], turn = 0;
        function close() {
            turn++; timers.forEach(clearTimeout); timers = []; if (!pop) return;
            const old = pop; pop = null; old.classList.remove("is-on"); setTimeout(() => old.remove(), 200);
        }
        async function show(who, game) {
            close(); const mine = turn;
            pop = R.theme.apply(el("div", { class: "roblarx-joinpop" }, el("div", { class: "roblarx-join-box", role: "dialog", "aria-label": "Loading Roblox Launcher" },
                el("button", { class: "roblarx-join-x", type: "button", "aria-label": "Close", onclick: close }, svg("0 0 14 14", "", '<path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="2"/>')),
                sticker(), el("div", { class: "roblarx-join-title", text: "Loading Roblox Launcher" }),
                who ? el("div", { class: "roblarx-join-who" }, "Joining ", el("b", { text: who }), game ? [" in ", el("b", { text: game })] : null) : null,
                el("div", { class: "roblarx-join-btn", role: "status" }, el("span", { class: "roblarx-join-spin" }), "Loading..."))));
            document.body.append(pop); void pop.offsetWidth; pop.classList.add("is-on");
            timers.push(setTimeout(close, LONGEST));
            // Where you are now, so being in another game already doesn't count as "loaded"
            const me = ((await R.store.get("me")) || {}).id; if (!me) return;
            const where = async () => { const p = (await R.api.presence([me], true))[String(me)]; return p ? (L.presenceKind(p) === "game" ? p.gameId || "game" : "") : null; };
            let before = null; try { before = await where(); } catch { }
            const look = async () => {
                if (mine !== turn) return;
                try { const now = await where(); if (mine !== turn) return; if (before === null) before = now; else if (now && now !== before) return close(); else if (now === "") before = ""; } catch { } // no answer this time: the next one
                timers.push(setTimeout(look, EVERY));
            };
            timers.push(setTimeout(look, EVERY));
        }
        const click = e => {
            const a = e.button === 0 && e.target.closest && e.target.closest("a.roblarx-gc-join, a.roblarx-alert-join");
            if (a && on()) show(a.dataset.who || "", a.dataset.game || "").catch(() => { });
        };
        const key = e => { if (e.key === "Escape" && pop) { e.stopPropagation(); close(); } };
        document.addEventListener("click", click, true); document.addEventListener("keydown", key, true);
        R.store.watch(ch => { if (ch.settings && pop) R.settings.load().then(() => { if (!on()) close(); else if (pop) R.theme.apply(pop); }); });
        return () => { close(); document.removeEventListener("click", click, true); document.removeEventListener("keydown", key, true); };
    }
    R.feature({ id: "joinPop", matches: () => true, start });
})();
