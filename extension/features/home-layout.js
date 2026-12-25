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
        let layout = { order: [], hidden: [], playSize: 1 }, editing = false, list = null, stopped = false, timer = 0;
        const cfg = () => R.settings.of("friendPins");
        const on = () => (R.settings.all.general || {}).homeLayout !== false;

        // The box all Home sections live in (Friends, Recommended For You, Continue, ...)
        const findList = () => {
            const head = document.querySelector("#HomeContainer .home-sort-header-container, #HomeContainer .game-sort-carousel-wrapper");
            if (!head) return null;
            let n = head; while (n.parentElement && !n.parentElement.querySelector(":scope > .friend-carousel-container, :scope > .roblarx-row") && n.parentElement.id !== "HomeContainer") n = n.parentElement;
            return n.parentElement && n.parentElement.id !== "HomeContainer" ? n.parentElement : null;
        };
        // How big My Playtime is: 1 = normal. You drag its edge or corner while you customize the layout
        const sizeOf = v => Number.isFinite(v) ? Math.max(.1, Math.min(1.5, v)) : 1;
        const resize = () => { const v = String(on() ? sizeOf(layout.playSize) : 1), root = document.documentElement.style; if (root.getPropertyValue("--rx-play-size") !== v) root.setProperty("--rx-play-size", v); };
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
                if (s.matches("h1,.container-header,.rxplay,.rxplay-head") || s.querySelector(".rxplay-head") || s.classList.contains("roblarx-hide") || s.classList.contains("roblarx-holding") || s.hasAttribute("data-roblarx-ad") || s.classList.contains("roblarx-layoutbar") || s.classList.contains("roblarx-layouttop")) continue;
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
            resize();
            if (dragging) return; // Home loaded something more: handled when you let go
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
            sizer();
            updateList(secs, order);
        }
        const save = () => R.store.set(KEY, layout);
        const move = (key, to) => { // to = index in the shown order
            const order = arranged(sections()).filter(k => k !== key);
            order.splice(Math.max(0, Math.min(to, order.length)), 0, key);
            layout.order = order; save(); apply();
        };

        // ---------- Edit mode ----------
        function toolsFor(s, compact = false) {
            const key = s.key, grip = el("span", { class: "roblarx-secgrip", title: "Drag to move", "aria-hidden": "true" });

            const btn = (cls, text, label, go) => el("button", { type: "button", class: `roblarx-secbtn ${cls}`, text, "aria-label": label, onclick: e => { e.preventDefault(); e.stopPropagation(); go(); } });
            const tools = R.theme.apply(el("div", { class: compact ? "roblarx-orderitem" : "roblarx-sectools" }, grip, el("span", { class: "roblarx-secname" }),
                btn("", "↑", "Move up", () => { const o = arranged(sections()); move(key, o.indexOf(key) - 1); }),
                btn("", "↓", "Move down", () => { const o = arranged(sections()); move(key, o.indexOf(key) + 1); }),
                btn("roblarx-sechide", "Hide", "Hide or show", () => { layout.hidden = layout.hidden.includes(key) ? layout.hidden.filter(k => k !== key) : [...layout.hidden, key]; save(); apply(); })));
            if (compact) tools.lastElementChild.remove();
            tools.addEventListener("pointerdown", e => { if (!e.target.closest("button")) drag(e, key, compact); });
            return tools;
        }
        let dragging = false, cancelDrag = null, panel = null, listButton = null, topRow = null;
        const rows = () => [...panel.children].filter(n => n.dataset.key); // the List without its Reset button
        function drag(e, key, compact = false) {
            if (e.button !== 0 || dragging || !editing) return;
            const secs = sections(), order = arranged(secs), start = order.indexOf(key);
            if (start < 0 || order.length < 2) return;
            const host = compact ? panel : list;
            const nodes = compact ? new Map(rows().map(n => [n.dataset.key, n])) : new Map(secs.map(s => [s.key, s.node]));
            const item = nodes.get(key);
            if (!item || order.some(k => !nodes.has(k))) return;
            e.preventDefault();
            const initial = item.getBoundingClientRect(), offset = e.clientY - initial.top;
            const cursor = document.documentElement.style.cursor;
            const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
            const animations = new Map();
            const slot = R.theme.apply(el("div", { class: "roblarx-landing", "aria-hidden": "true" }));
            document.body.append(slot);
            let currentY = 0, y = e.clientY, last = performance.now(), frame, index = start, preview = order.slice();
            const rect = node => node.getBoundingClientRect();
            const translate = item.style.translate;
            dragging = true;
            cancelDrag = () => end(false);
            host.classList.add("roblarx-sorting");
            item.classList.add("roblarx-lifted");
            document.documentElement.style.cursor = "grabbing";

            // Keep Roblox's own row in its parent. CSS order reserves its new space.
            // Measure thresholds from the grab point, independent of sibling animations.
            function position() {
                const r = rect(item), top = r.top - currentY;
                const delta = y - offset - top, dir = Math.sign(delta);
                let dest = index, distance = 0;
                for (let i = index + dir; dir && i >= 0 && i < preview.length; i += dir) {
                    const n = nodes.get(preview[i]), style = getComputedStyle(n);
                    const span = n.offsetHeight + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0) + (parseFloat(getComputedStyle(host).rowGap) || 0);
                    if (Math.abs(delta) < distance + span / 2 + 4) break;
                    dest = i; distance += span;
                }
                let target = top;
                if (dest !== index) {
                    const before = new Map();
                    if (motion) for (const n of nodes.values()) if (n !== item) before.set(n, rect(n).top);
                    for (const a of animations.values()) a.cancel();
                    animations.clear();
                    preview.splice(index, 1); preview.splice(dest, 0, key); index = dest;
                    preview.forEach((k, i) => { nodes.get(k).style.order = String(i); });
                    item.style.translate = "none";
                    target = rect(item).top;
                    for (const [n, old] of before) {
                        const diff = old - rect(n).top;
                        if (Math.abs(diff) > 0.5) animations.set(n, n.animate([{ translate: "0 " + diff + "px" }, { translate: "0 0" }], { duration: 165, easing: "cubic-bezier(.2,.7,.2,1)" }));
                    }
                }
                const dy = y - offset - target;
                currentY = dy;
                item.style.translate = "0 " + dy + "px";
                Object.assign(slot.style, { left: r.left + "px", width: r.width + "px", height: r.height + "px", top: target + "px" });
                if (compact) {
                    const box = rect(host);
                    slot.style.clipPath = "inset(" + Math.max(0, box.top - target) + "px 0 " + Math.max(0, target + r.height - box.bottom) + "px 0)";
                }
            }
            function step(now) {
                if (!item.isConnected || !host.isConnected) return end(false);
                const bounds = compact ? rect(host) : { top: 0, bottom: innerHeight };
                const edge = compact ? 32 : 82;
                const near = Math.min(0, y - bounds.top - edge) + Math.max(0, y - bounds.bottom + edge);
                if (near) (compact ? host : window).scrollBy(0, Math.max(-1, Math.min(1, near / edge)) * Math.min(40, now - last) * (compact ? .55 : 1.2));
                last = now; position(); frame = requestAnimationFrame(step);
            }
            const moveAt = ev => { if (ev.pointerId === e.pointerId) y = ev.clientY; };
            const up = ev => { if (ev.pointerId === e.pointerId) { y = ev.clientY; position(); end(true); } };
            const stop = () => end(false), away = ev => { if (ev.target === window) end(false); };
            const keyed = ev => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopImmediatePropagation(); end(false); } };
            const events = [["pointermove", moveAt], ["pointerup", up], ["pointercancel", stop], ["blur", away], ["keydown", keyed], ["resize", stop]];
            function end(commit) {
                if (!dragging) return;
                cancelAnimationFrame(frame);
                for (const [name, fn] of events) removeEventListener(name, fn, true);
                for (const a of animations.values()) a.cancel();
                dragging = false; cancelDrag = null;
                slot.remove(); host.classList.remove("roblarx-sorting"); item.classList.remove("roblarx-lifted");
                item.style.translate = translate;
                document.documentElement.style.cursor = cursor;
                if (!commit) order.forEach((k, i) => { nodes.get(k).style.order = String(i); });
                if (commit && index !== start && item.isConnected) move(key, index); else apply();
            }
            for (const [name, fn] of events) addEventListener(name, fn, true);
            position(); frame = requestAnimationFrame(step);
        }
        function closeList() {
            if (panel) { panel.remove(); panel = null; }
            listButton?.setAttribute("aria-expanded", "false");
            removeEventListener("pointerdown", outside, true);
            removeEventListener("keydown", escapeList);
            removeEventListener("resize", locate);
            removeEventListener("scroll", locate, true);
        }
        function outside(e) {
            if (!dragging && !panel?.contains(e.target) && !listButton?.contains(e.target)) closeList();
        }
        function escapeList(e) {
            if (e.key === "Escape" && !dragging) { closeList(); listButton?.focus(); }
        }
        function locate() {
            if (!panel || !listButton) return;
            const b = listButton.getBoundingClientRect();
            const below = innerHeight - b.bottom - 16, above = b.top - 16;
            const up = below < 220 && above > below;
            panel.style.left = Math.max(8, Math.min(innerWidth - panel.offsetWidth - 8, b.left)) + "px";
            panel.style.top = up ? "auto" : Math.max(8, b.bottom + 8) + "px";
            panel.style.bottom = up ? Math.max(8, innerHeight - b.top + 8) + "px" : "auto";
            panel.style.maxHeight = Math.min(innerHeight - 16, Math.max(120, up ? above : below)) + "px";
        }
        function updateList(secs, order) {
            if (!panel) return;
            const items = new Map(rows().map(n => [n.dataset.key, n]));
            const byKey = new Map(secs.map(s => [s.key, s]));
            for (const [key, node] of items) if (!byKey.has(key)) node.remove();
            order.forEach((key, i) => {
                const s = byKey.get(key);
                let n = items.get(key);
                if (!n) {
                    n = toolsFor(s, true);
                    n.dataset.key = key;
                    panel.append(n);
                }
                n.style.order = String(i);
                const title = n.querySelector(".roblarx-secname");
                if (title.textContent !== s.title) title.textContent = s.title;
                n.classList.toggle("is-hidden-row", layout.hidden.includes(key));
                const arrows = n.querySelectorAll("button");
                arrows[0].disabled = i === 0; arrows[1].disabled = i === order.length - 1;
                if (panel.children[i] !== n) panel.insertBefore(n, panel.children[i] || null);
            });
            locate();
        }
        function toggleList() {
            if (panel) return closeList();
            panel = R.theme.apply(el("div", { class: "roblarx-orderlist", role: "group", "aria-label": "Home section order" },
                el("div", { class: "roblarx-orderend" }, el("button", { type: "button", class: "roblarx-secbtn", text: "Reset to default", onclick: reset }))));
            document.body.append(panel);
            listButton.setAttribute("aria-expanded", "true");
            const secs = sections(); updateList(secs, arranged(secs));
            addEventListener("pointerdown", outside, true);
            addEventListener("keydown", escapeList);
            addEventListener("resize", locate);
            addEventListener("scroll", locate, true);
        }
        function removeListButton() {
            closeList(); listButton?.remove(); listButton = null; topRow?.remove(); topRow = null;
        }
        let bar = null;
        // Back to default: Roblox's order, nothing hidden, My Playtime at its normal size
        function reset() { layout = { order: [], hidden: [], playSize: 1 }; save(); apply(); }
        // Drag the left edge, the bottom edge or the corner between them: My Playtime follows the mouse, everything in it together
        function sizer() {
            const box = document.querySelector(".rxplay"); if (!box) return;
            box.classList.toggle("roblarx-sizing", editing);
            const there = box.querySelector(":scope > .roblarx-sizer");
            if (!editing) return there?.remove();
            if (there) return;
            const nudge = e => { const d = { ArrowLeft: 1, ArrowDown: 1, ArrowRight: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); layout.playSize = sizeOf(sizeOf(layout.playSize) + d * .05); resize(); save(); };
            box.append(R.theme.apply(el("div", { class: "roblarx-sizer" }, el("i", { class: "is-left" }), el("i", { class: "is-bottom" }),
                el("button", { type: "button", class: "is-corner", title: "Drag to resize", "aria-label": "Resize My Playtime, arrow keys work too", onkeydown: nudge }))));
            box.lastElementChild.addEventListener("pointerdown", e => stretch(e, box));
        }
        function stretch(e, box) {
            if (e.button !== 0 || dragging || !editing) return;
            e.preventDefault();
            const r = box.getBoundingClientRect(), start = sizeOf(layout.playSize), side = e.target.className, root = document.documentElement.style, cursor = root.cursor;
            const title = box.classList.contains("rxplay-inline") ? document.querySelector("#HomeContainer h1") : null, words = document.createRange(); if (title) words.selectNodeContents(title);
            const most = Math.max(1, Math.min(1.5, start * (r.right - (title ? words.getBoundingClientRect().right + 32 : box.parentElement.getBoundingClientRect().left)) / r.width)); // bigger too, while there's room
            dragging = true; root.cursor = getComputedStyle(e.target).cursor;
            const moved = ev => {
                if (ev.pointerId !== e.pointerId) return;
                const w = r.width - (ev.clientX - e.clientX), h = r.height + (ev.clientY - e.clientY);
                const by = side === "is-left" ? w / r.width : side === "is-bottom" ? h / r.height : (w * r.width + h * r.height) / (r.width ** 2 + r.height ** 2);
                layout.playSize = Math.min(most, sizeOf(Math.round(start * by * 1000) / 1000)); resize();
            };
            const end = keep => {
                for (const [n, f] of events) removeEventListener(n, f, true);
                dragging = false; cancelDrag = null; root.cursor = cursor;
                if (keep) save(); else { layout.playSize = start; resize(); }
                apply();
            };
            const events = [["pointermove", moved], ["pointerup", ev => { if (ev.pointerId === e.pointerId) { moved(ev); end(true); } }], ["pointercancel", () => end(false)], ["blur", ev => { if (ev.target === window) end(false); }],
                ["keydown", ev => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopImmediatePropagation(); end(false); } }]];
            for (const [n, f] of events) addEventListener(n, f, true);
            cancelDrag = () => end(false);
        }
        function edit(go) {
            cancelDrag?.();
            editing = go;
            if (!go) removeListButton(); // the button on top goes with it, placeButton puts it back where it belongs
            if (go && !bar) {
                bar = R.theme.apply(el("div", { class: "roblarx-layoutbar" },
                    el("span", { class: "roblarx-layoutsay", text: "Drag the handles or use ↑ ↓" }),
                    el("button", { type: "button", class: "roblarx-btn", text: "Reset", onclick: reset }),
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
            if (!show) { removeListButton(); if (!editing) document.querySelectorAll(".roblarx-layoutbtn").forEach(b => b.remove()); return; }
            const b = [...document.querySelectorAll(".roblarx-layoutbtn")].find(x => !x.closest(".roblarx-holding")) || R.theme.apply(el("button", { type: "button", class: "roblarx-layoutbtn", text: "Customize layout", onclick: () => edit(!editing) }));
            const say = editing ? "Done" : "Customize layout"; if (b.textContent !== say) b.textContent = say;
            b.classList.toggle("is-on", editing);
            // While you arrange, List and Done stand on top of the layout, in no section; after that the button goes back
            if (editing) {
                const first = sections()[0]?.node; if (!first) return;
                if (!listButton) listButton = R.theme.apply(el("button", { type: "button", class: "roblarx-listbtn", text: "List", "aria-expanded": "false", onclick: toggleList }));
                if (!topRow) topRow = R.theme.apply(el("div", { class: "roblarx-layouttop" }));
                if (topRow.nextElementSibling !== first) first.before(topRow);
                if (topRow.firstElementChild !== listButton || topRow.lastElementChild !== b) topRow.replaceChildren(listButton, b);
                return;
            }
            const head = document.querySelector(".roblarx-row:not(.roblarx-holding) .roblarx-head"), find = head && head.querySelector(".roblarx-find");
            if (find && !find.hidden) { if (b.nextElementSibling !== find) find.before(b); }
            else if (head) { if (head.lastElementChild !== b) head.append(b); }
            else if (!b.isConnected) { const h = document.querySelector("#HomeContainer .rxplay") || document.querySelector("#HomeContainer h1"); if (h) h.after(b); }
        }

        R.store.get(KEY).then(v => { if (v && Array.isArray(v.order)) layout = { order: v.order, hidden: v.hidden || [], playSize: sizeOf(v.playSize) }; apply(); });
        const watcher = new MutationObserver(records => { if (records.every(r => R.isOurs(r.target))) return; if (!timer) timer = setTimeout(() => { timer = 0; apply(); }, 40); }); // our own pieces moving is no reason to look at all of Home again
        watcher.observe(document.body, { childList: true, subtree: true });
        R.store.watch(ch => {
            if (ch[KEY] && ch[KEY].newValue && !editing) { layout = ch[KEY].newValue; apply(); }
            if (ch.settings) R.settings.load().then(apply);
        });
        return () => { stopped = true; cancelDrag?.(); removeListButton(); watcher.disconnect(); clearTimeout(timer); if (bar) bar.remove(); document.querySelectorAll(".roblarx-layoutbtn, .roblarx-sectools, .roblarx-sizer").forEach(n => n.remove()); };
    }
})();
