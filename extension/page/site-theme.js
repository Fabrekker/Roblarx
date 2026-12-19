// Roblarx - lets the theme color roblox.com itself. Runs before the page shows, so there's no flash of the old colors.
// Only colors change (styles/site.css fills in Roblox's own named color slots): never a size, place or text.
// "Auto" = Roblox exactly as it is.
(function () {
    const L = globalThis.RoblarxLogic, html = document.documentElement;
    let flipped = html.dataset.roblarxFlipped || null; // Roblox's own light/dark classes, if the theme needed the other one

    function themeOf(settings) {
        const g = { ...globalThis.RoblarxDefaults().general, ...((settings || {}).general || {}) };
        const t = globalThis.RoblarxSchema.themes.find(x => x.id === g.theme) || { id: "auto" };
        const custom = L.customTheme(g);
        return { id: t.id, on: g.site !== false && t.id !== "auto", light: t.id === "custom" ? custom.light : !!t.light, custom };
    }
    // Roblox fades some of its parts slowly and others at once: during a color change everything switches together
    let calm = 0;
    function together() { if (!calm) html.classList.add("roblarx-recolor"); clearTimeout(calm); const done = () => { if (calm !== mine) return; calm = 0; html.classList.remove("roblarx-recolor"); }, mine = calm = setTimeout(() => { requestAnimationFrame(() => requestAnimationFrame(done)); setTimeout(done, 700); /* a tab in the back draws no frames */ }, 120); } // two frames later: the new colors have really been drawn by then, also on a busy PC
    const key = t => JSON.stringify([t.id, t.on, t.light, t.custom.vars]); let shown = "";
    function apply(settings) {
        const t = themeOf(settings), k = key(t); if (k !== shown) { if (shown) together(); shown = k; }
        // Only what really changed is touched: saving some other setting never repaints the page
        for (const [k, v] of Object.entries(t.custom.vars)) if (html.style.getPropertyValue(k) !== v) html.style.setProperty(k, v); // used wherever the Custom theme shows
        const want = [...html.classList].filter(c => c !== "roblarx-site" && !c.startsWith("roblarx-theme-")).concat(t.on ? ["roblarx-site", `roblarx-theme-${t.id}`] : []).join(" ");
        if ([...html.classList].join(" ") !== want) html.className = want; // in one go
        side = t.on ? (t.light ? "light" : "dark") : null; mode(side); hold();
    }
    // Roblox sometimes puts its own light / dark side back while you use the page: ours is set again before anything is drawn
    let side = null, holder = null, times = [];
    function hold() {
        if (holder || !document.body) return;
        holder = new MutationObserver(() => {
            if (!side || !document.body.classList.contains(side === "dark" ? "light-theme" : "dark-theme")) return;
            times = times.filter(x => Date.now() - x < 1000).concat(Date.now()); if (times.length < 20) mode(side); // never a fight without end
        });
        holder.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    }
    // A dark theme needs Roblox's dark icons and shadows (and the other way around): same switch Roblox uses, this tab only
    function mode(want) {
        const b = document.body;
        if (!b) return void document.addEventListener("DOMContentLoaded", () => apply(last), { once: true });
        const swap = to => { for (const p of ["-theme", "color-mode-"]) { const name = m => (p === "-theme" ? m + p : p + m), from = to === "dark" ? "light" : "dark"; if (b.classList.contains(name(from))) b.classList.replace(name(from), name(to)); } };
        const now = b.classList.contains("light-theme") ? "light" : b.classList.contains("dark-theme") ? "dark" : null;
        if (!now) return;
        if (want && want !== now) { flipped = html.dataset.roblarxFlipped = flipped || now; swap(want); }
        else if (!want && flipped) { swap(flipped); flipped = null; delete html.dataset.roblarxFlipped; }
    }

    let last = null;
    try { last = (JSON.parse(localStorage.getItem("roblarx-copy") || "null") || {}).data.settings; } catch { /* first visit */ } // instant: the second copy
    if (last) apply(last);
    chrome.storage.local.get("settings").then(r => { last = r.settings; apply(last); });
    chrome.runtime?.onMessage?.addListener((m, from) => { if (from.id === chrome.runtime.id && m && m.type === "look" && m.look) { const o = last || {}; apply({ ...o, general: { ...(o.general || {}), ...m.look } }); document.dispatchEvent(new CustomEvent("roblarx:look", { detail: JSON.stringify(m.look) })); } }); // you're picking a color right now
    chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.settings) { last = c.settings.newValue; apply(last); } });
})();
