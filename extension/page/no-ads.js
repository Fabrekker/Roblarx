// Roblarx - hides ads on roblox.com. Two kinds:
//   big ads: the banner at the top of Home and the promo picture in the side menu (always hidden when this is on)
//   sponsored games: game tiles Roblox marks as ads ("Ad"/"Sponsored" label, or isAd=true in their link), and rows called
//   "Sponsored" (hidden unless "Keep sponsored games" is on)
// It only hides things on your screen: nothing is sent anywhere, Roblox's own code and data are left alone. The tiles
// around a hidden one move up to fill the spot, like it was never there.
// Runs before the page draws anything, on its own (not with the other features, which start once the page has loaded): an ad
// is hidden in the same moment Roblox adds it, so it never shows for even one frame.
(function () {
    let settings = null; // null = not known yet: ads are hidden, like the default
    const MARK = "data-roblarx-ad";
    const LABEL = /^(sponsored|ad)$/i;
    const gameIds = n => new Set([...n.querySelectorAll('a[href*="/games/"]')].map(a => (a.getAttribute("href").match(/\/games\/(\d+)/) || [])[1]).filter(Boolean));
    const ours = n => !!globalThis.Roblarx?.isOurs?.(n);
    const mark = (n, kind) => { if (n && n !== document.body && n !== document.documentElement && !n.hasAttribute(MARK)) n.setAttribute(MARK, kind); };
    const leaves = root => [root, ...root.querySelectorAll("*")].filter(n => !n.children.length);
    const within = (root, sel) => [...(root.matches && root.matches(sel) ? [root] : []), ...root.querySelectorAll(sel)]; // the new piece itself too
    const tileOf = n => n.closest("li.list-item") || n.closest("li.grid-tile") || n.closest(".game-card-container") || n.closest("li"); // the whole grid spot, so the next games move up into it
    const isHome = () => /^\/(home)?\/?$/i.test(location.pathname);

    // A game tile Roblox marks as an ad
    function adTiles(root) {
        for (const a of within(root, 'a[href*="isAd=true"]')) if (!ours(a)) mark(tileOf(a) || a, "game");
        for (const l of within(root, ".sponsored-ad-label")) if (!ours(l)) { const t = tileOf(l); if (t) mark(t, "game"); }
    }
    // A "Sponsored" / "Ad" word somewhere else: in a row's title = that row, on one game = that game
    function labels(root) {
        for (const t of leaves(root)) {
            if (t.textContent.length > 12 || !LABEL.test(t.textContent.trim()) || ours(t) || t.closest(`[${MARK}]`)) continue;
            if (/^ad$/i.test(t.textContent.trim()) && parseFloat(getComputedStyle(t).fontSize) > 14) continue; // a small badge only
            for (let n = t.parentElement, steps = 0; n && n !== document.body && steps < 10; n = n.parentElement, steps++) {
                const g = gameIds(n);
                if (!g.size) continue;
                if (g.size === 1) mark(tileOf(n) || n, "game"); else if (/^sponsored$/i.test(t.textContent.trim())) mark(n, "game");
                break;
            }
        }
    }
    // The big banner at the top of Home (Roblox's "Homepage Feature" ad)
    function banner(root) {
        if (!isHome()) return;
        for (const h of within(root, '[class*="heroUnitContainer"]')) mark(h.closest(".sdui-feed-item-container") || h, "big");
        for (const t of leaves(root)) { // backup, by its shape: wide, tall, a Join button and a maturity line
            if (!/^maturity:/i.test(t.textContent.trim()) || ours(t) || t.closest(`[${MARK}]`)) continue;
            for (let n = t.parentElement, steps = 0; n && n !== document.body && steps < 10; n = n.parentElement, steps++) {
                if (gameIds(n).size > 3) break;
                const r = n.getBoundingClientRect(), join = [...n.querySelectorAll("button, a")].some(b => /^join$/i.test(b.textContent.trim()));
                if (join && r.width >= 600 && r.height >= 140) { mark(n.closest(".sdui-feed-item-container") || n, "big"); break; }
            }
        }
    }
    // The promo picture in the side menu: a menu item that's only a picture of a game (no words)
    function menuPromo(root) {
        for (const nav of (root.matches && root.matches("nav") ? [root] : root.querySelectorAll("nav")))
            for (const li of within(nav, "li")) if (!li.textContent.trim() && li.querySelector('a[href*="/games/"] img')) mark(li, "big");
    }

    // A small, fixed box of games (like the 6 at the top of Home) with an ad taken out would end on a half-empty row.
    // Trim that row so the box keeps full rows, like Roblox showed it that way. Long, endless lists don't need it.
    function tidy() {
        document.querySelectorAll(`[${MARK}="tidy"]`).forEach(n => n.removeAttribute(MARK));
        const grids = new Set([...document.querySelectorAll(`[${MARK}="game"]`)].map(n => n.parentElement).filter(Boolean));
        for (const g of grids) {
            const cs = getComputedStyle(g);
            if (cs.display !== "grid" || g.children.length > 12) continue;
            const cols = cs.gridTemplateColumns.split(" ").filter(Boolean).length, shown = [...g.children].filter(c => !c.hasAttribute(MARK) && c.checkVisibility());
            const extra = shown.length % cols;
            if (cols > 1 && extra && shown.length > cols) shown.slice(-extra).forEach(c => c.setAttribute(MARK, "tidy"));
        }
    }
    function scan(root) {
        if (!root || root.nodeType !== 1 || ours(root)) return;
        adTiles(root); labels(root); banner(root); menuPromo(root);
        if (root !== document.body && root.closest("nav")) menuPromo(root.closest("nav"));
        
    }

    const cfg = () => settings?.general || {}, html = document.documentElement;
    const style = document.createElement("style"); style.setAttribute("data-roblarx-noads", "");
    // Page rules first: they hide ads the moment Roblox adds them, however and whenever that happens (no flicker).
    // The marks are for ads these rules can't describe (like a "Sponsored" word on some new kind of tile).
    const css = () => `[${MARK}="big"], [id$="-Abp"], [id*="-Abp-"],
        html[data-roblarx-home] .sdui-feed-item-container:has([class*="heroUnitContainer"]),
        html[data-roblarx-home] #HomeContainer [class*="heroUnitContainer"],
        nav li:has(> a[href*="/games/"] > img):not(:has(span, p, [class*="text"])) { display: none !important; }`
        + (cfg().keepSponsored ? "" : ` [${MARK}="game"], [${MARK}="tidy"], li.list-item:has(.sponsored-ad-label), li.list-item:has(a[href*="isAd=true"]), li.grid-tile:has(a[href*="isAd=true"]) { display: none !important; }`);
    let live = false, timer = 0, frame = 0, later = new Set();
    const tidySoon = () => { if (!frame && !cfg().keepSponsored) frame = requestAnimationFrame(() => { frame = 0; if (live) tidy(); }); }; // still before the next picture
    const look = list => { list.forEach(scan); if (document.querySelector(`[${MARK}="game"]`)) tidySoon(); };
    const watcher = new MutationObserver(records => {
        const home = isHome(); if (html.hasAttribute("data-roblarx-home") !== home) html.toggleAttribute("data-roblarx-home", home);
        const fresh = new Set();
        for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1) fresh.add(n); else if (n.parentElement) fresh.add(n.parentElement);
        const inside = n => { for (let p = n.parentElement; p; p = p.parentElement) if (fresh.has(p)) return true; return false; };
        const tops = [...fresh].filter(n => n.isConnected && n !== html && n !== document.head && n.tagName !== "SCRIPT" && !ours(n) && !inside(n));
        look(tops); // right now, before it's drawn
        tops.forEach(n => later.add(n)); clearTimeout(timer); timer = setTimeout(() => { const list = [...later].filter(n => n.isConnected); later = new Set(); look(list); }, 150); // and once its pieces have their size
    });
    const choice = () => [cfg().noAds !== false, !!cfg().keepSponsored].join(); let applied = ""; // some other setting changed: no reason to look through the whole page again
    const apply = () => {
        applied = choice(); const on = cfg().noAds !== false, rules = css(); html.toggleAttribute("data-roblarx-home", isHome());
        if (style.textContent !== rules) style.textContent = rules; // the same rules again would restyle the whole page
        if (on && !live) { live = true; html.append(style); for (const s of document.querySelectorAll("style[data-roblarx-noads]")) if (s !== style) s.remove(); /* from before an update */ if (document.body) look([document.body]); watcher.observe(html, { childList: true, subtree: true }); }
        else if (!on && live) { live = false; watcher.disconnect(); clearTimeout(timer); later.clear(); style.remove(); document.querySelectorAll(`[${MARK}]`).forEach(n => n.removeAttribute(MARK)); }
        else if (live && document.body) look([document.body]); // "Keep sponsored games" was changed
    };
    try { settings = JSON.parse(localStorage.getItem("roblarx-copy") || "null").data.settings; } catch { /* first visit */ } // instant: the second copy
    apply();
    chrome.storage.local.get("settings").then(r => { settings = r.settings; apply(); });
    const changed = (c, area) => { if (area !== "local" || !c.settings) return; settings = c.settings.newValue; if (applied !== choice()) apply(); }; chrome.storage.onChanged.addListener(changed);
    let again = [], sized = 0; const lateLooks = () => { again = [800, 2000, 4500, 9000].map(ms => setTimeout(() => live && look([document.body]), ms)); }; // late pieces, sized late
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", lateLooks, { once: true }); else lateLooks();
    const resized = () => { clearTimeout(sized); sized = setTimeout(() => live && !cfg().keepSponsored && tidy(), 200); }; addEventListener("resize", resized);
    // A newer Roblarx takes over this tab: this one stops, ads stay hidden until the new one is there
    document.addEventListener("roblarx:bye", () => { live = false; watcher.disconnect(); clearTimeout(timer); cancelAnimationFrame(frame); again.forEach(clearTimeout); document.removeEventListener("DOMContentLoaded", lateLooks); removeEventListener("resize", resized); try { chrome.storage.onChanged.removeListener(changed); } catch { /* already gone */ } }, { once: true });
})();
