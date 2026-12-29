// RoPro Transfer: copies the hours RoPro shows on your own Home into Roblarx's Playtime. Nothing happens until you press Transfer
// on the My Playtime page in the popup: that opens your Home, and this window shows every step. It only reads the list on this page. If RoPro shows another period, All Time is picked in its own menu for a moment.
(() => {
    const R = globalThis.Roblarx, P = globalThis.RoblarxPlaytime, el = R.el, wait = ms => new Promise(r => setTimeout(r, ms));
    const ART = {
        x: "M5 5l14 14M19 5L5 19", ok: "M5 12.5l4.6 4.6L19 7.5",
        clock: "M12 2.5a9.5 9.5 0 1 0 0 19a9.5 9.5 0 1 0 0-19M12 6.5V12l4 2.4", find: "M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13M15.5 15.5L21 21",
    };
    const icon = name => { const ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg"), p = document.createElementNS(ns, "path"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", ART[name]); s.append(p); return s; };
    const placeOf = href => String(href || "").match(/\/games\/([1-9]\d{0,18})(?:[/?#]|$)/)?.[1];
    const number = n => n.toLocaleString("en-US");
    const say = ms => { const m = Math.floor(ms / 60000 + 1e-6), h = Math.floor(m / 60); return [h ? number(h) + "h" : "", m % 60 ? m % 60 + "m" : ""].filter(Boolean).join(" ") || "0h"; };

    // ---------- Reading the list ----------
    const OLD = { "Past 7 Days": "pastWeek", "Past 30 Days": "pastMonth", "Past 365 Days": "pastYear", "All Time": "allTime" };
    const shown = () => document.getElementById("timeLabel")?.textContent.trim() || "", choose = t => { const a = document.querySelector(`#timeOptions .timeChoice[time="${t}"]`); a?.click(); return !!a; };
    // What RoPro shows right now: "" = not on this page, "loading", "games", or "empty" (no hours, an error, its tracking off or not verified)
    const seen = n => !!n && n.style.display !== "none", loading = () => seen(document.getElementById("mostPlayedLoadingIndicator")), told = () => { const n = document.getElementById("emptyPlaytimeLabel"); return seen(n) ? n.textContent.trim() : ""; }; // its text is always there, only hidden
    const shut2 = () => !!document.querySelector("#roproVerifyButton, #enablePlaytimeTracking");
    function state() { const list = document.getElementById("mostPlayedContainer"); return !list ? "" : list.querySelector("a.game-card-link") ? "games" : loading() ? "loading" : told() || shut2() || !list.children.length ? "empty" : "loading"; }
    const nothing = () => /^no playtime/i.test(told()), days = () => ({ "Past 7 Days": 7, "Past 30 Days": 30, "Past 365 Days": 365 })[shown()] || 0;
    // RoPro's whole playtime box: as far up as nothing else is in it
    function box() { let n = document.getElementById("mostPlayedContainer"); while (n?.parentElement && !n.parentElement.matches("#HomeContainer, .home-header, .container-header, .home-container, body") && !n.parentElement.querySelector("h1, .rxplay")) n = n.parentElement; return n; }
    function read() {
        const found = new Map();
        for (const a of document.querySelectorAll("#mostPlayedContainer a.game-card-link")) {
            const id = placeOf(a.href), label = a.querySelector(".ropro-game-card-playtime-label"); if (!id || !label) continue;
            const exact = label.title.match(/(\d+) minutes?\b/), about = label.textContent.replace(/,/g, "").match(/(\d+)\s*(hour|minute)/), minutes = exact ? +exact[1] : about ? +about[1] * (about[2] === "hour" ? 60 : 1) : 0;
            const name = (a.querySelector(".game-card-name")?.textContent || "").trim().slice(0, 160);
            if (name && Number.isSafeInteger(minutes) && minutes > 0) found.set(id, { id, name, minutes });
        }
        return [...found.values()];
    }
    // All Time has to be showing. If another period is, it's picked for a moment and yours is put back after.
    // compare = also read Past 30 Days, to see whether RoPro ran at the same time as Roblarx
    const signs = () => loading() || !!document.querySelector('[id^="ropro" i],[class*="ropro-" i]:not(.roblarx-panel)'); // RoPro is on the page, its list can take a minute
    async function scan(stopped, compare, found = () => {}) {
        let done = 0; const began = Date.now(), ready = () => document.getElementById("mostPlayedContainer") && !loading();
        const none = { games: [], month: null };
        while (!ready()) { if (!done && document.readyState === "complete") done = Date.now(); if (stopped() || Date.now() - began > 90000 || done && Date.now() - done > (signs() ? 60000 : 10000)) return none; await wait(120); }
        found();
        const before = OLD[shown()]; if (!before) return none;
        // One period: null = it never came
        const period = async (name, until) => {
            if (shown() !== name && !choose(OLD[name])) return null;
            for (;;) {
                if (stopped()) return null;
                if (shown() === name && ready()) { const games = read(); if (games.length) return games; if (told()) return /^no playtime/i.test(told()) ? [] : null; if (shut2()) return null; }
                if (Date.now() > until) return null;
                await wait(120);
            }
        };
        try {
            const month = compare ? await period("Past 30 Days", Date.now() + 5000) : null;
            return { games: await period("All Time", Date.now() + 15000) || [], month };
        } finally { if (OLD[shown()] !== before) choose(before); }
    }

    // ---------- The window ----------
    let open = null;
    async function show() {
        if (open) return;
        const me = await R.api.me().catch(() => null); if (open) return; if (!/^\d+$/.test(me?.id)) return toast({ text: "Sign in to Roblox first, then press Transfer again" });
        const key = "personal:" + me.id, saved = await chrome.storage.local.get([key, "playIcons"]); if (open) return;
        const state = saved[key] || {}, now = Date.now(), icons = saved.playIcons || {}, games = new Map();
        const add = g => { const had = games.get(g.id); if (had) return had; const row = { id: g.id, name: g.name, ms: g.ms || 0, minutes: 0, icon: icons[g.id] || g.icon || "" }; games.set(g.id, row); return row; };
        for (const g of P.list(state, "all", now)) add({ id: g.id, name: g.name, ms: g.total });
        let at = 0, moving = null, scanning = 0, scanned = false, landed = null, others = [], to = String(me.id); // landed = what the message after it says, once the hours are in
        const button = (text, cls, onclick) => el("button", { type: "button", class: "rxmv-btn " + cls, text, onclick }), closeX = () => { const b = el("button", { type: "button", class: "rxmv-x", "aria-label": "Close", onclick: () => shut() }); b.append(icon("x")); return b; };
        const head = (title, sub, id) => el("div", { class: "rxmv-head" }, el("h2", { text: title, id }), sub, closeX()), ring = name => { const r = el("div", { class: "rxmv-ring" }); r.append(icon(name)); return r; };
        const line = text => el("p", { text }), pic = g => { const n = el("span", { class: "rxmv-pic", "aria-hidden": "true", text: (g.name.match(/[\p{L}\p{N}]/u) || ["?"])[0].toUpperCase() }); n.dataset.game = g.id; paint(n, g); return n; };
        const paint = (n, g) => { if (/^https:\/\/[a-z0-9.-]+\.rbxcdn\.com\//i.test(g.icon) && !n.querySelector("img")) { const i = el("img", { alt: "", onerror: () => i.remove() }); i.src = g.icon; n.append(i); } };
        // 1. scanning
        const steps = ["Open your Roblox Home", "Find RoPro's playtime", "Read your hours", "You check them", "Add them to Roblarx's Playtime"].map(text => el("li", {}, el("span", { text }), el("small"))), mark = (n, note) => steps.forEach((li, i) => { li.className = i < n ? "is-done" : i === n ? "is-now" : ""; if (i === n) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current"); li.lastChild.textContent = i === n ? note : ""; });
        const busy = el("div", { class: "rxmv-mid is-busy" }, ring("clock"), el("b", { text: "Getting your RoPro hours" }), el("ol", { class: "rxmv-do", role: "status" }, steps), el("small", { text: "Nothing is added until you press Transfer" }));
        const lost = el("div", { class: "rxmv-mid is-lost", hidden: true }, ring("find"), el("b", { text: "Couldn't find your RoPro hours" }), el("ol", { class: "rxmv-steps" }, el("li", { text: "Make sure RoPro is on" }), el("li", { text: "Wait until its playtime shows on Home" }), el("li", { text: "Press Try Again" })));
        const typeIt = button("Type Them In", "plain", () => { scanning++; go(1); }), again = button("Try Again", "", () => look()); again.hidden = true;
        // 2. typing
        const find = el("input", { type: "text", placeholder: "Find a game", "aria-label": "Find a game", autocomplete: "off" }), rows = el("div", { class: "rxmv-list" }), none = el("div", { class: "rxmv-none", text: "No game found" }), sum = line(""), check = button("Check", "", () => toCheck());
        const findBox = el("div", { class: "rxmv-find" }, find); findBox.prepend(icon("find"));
        // 3. checking
        const topWhy = el("small"), tell = line(""), onTop = el("input", { type: "checkbox", role: "switch" }), result = el("div", { class: "rxmv-list" }), move = button("Transfer", "", () => transfer());
        const topBox = el("label", { class: "rxmv-top" }, el("span", {}, el("b", { text: "Stack my Roblarx time" }), topWhy), onTop);
        const picker = el("select", { "aria-label": "Add to", onchange: () => { to = picker.value; results(); } }), toBox = el("label", { class: "rxmv-top rxmv-to", hidden: true }, el("span", {}, el("b", { text: "Add to" }), el("small", { text: "This account, or stack it on another one of yours" })), picker);
        const never = el("input", { type: "checkbox" }), said = el("small"), no = button("No", "plain", () => shut()), yes = button("Yes", "", () => leave());
        const panes = [
            el("div", { class: "rxmv-pane" }, head("RoPro Transfer", line("Your RoPro hours stay where they are, this only copies them."), "rxmv-title"), busy, lost, el("div", { class: "rxmv-foot" }, typeIt, line(""), again)),
            el("div", { class: "rxmv-pane" }, head("Type Your Hours", line("Type the total RoPro shows for each game.")), findBox, rows, el("div", { class: "rxmv-foot" }, sum, check)),
            el("div", { class: "rxmv-pane" }, head("Does This Look Right?", tell), toBox, topBox, result, el("div", { class: "rxmv-foot" }, button("Edit Hours", "plain", () => go(1)), line(""), move)),
            // 4. the hours are in: RoPro can go, if they want
            el("div", { class: "rxmv-pane" }, head("Your Hours Are In", line("")), el("div", { class: "rxmv-mid is-in" }, ring("ok"), el("b", { text: "Uninstall RoPro?" }), said, el("ul", { class: "rxmv-facts" }, el("li", { text: "Yes = My Playtime turns on, and RoPro's page opens in your browser: press Remove there" }), el("li", { text: "No = nothing changes, RoPro stays" })), el("label", { class: "rxmv-never" }, never, el("span", { text: "Don't show again" }))), el("div", { class: "rxmv-foot" }, no, line(""), yes)),
        ];
        const track = el("div", { class: "rxmv-track" }, panes), box = el("div", { class: "rxmv-box", tabindex: "-1" }, track), pop = R.theme.apply(el("div", { class: "rxmv", role: "dialog", "aria-modal": "true", "aria-labelledby": "rxmv-title" }, box));
        const chosen = () => [...games.values()].filter(g => g.minutes > 0), asRows = () => chosen().map(({ id, name, minutes }) => ({ id, name, minutes }));

        // The screen you leave and the one you go to sit on one strip, so it slides as one piece. No button works until it stands still
        function go(to, quick) {
            if (moving || !quick && at === to) return; const from = at; at = to;
            if (to === 1) list();
            const rest = () => { moving = null; panes.forEach((p, i) => { p.hidden = i !== to; p.inert = i !== to; }); track.style.transform = "none"; if (!quick) [again.hidden ? typeIt : again, check, move, no][to].focus({ preventScroll: true }); };
            if (quick || from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) return rest();
            panes.forEach((p, i) => { p.hidden = i !== to && i !== from; p.inert = true; });
            const fwd = to > from, end = fwd ? "translateX(-50%)" : "none"; track.style.transform = end;
            const run = moving = track.animate([{ transform: fwd ? "none" : "translateX(-50%)" }, { transform: end }], { duration: 320, easing: "cubic-bezier(.3,.75,.2,1)" }), done = () => { if (moving === run) rest(); };
            run.onfinish = done; setTimeout(done, 700); // a page that hangs never leaves the buttons locked
        }
        async function look() {
            const mine = ++scanning, stopped = () => mine !== scanning || !open; busy.hidden = false; lost.hidden = true; again.hidden = true; mark(1, "Can take a minute");
            const compare = P.sameTime(state, [], now) !== null, [{ games: found, month }] = await Promise.all([scan(stopped, compare, () => { if (!stopped()) mark(2, "Reading"); }).catch(() => ({ games: [], month: null })), wait(900)]); if (stopped()) return;
            if (!found.length) { busy.hidden = true; lost.hidden = false; again.hidden = false; return; }
            for (const g of games.values()) g.minutes = 0;
            for (let i = 0; i < found.length; i++) { const g = add(found[i]); g.minutes = found[i].minutes; mark(2, i ? `${i + 1} games` : "1 game"); if (!document.hidden) await wait(30); if (stopped()) return; }
            pictures(); mark(3, "Your turn"); await Promise.all([wait(500), accounts()]); if (!stopped()) { scanned = true; onTop.checked = !!month && P.sameTime(state, month, now) === false; toCheck(); }
        }
        // Pictures come from Roblox itself, the same way as on My Playtime
        async function pictures() {
            const ids = [...games.values()].filter(g => !g.icon).map(g => g.id).slice(0, 100); if (!ids.length) return;
            const res = await R.request("https://thumbnails.roblox.com/v1/places/gameicons?placeIds=" + ids.join(",") + "&size=150x150&format=Png&isCircular=false").catch(() => ({}));
            for (const im of res.data || []) { const g = games.get(String(im.targetId)); if (g) g.icon = String(im.imageUrl || ""); }
            for (const n of pop.querySelectorAll(".rxmv-pic")) { const g = games.get(n.dataset.game); if (g) paint(n, g); }
        }
        const total = () => { const n = chosen().length; check.disabled = !n; sum.replaceChildren(n ? el("b", { text: n === 1 ? "1 game" : n + " games" }) : "Nothing typed yet"); };
        function list() {
            // Also the games on this Home, for somebody who has nothing in Roblarx yet
            for (const a of document.querySelectorAll("#HomeContainer a.game-card-link")) { if (games.size >= 300) break; const id = placeOf(a.href), name = (a.querySelector(".game-card-name")?.textContent || "").trim().slice(0, 160); if (id && name) add({ id, name, icon: a.querySelector("img")?.src }); }
            const all = [...games.values()].sort((a, b) => b.minutes - a.minutes || b.ms - a.ms);
            rows.replaceChildren(...all.map(g => {
                const input = el("input", { type: "text", inputmode: "numeric", placeholder: "0", maxlength: 6, autocomplete: "off", "aria-label": "Total hours in " + g.name }), num = el("span", { class: "rxmv-num" }, input, "h");
                const put = () => { input.value = g.minutes ? number(Math.floor(g.minutes / 60)) : ""; num.classList.toggle("has", g.minutes > 0); }; put();
                input.addEventListener("input", () => { g.minutes = 60 * +input.value.replace(/\D/g, "").slice(0, 5); put(); total(); });
                input.addEventListener("keydown", e => { if (e.key !== "Enter") return; const next = [...rows.querySelectorAll(".rxmv-row:not([hidden]) input")], i = next.indexOf(input); (next[i + 1] || check).focus(); });
                const row = el("label", { class: "rxmv-row" }, pic(g), el("span", { class: "rxmv-game" }, el("b", { text: g.name }), el("small", { text: g.ms ? "Roblarx has " + say(g.ms) : "Nothing in Roblarx yet" })), num); row.dataset.name = g.name.toLowerCase(); return row;
            }), none);
            find.value = ""; none.hidden = all.length > 0; total(); pictures();
        }
        find.addEventListener("input", () => { const w = find.value.trim().toLowerCase(); let n = 0; for (const r of rows.querySelectorAll(".rxmv-row")) { r.hidden = !r.dataset.name.includes(w); n += !r.hidden; } none.hidden = n > 0; rows.scrollTop = 0; });
        // The same sum the transfer itself does, so what you see here is what you get
        function results() {
            const other = others.find(o => o.id === to), base = other ? other.state : state, next = P.transfer(base, asRows(), !other && onTop.checked, now, other ? String(me.id) : "").state; let change = 0;
            const totals = s => new Map(P.list(s, "all", now).map(g => [g.id, g.total])), before = totals(base), after = totals(next);
            result.replaceChildren(...chosen().sort((a, b) => b.minutes - a.minutes).map(g => {
                const has = before.get(g.id) || 0, will = after.get(g.id) || 0, same = will <= has, from = (scanned ? "RoPro " : "Typed ") + say(g.minutes * 60000); change += !same; const text = el("span", { class: "rxmv-new" }, el("b", { text: say(will) }));
                const how = same ? "Stays, Roblarx already has that" : !has ? from : other ? `${say(will - has)} + ${say(has)} on ${other.name}` : onTop.checked ? `${from} + Roblarx ${say(has)}` : from + ", Roblarx time included";
                return el("div", { class: "rxmv-row" + (same ? " is-same" : "") }, pic(g), el("span", { class: "rxmv-game" }, el("b", { text: g.name }), el("small", { text: how })), text);
            }));
            tell.textContent = !change ? "Nothing new to add, Roblarx already has these hours." : (scanned ? `Found ${chosen().length === 1 ? "1 game" : chosen().length + " games"} in RoPro. ` : "") + (other ? `${other.name}'s All Time will show this.` : "Your All Time will show this.");
            topBox.hidden = !!other || !chosen().some(g => g.ms > 0); // new to Roblarx: there's nothing to stack
            topWhy.textContent = onTop.checked ? "RoPro and Roblarx are added up / Off = only the RoPro hours" : "Off = RoPro already counted that time / On = both are added up";
            move.disabled = !change;
        }
        onTop.addEventListener("change", results);
        async function toCheck() { await accounts(); if (!open) return; results(); result.scrollTop = 0; go(2); }
        async function transfer() {
            move.disabled = true; move.textContent = "Adding";
            const got = await chrome.runtime.sendMessage({ type: "playtimeTransfer", me: String(me.id), to, games: asRows(), onTop: onTop.checked }).catch(() => null);
            if (!open) return; move.textContent = "Transfer";
            if (!got?.count) { tell.textContent = "That didn't save. Nothing was changed, press Transfer to try again."; move.disabled = false; return; }
            if (to === String(me.id) && !P.list(state, "recent", now).length) R.store.set("playView:" + me.id, "all"); // new here: Recently Played would still be empty
            R.store.set("roproLast", { at: Date.now(), count: got.count }); // the popup says when the last one was
            const where = others.find(o => o.id === to)?.name; landed = { text: (got.count === 1 ? "Transferred 1 game" : `Transferred ${got.count} games`) + (where ? " to " + where : ""), me: String(me.id), to, undo: got.undo };
            if (!scanned || (await R.store.get("settings"))?.general?.roproAsk === false) return shut(); // typed in without RoPro on the page, or "Don't show again"
            panes[3].querySelector(".rxmv-head p").textContent = landed.text + (where ? "." : " to Roblarx."); const n = chosen().length;
            said.textContent = (n >= 24 ? "RoPro only shows 24 games, so only those came over. " : "Only the games RoPro showed came over. ") + "Its other features go away too."; go(3);
        }
        // Yes: My Playtime on, and RoPro's page in the browser opens so the person can remove it there
        async function leave() {
            if (yes.textContent === "Done") return shut();
            yes.disabled = true; const got = await chrome.runtime.sendMessage({ type: "roproLeave" }).catch(() => null);
            if (!open) return;
            if (got?.wasOff) landed.wasOff = true;
            if (got?.list) { // how to do it, for when they come back from that page
                yes.disabled = false; yes.textContent = "Done"; no.hidden = true; const facts = panes[3].querySelector(".rxmv-facts"); panes[3].querySelector(".rxmv-mid b").textContent = "Remove RoPro"; panes[3].querySelector(".rxmv-never").hidden = true;
                said.textContent = "My Playtime is on. RoPro's page just opened in your browser:"; facts.replaceChildren(el("li", { text: "1. Press Remove on that page" }), el("li", { text: "2. Press Remove again when your browser asks" })); return;
            }
            yes.disabled = false; 
            said.textContent = "That didn't work. You can remove RoPro on your browser's extensions page.";
        }
        const neverAgain = async () => { const s = await R.store.get("settings") || {}; await R.store.set("settings", { ...s, general: { ...s.general, roproAsk: false } }); };
        // Your other accounts that Roblarx has playtime of in this browser, so an alt's hours can go to your main
        let asked = null;
        const accounts = () => asked ||= (async () => {
            const all = chrome.storage.local.getKeys ? await chrome.storage.local.getKeys() : Object.keys(await chrome.storage.local.get(null)), ids = all.map(k => k.match(/^personal:(\d+)$/)?.[1]).filter(id => id && id !== String(me.id)).slice(0, 20); if (!ids.length) return;
            const states = await chrome.storage.local.get(ids.map(id => "personal:" + id)), found = await Promise.race([R.request("https://users.roblox.com/v1/users", { method: "POST", body: JSON.stringify({ userIds: ids.map(Number), excludeBannedUsers: false }) }).catch(() => null), wait(4000)]);
            for (const u of found?.data || []) { const s = states["personal:" + u.id]; if (s?.games && Object.keys(s.games).length && u.name) others.push({ id: String(u.id), name: String(u.name), state: s }); }
            picker.replaceChildren(el("option", { value: String(me.id), text: me.name ? me.name + " (this one)" : "This account" }), ...others.map(o => el("option", { value: o.id, text: o.name }))); picker.value = to; toBox.hidden = !others.length;
        })().catch(() => {});
        const outside = e => { if (e.target === pop) shut(); }, keys = e => {
            if (e.key === "Escape") { e.stopPropagation(); return shut(); }
            if (e.key !== "Tab") return; const can = [...panes[at].querySelectorAll("button, input")].filter(n => !n.disabled && n.getClientRects().length), first = can[0], last = can[can.length - 1];
            if (!can.includes(document.activeElement)) { e.preventDefault(); first?.focus(); } else if (e.shiftKey ? document.activeElement === first : document.activeElement === last) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
        }, still = e => { if (!e.target.closest?.(".rxmv-list")) e.preventDefault(); }; // the page behind it stays where it is
        function shut() {
            if (!open) return; open = null; scanning++; document.removeEventListener("keydown", keys, true); pop.inert = true; pop.classList.remove("is-on"); setTimeout(() => pop.remove(), 260); if (landed) { if (never.checked) neverAgain(); toast(landed); }
        }
        pop.addEventListener("pointerdown", outside); pop.addEventListener("wheel", still, { passive: false }); document.addEventListener("keydown", keys, true);
        open = { shut }; go(0, true); document.body.append(pop); pop.getBoundingClientRect(); pop.classList.add("is-on"); box.focus({ preventScroll: true }); look();
    }
    // "Transferred 5 games  Undo"
    let note = null;
    function toast({ text, me, to, undo, wasOff }) {
        note?.remove(); const b = el("button", { type: "button", text: "Undo", onclick: async () => { b.disabled = true; const ok = await chrome.runtime.sendMessage({ type: "playtimeTransferUndo", me, to, undo, wasOff: wasOff === true }).catch(() => false); if (ok) { chrome.storage.local.remove("roproLast"); away(); } else { b.disabled = false; words.textContent = "That didn't work, try again"; } } }), words = el("span", { text });
        const n = note = R.theme.apply(el("div", { class: "rxmv-done" + (undo ? "" : " is-plain"), role: "status" }, words, undo ? b : null)), away = () => { n.classList.remove("is-on"); setTimeout(() => n.remove(), 300); if (note === n) note = null; };
        document.body.append(n); n.getBoundingClientRect(); n.classList.add("is-on"); let left = setTimeout(function end() { if (document.hidden) left = setTimeout(end, 4000); else away(); }, 10000); /* still there when they come back from removing RoPro */ n.addEventListener("pointerenter", () => clearTimeout(left)); n.addEventListener("pointerleave", () => { left = setTimeout(away, 4000); });
    }
    const asked = (m, from, answer) => { if (from.id !== chrome.runtime.id || m?.type !== "ropro") return; show(); answer({ open: true }); };
    R.roproTransfer = {
        read, scan, show, state, nothing, days, box,
        signs,
        // On your Home: listens for the Transfer button in the popup. A Home that the popup just opened starts by itself, a link from anywhere else doesn't
        async arrive() {
            chrome.runtime.onMessage?.addListener(asked); if (location.hash !== "#roblarx-ropro") return;
            history.replaceState(history.state, "", location.pathname + location.search); const at = await R.store.get("roproGo"); chrome.storage.local.remove("roproGo"); if (Date.now() - at < 120000) show();
        },
        bye() { chrome.runtime.onMessage?.removeListener(asked); open?.shut(); note?.remove(); note = null; },
    };
})();
