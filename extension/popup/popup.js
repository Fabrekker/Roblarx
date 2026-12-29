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
    function infoButton(lines, also, more, small) {
        // Each point: a bold lead-in ("Speed:") and the rest; web addresses become links
        const linked = t => { const m = t.match(/github\.com\/[\w./-]+/); if (!m) return [t]; const [a, z] = t.split(m[0]); return [a, el("a", { href: `https://${m[0]}`, target: "_blank", rel: "noopener", text: m[0] }), z]; };
        const tip = el("div", { class: small ? "tip is-small" : "tip", role: "tooltip", hidden: true }, lines.map(l => { const m = l.match(/^([^:]{2,40}[:?])\s+(.*)$/); return m ? el("p", {}, el("b", { text: m[1] }), " ", ...linked(m[2])) : el("p", {}, ...linked(l)); }), more || null);
        const b = el("button", { class: small ? "info seginfo" : "info", type: "button", "aria-label": small ? lines[0] : "What this does", "aria-expanded": "false" });
        let pinned = false, later = 0;
        const show = on => {
            clearTimeout(later); if (on === !tip.hidden) return;
            if (on) { if (openInfo) openInfo(); openInfo = () => { pinned = false; show(false); }; } else openInfo = null;
            away = false; tip.hidden = !on; b.setAttribute("aria-expanded", String(on)); popOut(on ? tip : null, b);
        };
        // Hover opens it (after a blink, so passing by does nothing); it stays while the mouse is on the (i) or on the info itself
        // and closes a moment after you leave. A click keeps it open until you click anywhere else
        const on = x => {
            x.addEventListener("pointerenter", e => { if (!moved(e)) return; clearTimeout(later); if (tip.hidden) later = setTimeout(() => show(true), 110); });
            x.addEventListener("pointerleave", () => { if (tip.hidden) clearTimeout(later); });
            x.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); pinned = !pinned; show(pinned); });
        }, leave = () => { clearTimeout(later); if (!pinned) later = setTimeout(() => show(false), 420); };
        on(b); if (also) on(also);
        // Open: where the mouse really goes decides. (The window growing moves things under a mouse that stands still: that's not leaving)
        let away = false;
        document.addEventListener("pointermove", e => { if (tip.hidden || pinned || !moved(e)) return; const out = ![b, also, tip].some(x => x && x.contains(e.target)); if (out && !away) leave(); else if (!out) clearTimeout(later); away = out; });
        document.documentElement.addEventListener("pointerleave", e => { if (!tip.hidden && !pinned && moved(e)) { away = true; leave(); } });
        tip.addEventListener("click", e => e.stopPropagation());
        return el("span", { class: "infowrap" }, b);
    }
    // The info floats on top of everything, right under its (i) (above it when there's no room). The window itself never changes
    // size: making it wider flashes and shows an empty box
    let openInfo = null, mouseX = -1, mouseY = -1;
    const moved = e => e.screenX !== mouseX || e.screenY !== mouseY; // a real move, not the page moving under the mouse
    addEventListener("pointermove", e => { mouseX = e.screenX; mouseY = e.screenY; }); // (last in line, after everyone compared)
    document.addEventListener("click", () => { if (openInfo) openInfo(); });
    // A short message on hover, for something that does its own thing on a click
    function hoverTip(node, text) {
        const tip = el("div", { class: "tip is-small", role: "tooltip", text }); let wait = 0; const hide = () => { clearTimeout(wait); tip.remove(); };
        node.addEventListener("pointerenter", e => { if (moved(e)) { clearTimeout(wait); wait = setTimeout(() => { if (openInfo) openInfo(); popOut(tip, node); }, 200); } });
        node.addEventListener("pointerleave", hide); node.addEventListener("click", hide);
    }
    function popOut(tip, b) {
        for (const old of document.querySelectorAll("body > .tip")) if (old !== tip) old.remove();
        if (!tip) return;
        document.body.append(tip); const r = b.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, wide = document.documentElement.clientWidth, under = r.bottom + 9 + h <= innerHeight - 6;
        const left = Math.max(8, Math.min(r.left + r.width / 2 - (w > 200 ? w - 40 : 18), wide - w - 8));
        tip.style.left = left + "px"; tip.style.top = (under ? r.bottom + 9 : Math.max(6, r.top - h - 9)) + "px"; tip.classList.toggle("is-above", !under);
        tip.style.setProperty("--arrow", Math.max(8, Math.min(r.left + r.width / 2 - left - 5, w - 20)) + "px");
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
    // Texts like "5m ago" keep counting while the popup is open. read() gives [text, state]
    let living = [];
    const live = (node, read) => { living.push({ node, read, seen: false }); return node; };
    setInterval(async () => {
        living = living.filter(x => !x.seen || x.node.isConnected);
        for (const x of living) { x.seen = x.seen || x.node.isConnected; const [text, state] = await x.read(); if (x.node.textContent !== text) x.node.textContent = text; if (state && x.node.className !== `state is-${state}`) x.node.className = `state is-${state}`; }
    }, 5000);
    // The helper's row: no switch here (it's turned on in the Roblarx app, where you paste your login), just how it's doing
    async function helperRow(t) {
        const look = async () => {
            const h = (await store.get("helper")) || {}, ago = x => { const m = Math.round((Date.now() - x) / 60_000); return m < 1 ? "just now" : m < 60 ? `${m}m ago` : `${Math.round(m / 60)}h ago`; };
            return !h.present ? ["Not set up", "off"] : !h.loggedIn ? ["Needs your cookie (Roblarx app)", "warn"] : h.paused ? ["Paused (from the tray)", "off"] : ["On" + (h.lastCheck ? ` · checked ${ago(h.lastCheck)}` : " · standing by while the browser is open"), "on"];
        };
        const state = await look();
        const mini = el("button", { class: "info mini", type: "button", "aria-label": "What this does" });
        return el("div", { class: "tool helper" },
            el("div", { class: "name" }, t.label, el("small", { text: t.hint }), el("small", { class: "warnline" }, "Needs your Roblox cookie: 100% encrypted, open source. Tap the ", mini, " first.")),
            t.info ? infoButton(t.info, mini) : null,
            live(el("span", { class: `state is-${state[1]}`, text: state[0] }), look));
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
        // "Keep running" only works when the browser allows it, and a browser doesn't tell an extension whether it does: locked
        // until you say it's on (the info has a button that opens that setting)
        const asks = t.id === "tray" && !box.checked && !ui.trayOk; if (box) box.disabled = !!blocked || asks || (t.id === "tray" && helperOver);
        const unlock = t.id === "tray" ? el("div", { class: "tipbtns", hidden: !asks }, el("button", { class: "btn", type: "button", text: "Open that setting", onclick: () => chrome.tabs.create({ url: "chrome://settings/system" }) }),
            el("button", { class: "btn main", type: "button", text: "It's on, unlock", onclick: () => { ui.trayOk = true; store.set("ui", { ...ui, tab }); box.disabled = false; unlock.hidden = true; const h = box.closest(".tool").querySelector("small"); if (h) h.textContent = t.hint; if (openInfo) openInfo(); } })) : null;
        const opens = (t.settings && t.settings.length) || t.extra;
        const text = words(t.label, blocked ? `Turn on ${toolOf(t.needs).label} to use this` : asks ? "Locked: tap the i to see why" : t.hint);
        return el("div", { class: `tool ${isOn(t) ? "" : "off"}` },
            opens ? el("button", { class: "name", type: "button", onclick: () => go(t.id) }, text) : el("label", { class: "name", for: box ? box.id : null }, text),
            t.info ? infoButton(t.info, null, unlock) : null,
            opens ? el("button", { class: "more", type: "button", "aria-label": `${t.label} settings`, onclick: () => go(t.id) }) : null,
            box, t.id === "tray" ? el("div", { class: "cover", hidden: !helperOver, text: "Helper overriding this job for notifications" }) : null); // only for people who switched that on
    }
    // With the helper in charge of notifications, the browser's own switches for that do nothing: they're greyed out and say so.
    // What you had picked stays saved for when you hand it back
    let helperOver = false; const overNow = async () => { const h = (await store.get("helper")) || {}; return !!(h.present && h.notifies); };
    overNow().then(v => { helperOver = v; markOver(document); });
    function markOver(root) {
        for (const c of root.querySelectorAll(".cover")) { const box = c.parentElement.querySelector("input"); c.hidden = !helperOver; box.disabled = helperOver || (!box.checked && !ui.trayOk); }
        for (const n of root.querySelectorAll("[data-over]")) {
            const box = n.querySelector("input"), hint = n.querySelector("small"); if (n.dataset.hint === undefined) n.dataset.hint = hint ? hint.textContent : "";
            if (box) box.disabled = helperOver;
            if (hint) hint.textContent = helperOver ? "The helper does this" : n.dataset.hint;
        }
        return root;
    }
    function settingRow(group, s) {
        let control;
        if (s.type === "select") {
            control = el("select", { "aria-label": s.label }, s.options.map(o => typeof o === "object" ? el("option", { value: o.value, text: o.label }) : el("option", { value: String(o), text: `Every ${o}${s.unit === "s" ? "s" : s.unit ? ` ${s.unit}` : ""}` })));
            control.value = String(settings[group][s.key]); if (control.selectedIndex < 0) control.value = String(s.default); // a choice that is gone, like Worst Ping
            control.addEventListener("change", () => { settings[group][s.key] = typeof s.default === "number" ? Number(control.value) : control.value; save(); });
        } else if (s.type === "number") { // a number you type (e.g. days; 0 can mean "forever")
            control = el("span", { class: "numbox" }, el("input", { type: "number", min: s.min ?? 0, max: s.max ?? 9999, value: settings[group][s.key] ?? s.default, "aria-label": s.label, onchange: e => { const v = Math.max(s.min ?? 0, Math.min(s.max ?? 9999, Math.round(Number(e.target.value) || 0))); e.target.value = v; settings[group][s.key] = v; save(); const row = e.target.closest(".set"), hint = row && row.querySelector(".hint, small"); if (hint) saidSaved(hint, s.unit === "days" ? savedDays(v) : "✓ Saved"); } }), s.unit ? el("span", { text: s.unit }) : null);
        } else if (s.type === "action") { // a button that saves something once (e.g. Reset Home layout)
            control = el("button", { class: "btn small", type: "button", text: s.button, "aria-label": s.label, onclick: async () => { await chrome.storage.local.set(s.store); control.textContent = s.done; setTimeout(() => control.textContent = s.button, 1800); } });
        } else control = toggle(group, s.key, s.label);
        const row = el("div", { class: "set", "data-over": group === "alerts" && s.key === "windows" ? "windows" : null }, el("label", { class: "name", for: control.id || null }, words(s.label, s.hint)), control);
        if (row.dataset.over) setTimeout(() => markOver(row.parentElement || row));
        return row;
    }
    const subTop = (title, extra, info) => el("div", { class: "top sub" }, el("button", { class: "back", type: "button", "aria-label": "Back", onclick: () => go("") }), el("h1", { text: title }), info ? infoButton(info) : null, extra || null);

    // "It went through": the small text next to a box turns into a green "Saved" for a few seconds, then back
    const savedTimers = new WeakMap();
    function saidSaved(note, text) {
        if (note.dataset.was === undefined) note.dataset.was = note.textContent;
        note.textContent = text; note.classList.add("is-saved"); note.setAttribute("role", "status");
        clearTimeout(savedTimers.get(note)); savedTimers.set(note, setTimeout(() => { note.textContent = note.dataset.was; note.classList.remove("is-saved"); }, 4000));
    }
    const savedDays = n => (n ? `✓ Saved: ${n} ${n === 1 ? "day" : "days"}` : "✓ Saved: no day limit");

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
            const has = x => `${x.full || x.label} ${x.hint || ""} ${x.also || ""}`.toLowerCase().includes(q);
            body.className = q ? "found" : "";
            if (!q) {
                const mine = S.tools.filter(t => t.tab === tab), tucked = mine.filter(t => t.status === "helper");
                // The helper is tucked away: closed every time, people open it on purpose to read about it
                const fold = tucked.length ? el("details", { class: "fold", open: !!ui.helperOpen }, el("summary", {}, el("span", { class: "fold-title" }, el("span", { text: "Helper program (optional)" }), el("small", { text: "For stats with the browser closed" }))), card(...await Promise.all(tucked.map(helperRow)))) : null;
                if (fold) fold.addEventListener("toggle", () => { ui.helperOpen = fold.open; store.set("ui", { ...ui, tab }); }); // open or closed: remembered
                const folded = fold ? [fold] : [];
                const parts = tab === "look" ? lookPart() : [card(...mine.filter(t => !tucked.includes(t) && t.id !== "notes").map(t => toolRow(t, draw))), ...folded, ...(tab === "settings" ? await dataPart() : [])];
                if (!find.value.trim()) body.replaceChildren(...parts);
                return;
            }
            const hits = S.tools.flatMap(t => [...(has(t) ? [toolRow(t, draw)] : []), ...(t.settings || []).filter(has).map(s => settingRow(t.group, s.full ? { ...s, label: s.full } : s))]);
            body.replaceChildren(...(hits.length ? [card(...hits)] : [el("p", { class: "empty", text: `Nothing called "${find.value.trim()}".` })]));
        };
        find.addEventListener("input", draw);
        await draw();
        page.replaceChildren(el("div", { class: "top" }, el("img", { src: "../icons/icon128.png", alt: "" }), el("h1", { text: "Roblarx" }), find), bar, body);
    }

    async function toolPage(t) {
        return [subTop(t.label, t.toggle ? toggle(t.group, t.toggle, t.label) : null, t.id === "activity" || t.id === "playHome" ? t.info : null), (t.settings || []).some(s => !s.own) ? card(...t.settings.filter(s => !s.own).map(s => settingRow(t.group, s))) : null, ...(t.extra === "order" ? await orderPart() : t.extra === "alertPeople" ? await alertPeoplePart() : t.extra === "activity" ? await activityPart() : t.extra === "notes" ? await notesPart() : t.extra === "recap" ? await recapPart() : t.extra === "playtime" ? await playPart(t) : [])];
    }

    // My Playtime's page: RoPro Transfer. One press does it all: it opens your Roblox Home, and the window there shows every step
    async function playPart(t) {
        const last = await store.get("roproLast"), hint = "Copies your RoPro hours into Roblarx's Playtime", ago = last && L.dayText(last.at, Date.now(), true) + ", " + L.clockText(last.at);
        const said = last ? el("small", { role: "status" }, `Last: ${last.count === 1 ? "1 game" : last.count + " games"} / `, el("span", { class: "when", text: ago })) : el("small", { role: "status", text: hint });
        const press = el("button", { class: "btn main", type: "button", text: "Transfer", "aria-label": "Transfer from RoPro", onclick: async () => {
            press.disabled = true; press.textContent = "Starting"; said.textContent = "Opening your Roblox Home"; steps.firstChild.className = "is-now";
            const [here] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
            const there = here && /^https:\/\/www\.roblox\.com\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?home/i.test(here.url || "") && await Promise.race([chrome.tabs.sendMessage(here.id, { type: "ropro" }).catch(() => null), new Promise(r => setTimeout(r, 1500, null))]);
            if (!there || !there.open) { await store.set("roproGo", Date.now()); await chrome.tabs.create({ url: "https://www.roblox.com/home#roblarx-ropro" }); }
            window.close(); // the steps go on in the window on your Home
        } });
        const steps = el("ol", { class: "steps" }, ["Opens your Roblox Home", "Finds RoPro's playtime and reads your hours", "Shows them, so you can check", "Adds them when you press Transfer"].map(text => el("li", { text })));
        return [el("h2", { class: "section", text: "RoPro" }), card(el("div", { class: "set transfer" }, el("span", { class: "name" }, "RoPro Transfer", said), infoButton(t.transfer), press), el("div", { class: "will" }, el("b", { text: "What happens when you press it" }), steps))];
    }
    // Recap Moments: every yearly recap so far. Watch plays it on the Roblox tab you're on, else on a new Home
    async function recapPart() {
        const Y = globalThis.RoblarxYear, me = await store.get("me"), id = me && me.id, all = await chrome.storage.local.get(null), list = id ? Y.moments(all, id, Date.now()) : [];
        const clean = n => String(n || "").replace(/[\[(【{][^\])】}]*[\])】}]/g, " ").replace(/\s+/g, " ").trim() || "Roblox game";
        const watch = async year => {
            const [t] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
            const here = t && /^https:\/\/www\.roblox\.com\//.test(t.url || "") && await Promise.race([chrome.tabs.sendMessage(t.id, { type: "recap", year }).catch(() => null), new Promise(r => setTimeout(r, 1500, null))]);
            if (!here || !here.open) await chrome.tabs.create({ url: "https://www.roblox.com/home#roblarx-recap-" + year });
            window.close();
        };
        const about = card(el("p", { class: "say", text: "At the end of every year, a recap shows up on your Roblox Home: the games you played the most, your hours, your biggest month, longest session and more. Every year stays here, so you can watch it again." }));
        if (!list.length) return [about, card(el("p", { class: "say", text: Y.showing(Date.now()) ? "Nothing here yet. Your recap shows up on Home once you've played for an hour." : `Nothing here yet. Your first recap comes on December 10, ${new Date().getFullYear()}.` }))];
        return [about, card(...list.map(d => {
            const num = el("span", { class: "moment-year", role: "img", "aria-label": String(d.year) }); num.innerHTML = globalThis.RoblarxYearArt.year(String(d.year)); // our own drawing, only numbers go in
            return el("div", { class: "set moment" }, num, el("span", { class: "moment-what" }, el("b", { text: `${Math.floor(d.total / 3600).toLocaleString("en-US")}h played` }), el("small", { text: clean(d.names[d.games[0].id]) })), el("button", { class: "btn main", type: "button", text: "Watch", "aria-label": `Watch your ${d.year} recap`, onclick: () => watch(d.year) }));
        }))];
    }

    // Patch notes: core/patch-notes.json, the same list the launcher shows. Newest first, the last 4
    async function notesPart() {
        const list = await (await fetch("../core/patch-notes.json")).json(), day = d => new Date(`${d}T12:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
        return list.slice(0, 4).map(n => card(el("div", { class: "note" }, el("div", { class: "notehead" }, el("b", { text: n.v }), el("small", { text: [n.app ? `Launcher ${n.app}` : "", day(n.date)].filter(Boolean).join(" · ") })),
            el("ul", {}, ...n.added.map(t => el("li", { text: t })), ...n.fixed.map(t => el("li", {}, el("b", { text: "Fixed: " }), t))))));
    }

    // A game's details from Roblox (picture, creator, playing, likes): public lookups only, cached while the popup is open
    const gameCache = new Map();
    function gameInfo(k) {
        if (!k) return Promise.resolve(null);
        if (!gameCache.has(k)) gameCache.set(k, (async () => {
            const get = async url => { if (L.isAllowedRequest && !L.isAllowedRequest(url, "GET")) return null; const r = await fetch(url); return r.ok ? r.json() : null; };
            const [d, t] = await Promise.all([get(`https://games.roblox.com/v1/games?universeIds=${k}`), get(`https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${k}&countPerUniverse=1&defaults=true&size=384x216&format=Png&isCircular=false`).catch(() => null)]);
            const g = ((d && d.data) || [])[0]; if (!g) return null;
            const about = (g.description || "").replace(/\s+/g, " ").trim();
            return { name: g.name, about: about.length > 120 ? about.slice(0, 117).replace(/\s+\S*$/, "") + "..." : about, image: (((((t && t.data) || [])[0] || {}).thumbnails || [])[0] || {}).imageUrl || "" };
        })().catch(() => null));
        return gameCache.get(k);
    }
    // Activity log: like the helper's, smaller. Newest first, a header per day (with the date), 24h / 3 days / Week
    async function activityPart() {
        const me = await store.get("me"), id = me && me.id;
        const all = (id && (await store.get(`activity:${id}`))) || [], cache = (id && (await store.get(`friends:${id}`))) || { list: [] };
        const names = new Map(cache.list.map(f => [String(f.id), f.displayName || f.name || "Someone"]));
        const ui2 = (await store.get("ui")) || {}; let everyone = ui2.activityEveryone === true;
        if (ui2.activityGamesOnly !== undefined) { if (ui2.activityGamesOnly === true) { settings.alerts.online = false; save(); } delete ui2.activityGamesOnly; store.set("ui", { ...ui2, tab }); } // it used to hide lines here
        const saveUi = () => store.set("ui", { ...ui2, tab, activityEveryone: everyone });
        const belled = new Set(((id && (await store.get(`alerts:${id}`))) || []).map(String));
        // The log can hold thousands of entries. To stay fast: everything that needs the whole log is worked out once, only the
        // rows you can see (and a bit more as you scroll) are made, and there's one hover card that's filled when it opens.
        let sorted = [], nextAt = new Map();
        const take = rows => { sorted = L.logLines(rows).slice().sort((a, b) => b.t - a.t); nextAt = new Map(); const later = {}; for (const e of sorted) { nextAt.set(e, later[e.id] || 0); later[e.id] = e.t; } }; // when each entry's person did their next thing
        take(all);
        let playing = (id && (await store.get(`play:${id}`))) || {};
        // AFKers: a tab under the log with who's AFK right now and a clock that runs. Follows Bell / Everyone. Opens and closes (remembered), Hide on the tab = not there
        const afkList = el("div", { class: "afklist" }), afkCount = el("span", { class: "afkcount" }), afkHide = el("button", { class: "afkhide", type: "button", text: "Hide", "aria-label": "Hide AFKers", onclick: e => { e.preventDefault(); e.stopPropagation(); showAfk(false); } }), afkBack = el("button", { class: "afkback", type: "button", text: "Show AFKers", onclick: () => showAfk(true) });
        const tracker = el("details", { class: "card afkfold", open: ui2.afkOpen !== false }, el("summary", {}, el("span", { text: "AFKers" }), afkCount, afkHide), afkList), showAfk = on => { settings.general.afkers = on; save(); size(); };
        tracker.addEventListener("toggle", () => { const open = tracker.open; if ((ui2.afkOpen !== false) !== open) { ui2.afkOpen = open; saveUi(); } size(); });
        const size = () => { const shows = settings.general.afkers !== false; tracker.hidden = !shows; afkBack.hidden = shows; list.classList.toggle("has-tab", shows && !tracker.open); list.classList.toggle("is-shorter", shows && tracker.open); };
        const drawAfk = () => { const now = Date.now(), who = L.afkNow(playing, everyone ? [...names.keys()] : [...belled], now); size(); afkCount.textContent = String(who.length); afkCount.classList.toggle("is-some", who.length > 0); afkList.replaceChildren(...(who.length ? [] : [el("div", { class: "afkrow" }, el("span", { text: "Nobody's AFK right now" }))]), ...who.map(a => el("div", { class: "afkrow is-who" }, el("b", { text: names.get(a.id) || "Someone" }), el("div", { class: "afkwhere", title: [a.game, a.sub].filter(Boolean).join(" · ") }, el("span", { text: a.game }), a.sub ? el("em", { text: a.sub }) : null), el("time", { "data-t": a.t, "data-exact": a.exact ? "1" : "", title: a.exact ? "AFK since " + clock.format(new Date(a.t)) : "AFK for at least this long", text: L.ticking(now - a.t, a.exact) })))); };
        const beat = setInterval(() => { if (!list.isConnected && started) return clearInterval(beat); started = started || list.isConnected; for (const t of afkList.querySelectorAll("time")) t.textContent = L.ticking(Date.now() - t.dataset.t, t.dataset.exact); for (const h of list.querySelectorAll(".actday")) { const text = dayName(new Date(+h.dataset.t)); if (h.textContent !== text) h.textContent = text; } }, 1000); let started = false;
        const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }), weekday = new Intl.DateTimeFormat("en-US", { weekday: "long" }), monthDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
        const list = el("div", { class: "actlist" }), tip = el("div", { class: "acttip", role: "tooltip", hidden: true }), STEP = 60;
        let items = [], made = 0, day = "", open = null, over = new WeakMap();
        const dayName = d => { const gap = L.dayGap(d.getTime(), Date.now()); return `${gap <= 0 ? "Today" : gap === 1 ? "Yesterday" : weekday.format(d)}, ${monthDay.format(d)}`; }; // changes by itself at 12 AM
        const row = e => {
            const d = new Date(e.t), name = names.get(e.id) || "Someone", withName = e.with ? names.get(e.with) || "" : "", text = L.activityText(e, name, withName), time = clock.format(d), sub = L.subText(e);
            let words = [text.slice(name.length)];
            if (e.kind === "game" && e.game && text.endsWith(e.game)) { // the game: hover for details, click to open its page
                const link = e.pl ? `https://www.roblox.com/games/${e.pl}` : "", g = el(link ? "a" : "span", { class: "actgame", ...(link ? { href: link, target: "_blank", rel: "noopener" } : {}) }, e.game);
                over.set(g, { e, time, withName, sub });
                words = [text.slice(name.length, text.length - e.game.length), g];
            }
            return el("div", { class: "actrow" }, el("span", { class: "acttime", text: time }), el("span", {}, el("b", { text: name }), ...words, sub ? el("small", { class: "actsubplace", text: sub }) : null), e.bell ? el("span", { class: "actbell", "aria-label": "notified", text: "🔔" }) : null);
        };
        const more = () => {
            const rows = [];
            for (const e of items.slice(made, made += STEP)) {
                const d = new Date(e.t), key = d.toDateString();
                if (key !== day) { day = key; rows.push(el("div", { class: "actday", "data-t": e.t, text: dayName(d) })); }
                rows.push(row(e));
            }
            list.append(...rows);
        };
        const fill = () => {
            const days = settings.general.keepDays ?? 3, from = days > 0 ? Date.now() - days * 86_400_000 : 0; // 0 = indefinite
            drawAfk(); shut(); made = 0; day = ""; over = new WeakMap(); list.scrollTop = 0; list.replaceChildren();
            items = sorted.filter(e => e.t >= from && (everyone || belled.has(String(e.id)))); // newest first; your bell people unless "Everyone"
            list.classList.toggle("is-empty", !items.length);
            if (!items.length) {
                const bell = everyone || belled.size; // only a line that helps: the log itself is for activity
                return list.append(el("b", { text: !bell ? "Nobody has the bell yet" : "No activity yet" }), bell ? "" : el("span", { text: "Put the bell on a friend, or pick Everyone" }));
            }
            more();
        };
        // The hover card floats above the list (never cut off): below the game's name, or above it near the bottom
        const place = () => {
            if (!open || !open.isConnected) return shut();
            const r = open.getClientRects()[0] || open.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, W = document.documentElement.clientWidth;
            tip.style.left = `${Math.max(8, Math.min(r.left, W - w - 8))}px`; tip.style.top = `${r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4}px`;
        };
        const shut = () => { open = null; tip.hidden = true; };
        const show = g => {
            const o = over.get(g); if (!o || open === g) return;
            open = g;
            const { e, time, withName, sub } = o, info = L.activityDetails(e, nextAt.get(e), Date.now()), pic = el("span", { class: "actpic" }), about = el("span", { class: "actroblox" });
            tip.replaceChildren(...[pic, el("b", { text: e.game }), sub ? el("span", { class: "actsubplace", text: sub }) : null, about, el("span", { text: info.played }), el("span", { text: `Started ${time}` }), withName ? el("span", { text: `With ${withName}` }) : null, info.link ? el("span", { class: "actlink", text: "Click to open the game page" }) : null].filter(Boolean));
            tip.hidden = false; place();
            if (e.k) gameInfo(e.k).then(x => {
                if (!x || open !== g) return;
                about.textContent = x.about;
                if (x.image) { const img = el("img", { alt: "" }); img.addEventListener("load", place); img.src = x.image; pic.replaceChildren(img); } // it got taller: keep it inside the popup
                place();
            });
        };
        list.addEventListener("mouseover", ev => { const g = ev.target.closest(".actgame"); if (g) show(g); else shut(); });
        list.addEventListener("focusin", ev => { const g = ev.target.closest(".actgame"); if (g) show(g); });
        document.addEventListener("pointerdown", ev => { if (open && !open.contains(ev.target)) shut(); }, true); // a click anywhere else closes it
        list.addEventListener("focusout", shut); list.addEventListener("mouseleave", shut);
        list.addEventListener("scroll", () => { shut(); if (made < items.length && list.scrollTop + list.clientHeight > list.scrollHeight - 300) more(); }, { passive: true });
        // "Delete stats after N days", the same setting as in the helper
        const note = el("small", { text: "0 = no day limit" });
        const keep = el("div", { class: "actdays" }, el("label", { for: "keepdays", text: "Delete stats after" }), infoButton(["What it does: friends' log lines and play sessions older than this get deleted.", "Why: browsers only give an extension so much space, so old stats make room for new ones."]), el("span", { class: "numbox" }, el("input", { id: "keepdays", type: "number", min: 0, max: 3650, value: settings.general.keepDays ?? 3, "aria-label": "Delete stats after this many days / 0 = indefinite", onchange: async e => {
            const days = Math.max(0, Math.min(3650, Math.round(Number(e.target.value) || 0))); e.target.value = days; settings.general.keepDays = days; save(); fill(); saidSaved(note, savedDays(days));
            if (id && days) { const cut = Date.now() - days * 86_400_000, now = (await store.get(`activity:${id}`)) || []; if (now.some(x => x.t < cut)) await store.set(`activity:${id}`, now.filter(x => x.t >= cut)); }
        } }), el("span", { text: "days" })), note);
        // "Log size": how much of it to keep, in % of what a browser can hold
        const lines = p => `${L.logMax(p).toLocaleString("en-US")} lines`, much = el("small"), full = n => { const text = `${n.toLocaleString("en-US")} / ${lines(settings.general.logShare)}`; much.dataset.was = text; if (!much.classList.contains("is-saved")) much.textContent = text; };
        const sizeRow = el("div", { class: "actdays" }, el("label", { for: "logsize", text: "Log size" }), infoButton(["What it does: how much the log can hold. 100% = 20,000 lines, 1% = 200.", "Why: browsers limit how much an extension can store. When it's full, the oldest lines go first."]), el("span", { class: "numbox" }, el("input", { id: "logsize", type: "number", min: 1, max: 100, value: settings.general.logShare ?? 100, "aria-label": "Log size in percent / 100 = 20,000 lines, 1 = 200 lines", onchange: async e => {
            const p = Math.max(1, Math.min(100, Math.round(Number(e.target.value) || 1))); e.target.value = p; settings.general.logShare = p; save(); saidSaved(much, `✓ Saved: ${lines(p)}`);
            const now = (id && (await store.get(`activity:${id}`))) || [], kept = L.trimLog(now, L.logMax(p)); if (kept.length < now.length) await store.set(`activity:${id}`, kept); full(kept.length); fill();
        } }), el("span", { text: "%" })), much);
        full(all.length); live(el("i"), async () => { if (much.isConnected) full(((id && (await store.get(`activity:${id}`))) || []).length); return [""]; });
        for (const x of [keep, sizeRow]) x.addEventListener("keydown", e => { if (e.key === "Enter") e.target.blur(); });
        const who = el("div", { class: "seg" }, [[false, "🔔 Bell"], [true, "Everyone"]].map(([all2, label]) => {
            const b = el("button", { type: "button", class: all2 === everyone ? "on" : "", text: label, onclick: () => { everyone = all2; saveUi(); who.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); fill(); } });
            return b;
        }));
        // "Games only": no notification for someone who is just online. The log shows everything
        const games = el("label", { class: "actgames" }, el("input", { type: "checkbox", checked: settings.alerts.online === false, onchange: e => { settings.alerts.online = !e.target.checked; save(); } }), "Games only"); // the same as "Comes online" off in Settings > Notifications
        hoverTip(games, "No notification when a friend is just online. The log still shows it.");
        fill();
        chrome.storage.onChanged.addListener((ch, area) => { if (area !== "local" || !list.isConnected) return; const pl = ch[`play:${id}`]; if (pl) { playing = pl.newValue || {}; drawAfk(); } const c = ch[`activity:${id}`]; if (!c) return; const at = list.scrollTop; take(c.newValue || []); if (at < 40) fill(); }); // new entries show up while you look
        return [el("div", { class: "acthead" }, who, games), card(list), tracker, afkBack, card(keep, sizeRow), tip];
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
            card(el("h2", { class: "lab" }, "Theme", el("small", { text: "Auto = Roblox as it is" })), grid, mine),
            card(...S.tools.filter(t => t.tab === "look").map(t => toolRow(t))),
        ];
    }

    // While you pick a color: straight to the open Roblox tabs, once per frame, without saving each step (that stuttered)
    let lookTabs = null, lookDue = 0;
    function lookNow() {
        if (lookDue) return; lookDue = requestAnimationFrame(async () => {
            lookDue = 0; if (!chrome.tabs || !chrome.tabs.query) return;
            lookTabs = lookTabs || chrome.tabs.query({ url: "https://www.roblox.com/*", discarded: false }).catch(() => []);
            const g = settings.general, look = { theme: g.theme, site: g.site }; for (const c of [...S.customColors, ...S.statusColors]) look[c.key] = g[c.key];
            for (const t of await lookTabs) chrome.tabs.sendMessage(t.id, { type: "look", look }).catch(() => { });
        });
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
            pick.addEventListener("input", () => { box.style.background = g[c.key] = pick.value; show(); lookNow(); clearTimeout(t); t = setTimeout(save, 500); });
            pick.addEventListener("change", () => { clearTimeout(t); save(); }); // picked: saved right away, also when the popup closes now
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
            pick.addEventListener("input", () => { item.style.setProperty("--c", pick.value); g[c.key] = pick.value; lookNow(); });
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
        // A real notification with a made-up friend, so you can see if they come through
        const said = el("small", { class: "testsaid" });
        const testBtn = el("button", { class: "btn small", type: "button", text: "Send test notification", onclick: async () => {
            said.textContent = "Checking with Roblox..."; said.className = "testsaid";
            const r = await chrome.runtime.sendMessage({ type: "testAlert" }).catch(() => null);
            said.textContent = r ? (r.ok ? `Sent: ${r.title.replace(/^Test: /, "")}` : r.why) : "Couldn't send it. Try again in a moment."; said.className = `testsaid ${r && r.ok ? "is-ok" : "is-bad"}`;
            if (r && r.ok) { const now = said.textContent; setTimeout(() => { if (said.textContent === now) said.textContent = ""; }, 5000); } // it worked: goes away by itself
        } });
        const testRow = card(el("div", { class: "set" }, el("label", { class: "name" }, "Test it", el("small", { text: "Shows a sample notification" })), testBtn), said);
        // Who shows the Windows notifications: your browser (normal), or always the helper. The same switch as in the helper menu
        const h = (await store.get("helper")) || {}, hint = el("small", { text: "Off = your browser sends them while it's open / On = always the helper" });
        const box = el("input", { type: "checkbox", class: "switch", checked: !!(h.present && h.notifies), disabled: !h.present, "aria-label": "Let the helper send Windows notifications", onchange: async () => {
            const want = box.checked, r = await chrome.runtime.sendNativeMessage("com.roblarx.helper", { type: "prefs", overrideBrowser: want }).catch(() => null);
            if (!r || typeof r.notifies !== "boolean") { box.checked = !want; saidSaved(hint, "Couldn't reach the helper. Update it, or open Roblarx once"); return; }
            box.checked = r.notifies; await store.set("helper", { ...((await store.get("helper")) || {}), notifies: r.notifies }); helperOver = r.notifies; markOver(document); saidSaved(hint, r.notifies ? "✓ Saved: always the helper" : "✓ Saved: your browser");
        } });
        const whoRow = card(el("div", { class: "set" }, el("label", { class: "name" }, "Let the helper send them", hint), box));
        return [testRow, ...(h.present ? [whoRow] : []), ...(await alertPeopleRest())]; // only for people who have the helper
    }
    async function alertPeopleRest() {
        const key = `alerts:${me.id}`, cache = (await store.get(`friends:${me.id}`)) || { list: [] }, heads = cache.heads || {};
        const byId = new Map(cache.list.map(f => [f.id, f])), pinned = ((await store.get(`order:${me.id}`)) || []).map(String);
        let picked = ((await store.get(key)) || []).map(String);
        const who = f => [f.displayName || f.name, f.name && f.name !== f.displayName ? el("small", { text: `@${f.name}` }) : null];
        const face = f => heads[f.id] ? el("img", { src: heads[f.id], alt: "" }) : el("span", { class: "blank", text: (f.displayName || f.name || "?").slice(0, 1).toUpperCase() });
        const list = el("div"), results = el("div");
        const add = el("input", { class: "find add", type: "search", placeholder: "Add someone", "aria-label": "Add a friend" });
        const set = p => { picked = p; store.set(key, p); draw(); };
        const draw = () => {
            list.replaceChildren(...(picked.length ? picked.map(id => { const f = byId.get(id) || { id, displayName: `User ${id}` };
                return el("div", { class: "person" }, face(f), el("span", { class: "name" }, who(f)), el("button", { class: "drop", type: "button", title: "Remove", "aria-label": `Notifications off for ${f.displayName || f.name}`, text: "×", onclick: () => set(picked.filter(x => x !== id)) })); })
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
        const watch = async () => (await store.get("watch")) || {};
        const release = await fetch("../core/release.json").then(r => r.json()).catch(() => null), version = chrome.runtime.getManifest().version, out = release && release.v === version ? Date.parse(release.at) : NaN; // when this version came out (written by publish.js)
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
                if (j.app === "Roblarx" && j.playtimeSnapshot) {
                    const result=await chrome.runtime.sendMessage({type:"restorePlaytime",snapshot:j.playtimeSnapshot});
                    if(!result?.count)throw Error("Check the signed-in account and playtime file.");
                    note("Verified All Time totals for "+result.count+" games.");
                    file.value = "";
                    return;
                }
                if (j.app !== "Roblarx" || !j.data || typeof j.data !== "object") throw new Error("that's not a Roblarx backup");
                await chrome.storage.local.set(j.data);
                note("Restored. Reopen this popup and refresh Roblox.");
            } catch (e) { note(`Couldn't restore: ${e.message}`); }
            file.value = "";
        });
        const stat = (k, v) => el("div", { class: "set" }, el("span", { class: "name", text: k }), el("span", { class: "val", text: v }));
        // The version, how many hours ago it came out and if it's the newest. Under it: if Roblarx works on the page you're on
        const about = async () => {
            const hint = el("span", { class: "abouthint" }), pill = el("button", { class: "state", type: "button" }), said = el("span"), help = el("span", { class: "help" }), site = el("div", { class: "site", role: "status" }, said, help);
            let shown = "", doubt = "";
            const age = () => { const h = Math.max(0, Math.floor((Date.now() - out) / 3_600_000)); hint.replaceChildren(...(Number.isFinite(h) ? ["Last updated ", el("b", { text: `${h.toLocaleString("en-US")}${h === 1 ? "hr" : "hrs"}` }), " ago"] : [])); };
            const now = (text, look, click = null) => { pill.textContent = text; pill.className = "state" + (look ? " is-" + look : ""); pill.disabled = !click; pill.onclick = click; };
            let busy = false;
            const update = async () => {
                busy = true; now("Updating…", "warn");
                const r = await chrome.runtime.sendMessage({ type: "updateNow" }).catch(() => null);
                if (r && r.ok) return; // it switches over by itself, this pop-up closes
                busy = false; now("Outdated: Update", "warn", update);
                if (r && r.why === "launcher") { hint.textContent = "Open the Roblarx.exe that's downloading, once"; chrome.tabs.create({ url: "https://github.com/Fabrekker/Roblarx/releases/latest/download/Roblarx.exe", active: false }); }
                else hint.textContent = "Couldn't update, try again in a moment";
            };
            const check = async () => {
                const get = (url, o) => fetch(url, o).then(r => (r.ok ? r.json() : null)).catch(() => null);
                const [disk, web] = await Promise.all([get(chrome.runtime.getURL("manifest.json"), { cache: "no-store" }), get("https://raw.githubusercontent.com/Fabrekker/Roblarx/main/extension/manifest.json", { credentials: "omit", referrerPolicy: "no-referrer" })]);
                if (busy) return;
                if ([disk, web].some(m => m && L.newerVersion(m.version, version))) now("Outdated: Update", "warn", update); else if (web) now("Up to date", "on"); else now("Couldn't check", "");
            };
            const where = () => look().catch(() => { if (!shown) said.textContent = "Couldn't check"; }); // this check itself can never break Settings
            const look = async () => {
                const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []), url = (tab && tab.url) || "";
                const page = /^https:\/\/www\.roblox\.com\//.test(url) ? await Promise.race([chrome.tabs.sendMessage(tab.id, { type: "how?" }).catch(() => null), new Promise(r => setTimeout(r, 2000, null))]) : null; // no answer = Roblarx isn't there
                const used = await chrome.storage.local.getBytesInUse(null).catch(() => 0);
                const s = L.pageStatus({ url, loading: !!tab && tab.status === "loading", page, version, watch: await watch(), online: navigator.onLine, me: !!(await store.get("me")), background: ((settings || {}).friendPins || {}).background !== false, full: used > chrome.storage.local.QUOTA_BYTES * .99 });
                if (s.look === "warn" && s.text !== shown && s.text !== doubt) { doubt = s.text; if (!shown) said.textContent = "Checking…"; setTimeout(where, 1500); return; } // a warning only shows when it's still there on a second look
                doubt = ""; if (s.text === shown) return;
                shown = said.textContent = s.text; site.className = "site" + (s.look ? " is-" + s.look : ""); if (help.querySelector('[aria-expanded="true"]') && openInfo) openInfo(); help.replaceChildren(...(s.help ? [infoButton([s.help], null, null, true)] : []));
            };
            now("Checking…", ""); age(); check().catch(() => now("Couldn't check", "")); where();
            live(said, async () => { age(); await where(); return [said.textContent]; });
            return [el("div", { class: "set about" }, el("div", { class: "aboutwhat" }, el("span", { class: "aboutname" }, "Roblarx ", el("b", { text: version })), hint), pill), site];
        };
        return [
            card(toolRow(toolOf("notes")), ...await about()), // patch notes sit right on top of the version
            el("h2", { class: "section", text: "Backup" }),
            card(el("p", { class: "say", text: "Your order and settings stay through every update. A second copy comes back by itself if Roblarx is ever removed and added again." }), secondCopyBox(),
            el("div", { class: "two" }, backup, restore, file), line),
        ];
    }

    go(location.hash.slice(1) === "data" ? "settings" : location.hash.slice(1) || tab);
})();
