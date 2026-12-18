// Roblarx popup, drawn from core/schema.js: one tab per Roblox page with its tools (on/off right there), a page per
// tool for its settings, plus Look (themes) and Data (back up / restore + stats).
(async function () {
    const L = globalThis.RoblarxLogic, S = globalThis.RoblarxSchema, ART = globalThis.RoblarxArt;
    const store = {
        get: async k => (await chrome.storage.local.get(k))[k],
        set: (k, v) => chrome.storage.local.set({ [k]: v }),
    };
    const el = (tag, props = {}, ...kids) => {
        const e = document.createElement(tag);
        for (const [k, v] of Object.entries(props)) {
            if (k === "class") e.className = v;
            else if (k === "text") e.textContent = v;
            else if (k.startsWith("on")) e.addEventListener(k.slice(2).toLowerCase(), v);
            else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
        }
        for (const k of kids.flat()) if (k != null && k !== false) e.append(k);
        return e;
    };
    const art = name => document.importNode(new DOMParser().parseFromString(ART[name].replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"'), "image/svg+xml").documentElement, true);
    const page = document.getElementById("page");

    // ---------- Settings (saved ones over the defaults, so new settings never wipe old ones) ----------
    const defaults = globalThis.RoblarxDefaults();
    const saved = (await store.get("settings")) || {};
    const settings = {};
    for (const g of Object.keys(defaults)) settings[g] = { ...defaults[g], ...(saved[g] || {}) };
    for (const g of Object.keys(saved)) if (!settings[g]) settings[g] = saved[g]; // keep anything saved by other versions
    const save = () => store.set("settings", settings);
    const me = await store.get("me");

    // ---------- Look ----------
    const dark = () => matchMedia("(prefers-color-scheme: dark)").matches;
    function paint(e, id) {
        for (const c of [...e.classList]) if (c.startsWith("roblarx-theme-")) e.classList.remove(c);
        e.classList.add("roblarx-themed", `roblarx-theme-${id}`);
        e.dataset.rxMode = dark() ? "dark" : "light";
    }
    const showCustom = () => { const c = L.customTheme(settings.general); for (const [k, v] of Object.entries(c.vars)) document.documentElement.style.setProperty(k, v); return c; };
    showCustom();
    paint(document.body, settings.general.theme);

    // ---------- Pieces ----------
    let nextId = 0;
    const words = (label, hint) => [label, hint ? el("small", { text: hint }) : null];
    // The ⓘ next to a setting: hover or click it for what the setting does
    function infoButton(lines) {
        // Each point: a bold lead-in ("Speed:") and the rest; web addresses become links
        const linked = t => { const m = t.match(/github\.com\/[\w./-]+/); if (!m) return [t]; const [a, z] = t.split(m[0]); return [a, el("a", { href: `https://${m[0]}`, target: "_blank", rel: "noopener", text: m[0] }), z]; };
        const tip = el("div", { class: "tip", role: "tooltip", hidden: true }, lines.map(l => { const m = l.match(/^([^:]{2,24}[:?])\s+(.*)$/); return m ? el("p", {}, el("b", { text: m[1] }), " ", ...linked(m[2])) : el("p", {}, ...linked(l)); }));
        const b = el("button", { class: "info", type: "button", "aria-label": "What this does", "aria-expanded": "false" });
        let pinned = false, later = 0;
        const show = on => { clearTimeout(later); tip.hidden = !on; b.setAttribute("aria-expanded", String(on)); };
        // Hover opens it; it stays while the mouse is on the (i) or on the tip itself, and only closes after a short pause (no flicker)
        const leave = () => { if (!pinned) { clearTimeout(later); later = setTimeout(() => show(false), 180); } };
        b.addEventListener("pointerenter", () => show(true));
        b.addEventListener("pointerleave", leave);
        tip.addEventListener("pointerenter", () => clearTimeout(later));
        tip.addEventListener("pointerleave", leave);
        b.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); pinned = !pinned; show(pinned); });
        document.addEventListener("click", e => { if (pinned && !tip.contains(e.target)) { pinned = false; show(false); } });
        return el("span", { class: "infowrap" }, b, tip);
    }
    function toggle(group, key, label, after) {
        const box = el("input", { type: "checkbox", class: "switch", "aria-label": label, id: `s${++nextId}` });
        box.checked = !!settings[group][key];
        box.addEventListener("change", () => { settings[group][key] = box.checked; save(); after?.(); });
        return box;
    }
    const card = (...rows) => el("section", { class: "card" }, rows);
    const toolOf = id => S.tools.find(t => t.id === id);
    const isOn = t => (!t.toggle || settings[t.group][t.toggle]) && (!t.needs || isOn(toolOf(t.needs)));
    let asking = false; // Brave is being asked for a permission right now
    // The helper's row: no switch here (it's turned on in the Roblarx app, where you paste your login), just how it's doing
    async function helperRow(t) {
        const h = (await store.get("helper")) || {}, ago = x => { const m = Math.round((Date.now() - x) / 60_000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
        const state = !h.present ? ["Not set up", "off"] : !h.loggedIn ? ["Needs your login (Roblarx app)", "warn"] : h.paused ? ["Paused (from the tray)", "off"] : ["On" + (h.lastCheck ? ` · checked ${ago(h.lastCheck)}` : " · standing by while the browser is open"), "on"];
        return el("div", { class: "tool helper" },
            el("div", { class: "name" }, t.label, el("small", { text: t.hint }), el("small", { class: "warnline" }, "Needs your Roblox login: 100% encrypted, open source. Tap the ", el("button", { class: "info mini", type: "button", "aria-label": "What this does", onclick: e => { e.preventDefault(); e.stopPropagation(); e.currentTarget.closest(".tool").querySelector(".infowrap .info").click(); } }), " first.")),
            t.info ? infoButton(t.info) : null,
            el("span", { class: `state is-${state[1]}`, text: state[0] }));
    }
    function toolRow(t, redraw) {
        const box = t.toggle ? toggle(t.group, t.toggle, t.label, t.permission ? null : redraw) : null; // no redraw mid-question for these
        if (t.permission && box) { // this one needs Brave's OK: ask when it's switched on, give it back when it's switched off
            const keep = on => { box.checked = on; settings[t.group][t.toggle] = on; save(); };
            chrome.permissions.contains({ permissions: [t.permission] }).then(has => { if (!asking && has !== box.checked) keep(has); });
            box.addEventListener("change", async () => {
                asking = true;
                const want = box.checked, ok = want ? await chrome.permissions.request({ permissions: [t.permission] }).catch(() => false) : await chrome.permissions.remove({ permissions: [t.permission] }).catch(() => true);
                asking = false;
                keep(want && ok);
            });
        }
        const blocked = t.needs && !isOn(toolOf(t.needs));
        if (box) box.disabled = !!blocked;
        const opens = (t.settings && t.settings.length) || t.extra;
        const text = words(t.label, blocked ? `Turn on ${toolOf(t.needs).label} to use this` : t.hint);
        return el("div", { class: `tool ${isOn(t) ? "" : "off"}` },
            opens ? el("button", { class: "name", type: "button", onclick: () => go(t.id) }, text) : el("label", { class: "name", for: box ? box.id : null }, text),
            t.info ? infoButton(t.info) : null,
            opens ? el("button", { class: "more", type: "button", "aria-label": `${t.label} settings`, onclick: () => go(t.id) }) : null,
            box);
    }
    function settingRow(group, s) {
        let control;
        if (s.type === "select") {
            control = el("select", { "aria-label": s.label }, s.options.map(o => typeof o === "object" ? el("option", { value: o.value, text: o.label }) : el("option", { value: String(o), text: `Every ${o}${s.unit ? ` ${s.unit}` : ""}` })));
            control.value = String(settings[group][s.key]);
            control.addEventListener("change", () => { settings[group][s.key] = typeof s.default === "number" ? Number(control.value) : control.value; save(); });
        } else if (s.type === "action") { // a button that saves something once (e.g. Reset Home layout)
            control = el("button", { class: "btn small", type: "button", text: s.button, "aria-label": s.label, onclick: async () => { await chrome.storage.local.set(s.store); control.textContent = s.done; setTimeout(() => control.textContent = s.button, 1800); } });
        } else control = toggle(group, s.key, s.label);
        return el("div", { class: "set" }, el("label", { class: "name", for: control.id || null }, words(s.label, s.hint)), control);
    }
    const subTop = (title, extra) => el("div", { class: "top sub" }, el("button", { class: "back", type: "button", "aria-label": "Back", onclick: () => go("") }), el("h1", { text: title }), extra || null);

    // ---------- Tabs (it reopens on the last one you used) ----------
    const ui = (await store.get("ui")) || {};
    let tab = ui.tab === "data" ? "settings" : S.tabs.some(t => t.id === ui.tab) ? ui.tab : S.tabs[0].id; // "data" now lives at the bottom of Settings
    async function go(id) {
        const t = toolOf(id);
        if (t) page.replaceChildren(...(await toolPage(t)).filter(Boolean));
        else { if (S.tabs.some(x => x.id === id)) tab = id; store.set("ui", { ...ui, tab }); await mainPage(); }
        scrollTo(0, 0);
    }

    async function mainPage() {
        const find = el("input", { class: "find", type: "search", placeholder: "Find a tool or setting", "aria-label": "Find a tool or setting" });
        const bar = el("nav", { class: "tabs", "aria-label": "Sections" }, S.tabs.map(t => el("button", { class: `tab ${t.id === tab ? "on" : ""}`, type: "button", "data-tab": t.id, "aria-current": t.id === tab ? "page" : null, onclick: () => go(t.id) }, art(t.art), t.label)));
        const body = el("div");
        const draw = async () => {
            const q = find.value.trim().toLowerCase();
            const has = x => `${x.label} ${x.hint || ""}`.toLowerCase().includes(q);
            body.className = q ? "found" : "";
            if (!q) {
                const mine = S.tools.filter(t => t.tab === tab), tucked = mine.filter(t => t.status === "helper");
                // The helper is tucked away: closed every time, people open it on purpose to read about it
                const fold = tucked.length ? el("details", { class: "fold", open: !!ui.helperOpen }, el("summary", {}, el("span", { class: "fold-title" }, el("span", { text: "Helper program (optional)" }), el("small", { text: "For stats with the browser closed" }))), card(...await Promise.all(tucked.map(helperRow)))) : null;
                if (fold) fold.addEventListener("toggle", () => { ui.helperOpen = fold.open; store.set("ui", { ...ui, tab }); }); // open or closed: remembered
                const folded = fold ? [fold] : [];
                const parts = tab === "look" ? lookPart() : [card(...mine.filter(t => !tucked.includes(t)).map(t => toolRow(t, draw))), ...folded, ...(tab === "settings" ? [el("h2", { class: "section", text: "Your data" }), ...await dataPart()] : [])];
                if (!find.value.trim()) body.replaceChildren(...parts);
                return;
            }
            const hits = S.tools.flatMap(t => [...(has(t) ? [toolRow(t, draw)] : []), ...(t.settings || []).filter(has).map(s => settingRow(t.group, s))]);
            body.replaceChildren(...(hits.length ? [card(...hits)] : [el("p", { class: "empty", text: `Nothing called "${find.value.trim()}".` })]));
        };
        find.addEventListener("input", draw);
        await draw();
        page.replaceChildren(el("div", { class: "top" }, el("img", { src: "../icons/icon128.png", alt: "" }), el("h1", { text: "Roblarx" }), find), bar, body);
    }

    async function toolPage(t) {
        return [subTop(t.label, t.toggle ? toggle(t.group, t.toggle, t.label) : null), (t.settings || []).length ? card(...t.settings.map(s => settingRow(t.group, s))) : null, ...(t.extra === "order" ? await orderPart() : t.extra === "alertPeople" ? await alertPeoplePart() : [])];
    }

    function lookPart() {
        const g = settings.general, grid = el("div", { class: "looks" }), mine = el("div");
        const choose = id => {
            g.theme = id; save(); paint(document.body, id);
            grid.querySelectorAll(".look").forEach(x => { x.classList.toggle("on", x.dataset.id === id); x.setAttribute("aria-pressed", String(x.dataset.id === id)); });
            mine.replaceChildren(...(id === "custom" ? customPart() : []));
        };
        for (const t of S.themes) {
            const b = el("button", { type: "button", class: "look", "data-id": t.id, onclick: () => choose(t.id) }, t.name, el("span", {}, el("i"), el("i")));
            paint(b, t.id);
            b.style.setProperty("--pick", "var(--rx-accent)");
            b.classList.toggle("on", g.theme === t.id);
            b.setAttribute("aria-pressed", String(g.theme === t.id));
            grid.append(b);
        }
        if (g.theme === "custom") mine.append(...customPart());
        return [
            card(...circlesPart()),
            card(el("h2", { class: "lab" }, "Theme", el("small", { text: "Auto = Roblox as it is" })), grid, mine,
            el("p", { class: "say small", text: "Coloring the whole Roblox site: Website tab." })),
        ];
    }

    // The Custom theme: 4 colors, shown right away here and on open Roblox tabs while you pick
    function customPart() {
        const g = settings.general, note = el("small", { class: "fixed" });
        let t;
        const show = () => { note.textContent = showCustom().fixed ? "Text made easier to read on these colors" : ""; };
        show();
        return [el("div", { class: "swatches" }, S.customColors.map(c => {
            const pick = el("input", { type: "color", "aria-label": `${c.label} color` }), box = el("span", { class: "box" }, pick);
            pick.value = L.colorOr(g[c.key], c.default);
            box.style.background = pick.value;
            pick.addEventListener("input", () => { box.style.background = g[c.key] = pick.value; show(); clearTimeout(t); t = setTimeout(save, 120); });
            return el("label", { class: "swatch", title: `Pick the ${c.label.toLowerCase()} color` }, box, c.label);
        })), note];
    }

    // Your own color for the circle around each person, by status. Themes leave these alone.
    function circlesPart() {
        const g = settings.general;
        const items = S.statusColors.map(c => {
            const pick = el("input", { type: "color", "aria-label": `${c.label} color` });
            const face = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect x="15" y="12" width="18" height="17" rx="3.5" fill="#c9ccd3"/><path d="M9 48v-9a8 8 0 0 1 8-8h14a8 8 0 0 1 8 8v9z" fill="#8f949e"/><path d="M20 19v3M28 19v3" stroke="#272930" stroke-width="2.400" stroke-linecap="round"/></svg>', "image/svg+xml").documentElement;
            const item = el("label", { class: "circle", title: `Pick the ${c.label} color` }, el("span", { class: "ring" }, document.importNode(face, true), pick), c.label);
            const show = () => { pick.value = L.colorOr(g[c.key], c.default); item.style.setProperty("--c", pick.value); };
            pick.addEventListener("input", () => { item.style.setProperty("--c", pick.value); });
            pick.addEventListener("change", () => { g[c.key] = pick.value; save(); show(); });
            show();
            return { item, show };
        });
        const reset = el("button", { class: "pill", type: "button", text: "Reset", onclick: () => { for (const c of S.statusColors) g[c.key] = c.default; save(); items.forEach(i => i.show()); } });
        return [el("h2", { class: "lab" }, "Status circles", el("small", { text: "Click one to change it" }), reset), el("div", { class: "circles" }, items.map(i => i.item))];
    }

    // ---------- Your order + search to add ----------
    async function orderPart() {
        if (!me) return [card(el("p", { class: "empty", text: "Open roblox.com while signed in, then come back here." }))];
        const orderKey = `order:${me.id}`;
        const cache = (await store.get(`friends:${me.id}`)) || { list: [] };
        const heads = cache.heads || {};
        const byId = new Map(cache.list.map(f => [f.id, f]));
        let order = ((await store.get(orderKey)) || []).map(String);
        const who = f => [f.displayName || f.name, f.name && f.name !== f.displayName ? el("small", { text: `@${f.name}` }) : null];
        const face = f => heads[f.id] ? el("img", { src: heads[f.id], alt: "", draggable: "false" }) : el("span", { class: "blank", text: (f.displayName || f.name || "?").slice(0, 1).toUpperCase() });
        const list = el("div"), results = el("div");
        const add = el("input", { class: "find add", type: "search", placeholder: "Add someone to your order", "aria-label": "Add someone to your order" });
        const setOrder = o => { order = o; store.set(orderKey, o); drawList(); drawResults(); };

        let from = -1;
        function drawList() {
            if (!order.length) { list.replaceChildren(el("p", { class: "empty", text: "Nobody pinned yet. Add someone below, or drag people on the home page." })); return; }
            list.replaceChildren(...order.map((id, i) => {
                const f = byId.get(id) || { id, name: "", displayName: `User ${id}` };
                const row = el("div", { class: "person", draggable: "true" }, face(f), el("span", { class: "name" }, who(f)),
                    el("button", { class: "drop", type: "button", title: "Unpin", "aria-label": `Unpin ${f.displayName || f.name}`, text: "×", onclick: () => setOrder(L.unpin(order, id)) }));
                row.addEventListener("dragstart", () => { from = i; });
                row.addEventListener("dragover", e => { e.preventDefault(); row.classList.add("over"); });
                row.addEventListener("dragleave", () => row.classList.remove("over"));
                row.addEventListener("drop", e => {
                    e.preventDefault(); row.classList.remove("over");
                    if (from < 0 || from === i) return;
                    const o = order.slice(); const [moved] = o.splice(from, 1); o.splice(i, 0, moved); from = -1;
                    setOrder(o);
                });
                return row;
            }));
        }
        function drawResults() {
            if (!add.value.trim()) { results.replaceChildren(); return; }
            const hits = L.findPeople(cache.list, add.value).slice(0, 8);
            results.replaceChildren(...(hits.length ? hits.map(f => {
                const on = order.includes(f.id);
                return el("div", { class: "person" }, face(f), el("span", { class: "name" }, who(f)),
                    el("button", { type: "button", class: `pill ${on ? "on" : ""}`, text: on ? "Pinned" : "Pin", onclick: () => setOrder(on ? L.unpin(order, f.id) : L.pin(order, f.id)) }));
            }) : [el("p", { class: "empty", text: "No connection with that name." })]));
        }
        add.addEventListener("input", drawResults);
        drawList();
        return [card(el("h2", { class: "lab" }, "Your order", el("small", { text: "Drag to rearrange" })), list, add, results)];
    }

    // ---------- Notifications: the people you picked ----------
    async function alertPeoplePart() {
        if (!me) return [card(el("p", { class: "empty", text: "Open roblox.com while signed in, then come back here." }))];
        const key = `alerts:${me.id}`, cache = (await store.get(`friends:${me.id}`)) || { list: [] }, heads = cache.heads || {};
        const byId = new Map(cache.list.map(f => [f.id, f])), pinned = ((await store.get(`order:${me.id}`)) || []).map(String);
        let picked = ((await store.get(key)) || []).map(String);
        const who = f => [f.displayName || f.name, f.name && f.name !== f.displayName ? el("small", { text: `@${f.name}` }) : null];
        const face = f => heads[f.id] ? el("img", { src: heads[f.id], alt: "" }) : el("span", { class: "blank", text: (f.displayName || f.name || "?").slice(0, 1).toUpperCase() });
        const list = el("div"), results = el("div");
        const add = el("input", { class: "find add", type: "search", placeholder: "Add someone", "aria-label": "Add someone to get notified about" });
        const set = p => { picked = p; store.set(key, p); draw(); };
        const draw = () => {
            list.replaceChildren(...(picked.length ? picked.map(id => { const f = byId.get(id) || { id, displayName: `User ${id}` };
                return el("div", { class: "person" }, face(f), el("span", { class: "name" }, who(f)), el("button", { class: "drop", type: "button", title: "Remove", "aria-label": `Stop notifications about ${f.displayName || f.name}`, text: "×", onclick: () => set(picked.filter(x => x !== id)) })); })
                : [el("p", { class: "empty", text: "Nobody yet. Add people below." })]));
            const q = add.value.trim();
            results.replaceChildren(...(!q ? [] : (L.findPeople(cache.list, q).slice(0, 8).map(f => { const on = picked.includes(f.id);
                return el("div", { class: "person" }, face(f), el("span", { class: "name" }, who(f)), el("button", { type: "button", class: `pill ${on ? "on" : ""}`, text: on ? "Added" : "Add", onclick: () => set(on ? picked.filter(x => x !== f.id) : picked.concat(f.id)) })); }))));
        };
        add.addEventListener("input", draw);
        draw();
        const all = pinned.length ? el("button", { class: "pill", type: "button", text: "Add everyone I pinned", onclick: () => set([...new Set(picked.concat(pinned))]) }) : null;
        return [card(el("h2", { class: "lab" }, "People", el("small", { text: "Only these send notifications" }), all), list, add, results)];
    }

    // "Keep a second copy": on by default; off = Roblarx stops keeping it (and deletes it next time a Roblox page opens)
    function secondCopyBox() {
        const box = el("input", { type: "checkbox", id: "copybox" });
        box.checked = settings.general.secondCopy !== false;
        box.addEventListener("change", () => { settings.general.secondCopy = box.checked; save(); });
        return el("label", { class: "check", for: "copybox" }, box, el("span", {}, "Keep a second copy", el("small", { text: "Saved in this browser's storage for roblox.com, so your order and settings come back if Roblarx is removed and added again" })));
    }

    // ---------- Data: back up / restore + stats ----------
    async function dataPart() {
        const s = (await store.get("stats")) || {};
        const ago = t => { if (!t) return "Never"; const sec = Math.round((Date.now() - t) / 1000); return sec < 60 ? `${sec} s ago` : sec < 3600 ? `${Math.round(sec / 60)} min ago` : `${Math.round(sec / 3600)} h ago`; };
        const line = el("p", { class: "note", role: "status" });
        const note = t => { line.textContent = t; };
        const file = el("input", { type: "file", accept: ".json,application/json", hidden: true });
        const backup = el("button", { class: "btn main", type: "button", text: "Back up", onclick: async () => {
            const data = await chrome.storage.local.get(null);
            const blob = new Blob([JSON.stringify({ app: "Roblarx", dataVersion: 1, savedAt: new Date().toISOString(), data }, null, 2)], { type: "application/json" });
            el("a", { href: URL.createObjectURL(blob), download: `roblarx-backup-${new Date().toISOString().slice(0, 10)}.json` }).click();
            note("Backup saved to your Downloads.");
        } });
        const restore = el("button", { class: "btn", type: "button", text: "Restore", onclick: () => file.click() });
        file.addEventListener("change", async () => {
            try {
                const j = JSON.parse(await file.files[0].text());
                if (j.app !== "Roblarx" || !j.data || typeof j.data !== "object") throw new Error("that's not a Roblarx backup");
                await chrome.storage.local.set(j.data);
                note("Restored. Reopen this popup and refresh Roblox.");
            } catch (e) { note(`Couldn't restore: ${e.message}`); }
            file.value = "";
        });
        const stat = (k, v) => el("div", { class: "set" }, el("span", { class: "name", text: k }), el("span", { class: "val", text: v }));
        return [
            card(el("p", { class: "say", text: "Your order and settings stay through every update. A second copy comes back by itself if Roblarx is ever removed and added again." }), secondCopyBox(),
            el("div", { class: "two" }, backup, restore, file), line),
            card(stat("Live updates", String(s.live || 0)), stat("Backup checks", String(s.backup || 0)), stat("Last update", ago(s.last)), stat("In the background", ((await store.get("watch")) || {}).ok === false ? (await store.get("watch")).text : ago(((await store.get("watch")) || {}).at)), stat("Version", chrome.runtime.getManifest().version)),
        ];
    }

    go(location.hash.slice(1) === "data" ? "settings" : location.hash.slice(1) || tab);
})();
