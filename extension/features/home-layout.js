// Roblarx - your own Home layout. "Customize layout" (next to Search connections) shows a handle, up/down and Hide on every
// Home section; drag them or use the buttons, then Done: Home looks like Roblox again, just in your order. Saved, and used
// every time Home opens. Roblox's own sections are never moved around in the page: Roblarx only tells the page which order
// to show them in, so nothing of Roblox's breaks. New sections Roblox adds later keep their spot next to their neighbors.
(function () {
    const R = globalThis.Roblarx, el = R.el;
    const KEY = "layout:home";
    const isHome = () => /^\/(home)?\/?$/i.test(location.pathname);

    R.feature({ id: "homeLayout", matches: isHome, start });

    function start() {
        let layout = { order: [], hidden: [] }, editing = false, list = null, stopped = false, timer = 0;
        const cfg = () => R.settings.of("friendPins");
        const on = () => (R.settings.all.general || {}).homeLayout !== false;

        // The box all Home sections live in (Friends, Recommended For You, Continue, ...)
        const findList = () => {
            const head = document.querySelector("#HomeContainer .home-sort-header-container, #HomeContainer .game-sort-carousel-wrapper");
            if (!head) return null;
            let n = head; while (n.parentElement && !n.parentElement.querySelector(":scope > .friend-carousel-container, :scope > .roblarx-row") && n.parentElement.id !== "HomeContainer") n = n.parentElement;
            return n.parentElement && n.parentElement.id !== "HomeContainer" ? n.parentElement : null;
        };
        const titleOf = s => {
            if (s.classList.contains("roblarx-row") || s.classList.contains("friend-carousel-container")) return "Friends";
            const head = s.querySelector(".home-sort-header-container, h2, h3"); // its title only, not the line under it
            const h = head && ([...head.querySelectorAll("h1, h2, h3, h4, span, a")].find(x => !x.querySelector("h1, h2, h3, h4, span, a") && x.textContent.trim()) || head);
            return h ? h.textContent.replace(/\(\d[\d,.]*\)/g, "").replace(/[^\p{L}\p{N}&' -]/gu, "").trim() : "";
        };
        // Sections with a name, skipping Roblox's own Friends row when Roblarx shows its own, and hidden ads
        const sections = () => {
            const seen = {}, out = [];
            for (const s of list.children) {
                if (s.classList.contains("roblarx-hide") || s.hasAttribute("data-roblarx-ad") || s.classList.contains("roblarx-layoutbar")) continue;
                const title = titleOf(s); if (!title) continue;
                const base = title.toLowerCase(); seen[base] = (seen[base] || 0) + 1;
                out.push({ node: s, title, key: seen[base] > 1 ? `${base}#${seen[base]}` : base });
            }
            return out;
        };
        // Your order, with any section you haven't placed yet kept right after its neighbor from Roblox's order
        const arranged = secs => {
            const keys = secs.map(s => s.key), out = layout.order.filter(k => keys.includes(k));
            keys.forEach((k, i) => {
                if (out.includes(k)) return;
                const before = keys.slice(0, i).reverse().find(p => out.includes(p));
                out.splice(before ? out.indexOf(before) + 1 : 0, 0, k);
            });
            return out;
        };

        function apply() {
            if (stopped) return;
            list = findList(); if (!list) return;
            const secs = sections(), order = arranged(secs), mine = on() && (layout.order.length || layout.hidden.length || editing);
            list.classList.toggle("roblarx-layout", !!mine);
            list.classList.toggle("roblarx-editing", editing);
            for (const s of secs) {
                s.node.style.order = mine ? String(order.indexOf(s.key)) : "";
                const hide = on() && layout.hidden.includes(s.key);
                s.node.toggleAttribute("data-roblarx-hidden", hide);
                s.node.classList.toggle("roblarx-sec", editing);
                let tools = s.node.querySelector(":scope > .roblarx-sectools");
                if (editing && !tools) s.node.append(tools = toolsFor(s));
                if (!editing && tools) tools.remove();
                if (tools) { tools.querySelector(".roblarx-sechide").textContent = hide ? "Show" : "Hide"; tools.querySelector(".roblarx-secname").textContent = s.title; }
            }
            placeButton();
        }
        const save = () => R.store.set(KEY, layout);
        const move = (key, to) => { // to = index in the shown order
            const order = arranged(sections()).filter(k => k !== key);
            order.splice(Math.max(0, Math.min(to, order.length)), 0, key);
            layout.order = order; save(); apply();
        };

        // ---------- Edit mode ----------
        function toolsFor(s) {
            const key = s.key, grip = el("span", { class: "roblarx-secgrip", title: "Drag to move", "aria-hidden": "true" });
            grip.addEventListener("pointerdown", e => drag(e, key));
            const btn = (cls, text, label, go) => el("button", { type: "button", class: `roblarx-secbtn ${cls}`, text, "aria-label": label, onclick: e => { e.preventDefault(); e.stopPropagation(); go(); } });
            return R.theme.apply(el("div", { class: "roblarx-sectools" }, grip, el("span", { class: "roblarx-secname" }),
                btn("", "↑", "Move up", () => { const o = arranged(sections()); move(key, o.indexOf(key) - 1); }),
                btn("", "↓", "Move down", () => { const o = arranged(sections()); move(key, o.indexOf(key) + 1); }),
                btn("roblarx-sechide", "Hide", "Hide or show", () => { layout.hidden = layout.hidden.includes(key) ? layout.hidden.filter(k => k !== key) : [...layout.hidden, key]; save(); apply(); })));
        }
        function drag(e, key) {
            e.preventDefault();
            const line = R.theme.apply(el("div", { class: "roblarx-dropline" })); document.body.append(line);
            const node = sections().find(s => s.key === key).node; node.classList.add("is-dragging");
            let to = null;
            const where = y => { // which gap the mouse is closest to
                const shown = arranged(sections()).map(k => sections().find(s => s.key === k)).filter(s => s && s.key !== key);
                let i = shown.findIndex(s => { const r = s.node.getBoundingClientRect(); return y < r.top + r.height / 2; });
                if (i < 0) i = shown.length;
                const ref = shown[i] ? shown[i].node.getBoundingClientRect() : shown[shown.length - 1].node.getBoundingClientRect(), r0 = list.getBoundingClientRect();
                Object.assign(line.style, { top: `${(shown[i] ? ref.top - 7 : ref.bottom + 5)}px`, left: `${r0.left}px`, width: `${r0.width}px` });
                return i;
            };
            const moveAt = ev => { to = where(ev.clientY); if (ev.clientY < 60) scrollBy(0, -14); else if (ev.clientY > innerHeight - 60) scrollBy(0, 14); };
            const up = () => { removeEventListener("pointermove", moveAt); removeEventListener("pointerup", up); line.remove(); node.classList.remove("is-dragging"); if (to !== null) move(key, to); };
            addEventListener("pointermove", moveAt); addEventListener("pointerup", up);
            moveAt(e);
        }
        let bar = null;
        function edit(go) {
            editing = go;
            if (go && !bar) {
                bar = R.theme.apply(el("div", { class: "roblarx-layoutbar" },
                    el("span", { class: "roblarx-layoutsay", text: "Drag the handles or use ↑ ↓ · saved for next time" }),
                    el("button", { type: "button", class: "roblarx-btn", text: "Reset", onclick: () => { layout = { order: [], hidden: [] }; save(); apply(); } }),
                    el("button", { type: "button", class: "roblarx-btn is-on", text: "Done", onclick: () => edit(false) })));
                document.body.append(bar);
            }
            if (!go && bar) { bar.remove(); bar = null; }
            apply();
        }
        // The button, next to Search connections (or by the Home title when Roblarx's Friends row is off)
        // The button: right next to Search connections; search turned off = at the end of the Friends row instead.
        // "Customize layout button" off = no button (your layout still applies).
        function placeButton() {
            const show = on() && (R.settings.all.general || {}).layoutButton !== false;
            if (!show) { if (!editing) document.querySelectorAll(".roblarx-layoutbtn").forEach(b => b.remove()); return; }
            const b = document.querySelector(".roblarx-layoutbtn") || R.theme.apply(el("button", { type: "button", class: "roblarx-layoutbtn", text: "Customize layout", onclick: () => edit(!editing) }));
            const head = document.querySelector(".roblarx-row .roblarx-head"), find = head && head.querySelector(".roblarx-find");
            if (find && !find.hidden) { if (b.nextElementSibling !== find) find.before(b); }
            else if (head) { if (head.lastElementChild !== b) head.append(b); }
            else if (!b.isConnected) { const h = document.querySelector("#HomeContainer h1"); if (h) h.after(b); }
        }

        R.store.get(KEY).then(v => { if (v && Array.isArray(v.order)) layout = { order: v.order, hidden: v.hidden || [] }; apply(); });
        const watcher = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(apply, 120); });
        watcher.observe(document.body, { childList: true, subtree: true });
        R.store.watch(ch => {
            if (ch[KEY] && ch[KEY].newValue && !editing) { layout = ch[KEY].newValue; apply(); }
            if (ch.settings) R.settings.load().then(apply);
        });
        return () => { stopped = true; watcher.disconnect(); clearTimeout(timer); if (bar) bar.remove(); document.querySelectorAll(".roblarx-layoutbtn, .roblarx-sectools").forEach(n => n.remove()); };
    }
})();
