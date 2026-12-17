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
    function toggle(group, key, label, after) {
        const box = el("input", { type: "checkbox", class: "switch", "aria-label": label, id: `s${++nextId}` });
        box.checked = !!settings[group][key];
        box.addEventListener("change", () => { settings[group][key] = box.checked; save(); after?.(); });
        return box;
    }
    const card = (...rows) => el("section", { class: "card" }, rows);
    const toolOf = id => S.tools.find(t => t.id === id);
    const isOn = t => settings[t.group][t.toggle] && (!t.needs || isOn(toolOf(t.needs)));
    function toolRow(t, redraw) {
        const box = toggle(t.group, t.toggle, t.label, redraw);
        const blocked = t.needs && !isOn(toolOf(t.needs));
        box.disabled = !!blocked;
        const opens = (t.settings && t.settings.length) || t.extra;
        const text = words(t.label, blocked ? `Turn on ${toolOf(t.needs).label} to use this` : t.hint);
        return el("div", { class: `tool ${isOn(t) ? "" : "off"}` },
            opens ? el("button", { class: "name", type: "button", onclick: () => go(t.id) }, text) : el("label", { class: "name", for: box.id }, text),
            opens ? el("button", { class: "more", type: "button", "aria-label": `${t.label} settings`, onclick: () => go(t.id) }) : null,
            box);
    }
    function settingRow(group, s) {
        let control;
        if (s.type === "select") {
            control = el("select", { "aria-label": s.label }, s.options.map(o => typeof o === "object" ? el("option", { value: o.value, text: o.label }) : el("option", { value: String(o), text: `Every ${o}${s.unit ? ` ${s.unit}` : ""}` })));
            control.value = String(settings[group][s.key]);
            control.addEventListener("change", () => { settings[group][s.key] = typeof s.default === "number" ? Number(control.value) : control.value; save(); });
        } else control = toggle(group, s.key, s.label);
        return el("div", { class: "set" }, el("label", { class: "name", for: control.id || null }, words(s.label, s.hint)), control);
    }
    const subTop = (title, extra) => el("div", { class: "top sub" }, el("button", { class: "back", type: "button", "aria-label": "Back", onclick: () => go("") }), el("h1", { text: title }), extra || null);

    // ---------- Tabs (it reopens on the last one you used) ----------
    const ui = (await store.get("ui")) || {};
    let tab = S.tabs.some(t => t.id === ui.tab) ? ui.tab : S.tabs[0].id;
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
                const parts = tab === "look" ? lookPart() : tab === "data" ? await dataPart() : [card(...S.tools.filter(t => t.tab === tab).map(t => toolRow(t, draw)))];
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
        return [subTop(t.label, t.toggle ? toggle(t.group, t.toggle, t.label) : null), (t.settings || []).length ? card(...t.settings.map(s => settingRow(t.group, s))) : null, ...(t.extra === "order" ? await orderPart() : [])];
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
        const site = toggle("general", "site", "Color the Roblox website too");
        return [
            card(...circlesPart()),
            card(el("h2", { class: "lab" }, "Theme", el("small", { text: "Auto = Roblox as it is" })), grid, mine,
            el("div", { class: "set" }, el("label", { class: "name", for: site.id }, words("Color the Roblox website too", "Off = only what Roblarx adds")), site)),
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
            card(el("p", { class: "say", text: "Your order and settings stay through every update. A second copy comes back by itself if Roblarx is ever removed and added again." }),
            el("div", { class: "two" }, backup, restore, file), line),
            card(stat("Live updates", String(s.live || 0)), stat("Backup checks", String(s.backup || 0)), stat("Last update", ago(s.last)), stat("In the background", ((await store.get("watch")) || {}).ok === false ? (await store.get("watch")).text : ago(((await store.get("watch")) || {}).at)), stat("Version", chrome.runtime.getManifest().version)),
        ];
    }

    go(location.hash.slice(1) || tab);
})();
