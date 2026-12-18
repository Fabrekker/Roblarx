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
    function apply(settings) {
        const t = themeOf(settings);
        for (const [k, v] of Object.entries(t.custom.vars)) html.style.setProperty(k, v); // used wherever the Custom theme shows
        for (const c of [...html.classList]) if (c.startsWith("roblarx-theme-")) html.classList.remove(c);
        html.classList.toggle("roblarx-site", t.on);
        if (t.on) html.classList.add(`roblarx-theme-${t.id}`);
        mode(t.on ? (t.light ? "light" : "dark") : null);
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
    chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.settings) { last = c.settings.newValue; apply(last); } });
})();
