// Roblarx - an arrow on the edge of Roblox's left menu, like a part of it: closes it, and the page gets the whole width. The same
// arrow, now on the left edge of the window, opens it again. Remembered, on every page. Runs before the page is drawn, so a closed menu
// doesn't flash open first. On narrow windows Roblox has its own menu button and this stays out of the way.
(function () {
    const html = document.documentElement, NAME = "data-roblarx-menu", FAST = "roblarx-menu"; // FAST: a copy the page can read at once
    const menus = document.getElementsByClassName("left-nav"); // this list keeps itself up to date, asking it costs nothing
    let settings = null;
    const closed = () => html.getAttribute(NAME) === "closed";
    const arrow = document.createElement("button"); arrow.type = "button"; arrow.className = "roblarx-menu-arrow";
    const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), line = document.createElementNS(ns, "path");
    svg.setAttribute("viewBox", "0 0 16 16"); svg.setAttribute("aria-hidden", "true"); line.setAttribute("d", "M10 3.5 5.5 8l4.5 4.5"); svg.append(line); arrow.append(svg);
    const PAGE = "data-roblarx-menu-page", MOVES = "data-roblarx-menu-moves", TIME = 260, EASE = "cubic-bezier(.4,0,.2,1)";
    const remember = shut => { try { localStorage.setItem(FAST, shut ? "closed" : "open"); } catch { /* storage is off */ } };
    const state = shut => html.setAttribute(NAME, shut ? "closed" : "open"), page = shut => html.setAttribute(PAGE, shut ? "wide" : "beside");
    const turn = shut => { const text = shut ? "Open menu" : "Close menu"; arrow.classList.toggle("to-open", shut); arrow.title = text; arrow.setAttribute("aria-label", text); arrow.setAttribute("aria-expanded", String(!shut)); };
    const show = shut => { remember(shut); state(shut); page(shut); turn(shut); };
    let mine = false; const resize = () => { mine = true; dispatchEvent(new Event("resize")); mine = false; }; // rows on the page fit themselves to the new width
    // Saving: only the last choice counts. Until it's really saved, nothing that comes back from the storage may change the menu
    let chosen = null, saving = false;
    const save = async () => {
        if (saving) return; saving = true;
        try { for (let last = null; chosen !== null && last !== chosen;) { last = chosen; const s = (await chrome.storage.local.get("settings")).settings || {}; if (last !== chosen) continue; await chrome.storage.local.set({ settings: { ...s, general: { ...(s.general || {}), menuClosed: last } } }); } } catch { /* still remembered in this page's own copy */ }
        saving = false; chosen = going; // nothing left to save, unless it's sliding again
    };
    // The slide. The press itself does only two things: the arrow turns, and menu, arrow and page are handed to the browser in one go, so they start
    // at the same moment and move by themselves, even while the page is busy. Everything heavy comes later: when the menu closes, the page gets its
    // new width right after the first picture of the slide, on the same clock, so nobody sees it happen. When it opens, after the slide
    let spot = null, going = null, ends = 0, slides = [], clipped = null, run = null;
    const left = n => n.getBoundingClientRect().left, wide = () => html.getAttribute(PAGE) === "wide";
    const mains = () => { const main = document.querySelector("main.container-main"), foot = document.querySelector("footer.container-footer"); return [[main, main?.querySelector(":scope > .content")], [foot]].filter(p => p[0]).map(([node, seen]) => ({ node, seen: seen || node })); };
    // where something on the page will be with the new width: beside the menu, or half of that when it's in the middle of the page
    const shift = ({ node, seen }, shut) => { const edge = menus[0].offsetWidth, by = shut ? -edge : edge; if (seen === node) return by; const o = node.getBoundingClientRect(), i = seen.getBoundingClientRect(), free = o.width - i.width; return free < 2 || Math.abs(i.left - o.left - free / 2) > 2 ? by : by + Math.max(0, free - by) / 2 - free / 2; };
    // What sits on the right side of the page (a row's next button, "See all", the search box, My Playtime) stays there while the rest slides
    const pins = () => {
        const main = document.querySelector("main.container-main"), out = []; if (!main) return out; const M = main.getBoundingClientRect();
        const look = (box, deep) => { for (const n of box.children) {
            const r = n.getBoundingClientRect(), off = M.right - r.right, mine = n.classList.contains("rxplay"); if (!r.width || !r.height || r.top > innerHeight || r.bottom < 0) continue;
            if (off > -2 && off < 64 && r.left > M.left + (mine ? 100 : M.width * .45) && (mine || !n.querySelector("img")) && getComputedStyle(n).display !== "inline") out.push({ node: n, x: r.left });
            else if (deep < 14 && r.width > M.width * .6 && !/^[UO]L$/.test(n.tagName)) look(n, deep + 1);
        } };
        look(main, 0); return out;
    };
    // no scroll bar at the bottom while the page is still to the right
    const clip = on => { if (clipped) { clipped.style.removeProperty("overflow-x"); clipped = null; } if (on) { const box = document.querySelector("main.container-main")?.parentElement; if (box && !box.style.overflowX) { clipped = box; box.style.overflowX = "clip"; } } };
    // x = how far the menu is out: 0 open, minus its width closed. Everything that moves is worked out from that one number
    const now = () => run ? run.from + (run.to - run.from) * (run.clock.effect.getComputedTiming().progress ?? 0) : closed() ? -(menus[0]?.offsetWidth || 0) : 0;
    // Everything on the screen has two real places: with the menu open and with it closed. Both are measured, never guessed (compare), and the slide goes
    // exactly from one to the other, so nothing is left to jump when the page takes its new layout
    const steps = few => { const { E, list, still, extra, shut } = run, own = x => shut ? x + E : x, w = wide(), page = p => x => w ? -p.D * (1 + x / E) : -p.D * x / E, main = list[0]?.node.tagName === "MAIN" ? page(list[0]) : null;
        return [[menus[0], own], [arrow, x => own(x) * (E - 1) / E], ...list.map(p => [p.node, page(p)]), ...(main ? still.map(p => [p.node, x => -main(x)]) : []), ...(w && !few ? extra.map(p => [p.node, x => p.dx * (1 + x / E), x => p.dy * (1 + x / E), x => 1 + (p.s - 1) * (1 + x / E)]) : [])]; };
    const slide = at => ([node, x, y, size]) => { const at2 = v => ({ translate: x(v) + "px " + (y ? y(v) : 0) + "px", ...(size ? { scale: String(size(v)), transformOrigin: "0 0" } : {}) }), a = node.animate([at2(run.from), at2(run.to)], { duration: TIME, easing: EASE, fill: "both" }); if (at != null) a.startTime = at; return a; };
    const start = (at, few) => { const old = slides; slides = steps(few).map(slide(at)); run.clock = slides[0]; old.forEach(a => a.cancel()); return slides; };
    const places = nodes => nodes.map(n => { const r = n.getBoundingClientRect(); return { x: r.left, y: r.top + scrollY, w: r.width }; });
    // open and shut: where everything is in the two layouts. The page itself moves as far as most things on it, whatever moves differently gets the rest on top
    const compare = (list, nodes, still, open, shut) => {
        const L = list.length, S = L + still.length, by = nodes.map((n, k) => open[S + k].x - shut[S + k].x).sort((a, b) => a - b), most = by.length > 2 ? by[by.length >> 1] : null;
        list.forEach((p, k) => { p.D = -(k === 0 && most !== null ? most : open[k].x - shut[k].x); }); const stay = still.filter((p, k) => Math.abs(open[L + k].x - shut[L + k].x) < 2), D = list[0] ? -list[0].D : 0, extra = [];
        [...still.map(p => p.node), ...nodes].forEach((node, k) => { const a = open[L + k], b = shut[L + k]; if (k < still.length && stay.includes(still[k])) return; const dx = a.x - b.x - D, dy = a.y - b.y, s = node.querySelector("img") && b.w > 20 && a.w > 20 ? a.w / b.w : 1; if (Math.abs(dx) > .4 || Math.abs(dy) > .4 || Math.abs(s - 1) > .004) extra.push({ node, dx, dy, s }); });
        return { still: stay, extra };
    };
    // Off screen: a page can hold thousands of games, and the browser would draw and lay out all of them before anything moves. What nobody can see is
    // set aside as soon as the mouse is on the arrow (it keeps its size, so nothing on the screen moves) and is only drawn again when
    // you scroll near it: all of it back at once would be a lag spike right after the slide. A little in every frame, as much as fits in 6 ms
    let skipped = [], far = null, waking = 0, many = 4;
    const find = () => {
        const main = document.querySelector("main.container-main"), out = [], H = innerHeight; if (!main) return out;
        const look = (box, deep) => { for (const n of box.children) { const r = n.getBoundingClientRect(); if (!r.height) continue; if (r.top > H + 200 || r.bottom < -200) { if (!n.style.contentVisibility && !n.style.containIntrinsicSize) out.push([n, r.width, r.height]); } else if (deep < 14 && (r.bottom > H + 200 || r.top < -200)) look(n, deep + 1); } };
        look(main, 0); return out;
    };
    const paced = (part, each) => { const t = performance.now(); part.forEach(each); part[0]?.nodeType ? part[0].getBoundingClientRect() : part[0]?.[0].getBoundingClientRect(); many = performance.now() - t < 6 ? Math.min(many * 2, 128) : Math.max(1, many >> 1); };
    const hide = ([n, w, h]) => { n.style.containIntrinsicSize = w + "px " + h + "px"; n.style.contentVisibility = "hidden"; skipped.push(n); }, back = n => { n.style.removeProperty("content-visibility"); n.style.removeProperty("contain-intrinsic-size"); };
    const skip = all => { cancelAnimationFrame(waking); if (!far) far = find(); if (all) { far.splice(0).forEach(hide); return; } if (far.length) paced(far.splice(0, many), hide); if (far.length) waking = requestAnimationFrame(() => skip()); };
    const asleep = new IntersectionObserver(list => { for (const { target: n, isIntersecting } of list) if (isIntersecting) { asleep.unobserve(n); dozing.delete(n); if (!skipped.includes(n)) back(n); } }, { rootMargin: "900px 0px" }), dozing = new Set(); // it comes near the screen: exactly as Roblox made it again
    const doze = n => { if (!n.isConnected) return back(n); n.style.contentVisibility = "auto"; dozing.add(n); asleep.observe(n); };
    const wake = all => { cancelAnimationFrame(waking); far = null; if (all) { skipped.splice(0).forEach(back); asleep.disconnect(); dozing.forEach(back); dozing.clear(); return; } skipped.splice(0, 8).forEach(doze); if (skipped.length) waking = requestAnimationFrame(() => wake()); };
    // The page fits itself to its new width: games get another place or size. They glide there instead of jumping
    const GLIDE = 240, glides = new Map(); let watching = 0, eyes = null;
    const units = (skipThese = run ? run.still : []) => {
        const main = document.querySelector("main.container-main"), out = []; if (!main) return out; const W = main.offsetWidth, no = new Set(skipThese.map(p => p.node));
        const look = (box, deep) => { for (const n of box.children) { if (no.has(n)) continue; const r = n.getBoundingClientRect(); if (!r.width || !r.height || r.bottom < -100 || r.top > innerHeight + 100) continue; if (!n.firstElementChild || r.width < W * .4 || deep > 14) out.push(n); else look(n, deep + 1); } };
        look(main, 0); return out;
    };
    // where it belongs, without a glide that's still going on
    const spotOf = n => { const v = n.getBoundingClientRect(), g = glides.get(n), left = g ? 1 - (g.a.effect.getComputedTiming().progress ?? 1) : 0; return { x: v.left, y: v.top, w: v.width, toX: v.left - (g ? g.dx * left : 0), toY: v.top - (g ? g.dy * left : 0), toW: g ? v.width / (1 + (g.s - 1) * left) : v.width }; };
    const glide = (n, was, is) => {
        const size = !!n.querySelector("img") && was.w > 20 && is.toW > 20 ? was.w / is.toW : 1, dx = was.x - is.toX, dy = was.y - is.toY; glides.get(n)?.a.cancel(); glides.delete(n);
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(size - 1) < .005) return;
        const a = n.animate({ translate: [dx + "px " + dy + "px", "0px 0px"], scale: [String(size), "1"], transformOrigin: ["0 0", "0 0"] }, { duration: GLIDE, easing: "cubic-bezier(.2,0,.2,1)" }), g = { a, dx, dy, s: size }; glides.set(n, g); a.finished.then(() => { if (glides.get(n) === g) glides.delete(n); }, () => { });
    };
    const picture = () => new Map(units().map(n => [n, spotOf(n)]));
    const smooth = (before, change) => { change(); const list = [...before].filter(([n]) => n.isConnected).map(([n, was]) => { const g = glides.get(n); g?.a.cancel(); glides.delete(n); return [n, was]; }).map(([n, was]) => [n, was, spotOf(n)]); list.forEach(([n, was, is]) => glide(n, was, is)); };
    // Roblox's own work comes a moment after the new width. Looked at right before every picture, so a jump is never seen
    const watch = () => {
        cancelAnimationFrame(watching); eyes?.disconnect(); if (matchMedia("(prefers-reduced-motion: reduce)").matches) return; const until = performance.now() + 1200, main = document.querySelector("main.container-main"); if (!main) return;
        const rel = () => { const M = main.getBoundingClientRect(), out = new Map(); for (const [n, p] of picture()) out.set(n, { x: p.x - M.left, y: p.y - M.top, w: p.w, toX: p.toX - M.left, toY: p.toY - M.top, toW: p.toW }); return out; };
        let last = rel(); const check = () => {
            const is = rel(), gone = [...last].filter(([n]) => !n.isConnected).map(([, p]) => p);
            for (const [n, p] of is) { const was = last.get(n); if (was) { if (Math.abs(was.toX - p.toX) > 1 || Math.abs(was.toY - p.toY) > 1 || Math.abs(was.toW - p.toW) > 1) glide(n, was, p); } else if (last.size && n.querySelector("img") && !gone.some(g => Math.abs(g.x - p.x) < 3 && Math.abs(g.y - p.y) < 3) && !known2.has(n)) n.animate({ opacity: [0, 1] }, { duration: 160, easing: "ease-out" }); known2.add(n); }
            last = is;
        }, known2 = new WeakSet(last.keys());
        eyes = new ResizeObserver(check); eyes.observe(main); for (const n of last.keys()) eyes.observe(n);
        const frame = () => { check(); if (performance.now() < until) watching = requestAnimationFrame(frame); else eyes.disconnect(); }; watching = requestAnimationFrame(frame);
    };
    const stop = () => { clearTimeout(ends); slides.forEach(a => a.cancel()); slides = []; run = null; };
    const finish = () => { if (going === null) return; const shut = going, late = wide() !== shut; if (late) skip(true); const before = late && !document.hidden ? picture() : new Map(); going = null; smooth(before, () => { page(shut); stop(); clip(false); html.removeAttribute(MOVES); }); remember(shut); document.dispatchEvent(new Event("roblarx:menu-done")); if (late) { watch(); resize(); } save(); cool(); };
    // The menu closes: the page's new width, while it's already sliding. The new slides get the old ones' start time, so they're at the same spot
    const widen = () => {
        const at = run.clock.startTime; slides.slice(2).forEach(a => a.cancel()); if (run.exact) { skip(true); clip(true); page(true); start(at); return; }
        const { list, still } = run, nodes = units(), all = [...list.map(p => p.seen), ...still.map(p => p.node), ...nodes], open = places(all);
        skip(true); clip(true); page(true); Object.assign(run, compare(list, nodes, still, open, places(all))); start(at);
    };
    // What moves, how far, and what stays put on the right. Measured while the mouse is on the arrow, so the press doesn't have to
    // With the mouse on the arrow there's time to measure both layouts (exact), so the press has nothing left to work out. Without it (keyboard, touch): only what's needed to start
    let known = null; const measure = both => {
        const w = wide(), list = mains(), still = pins(); if (!w && !both) return { w, t: performance.now(), list: list.map(p => ({ ...p, D: shift(p, true) })), still, extra: [] };
        const nodes = units(still), all = [...list.map(p => p.seen), ...still.map(p => p.node), ...nodes], here = places(all), y = scrollY; page(!w); const there = places(all); page(w); if (scrollY !== y) scrollTo({ top: y, behavior: "instant" }); // nobody sees this: there's no picture in between
        return { w, t: performance.now(), list, exact: true, ...compare(list, nodes, still, w ? there : here, w ? here : there) };
    };
    const go = shut => {
        const E = menus[0].offsetWidth, w = wide(), from = now(); // pressed again halfway: on from where it is now
        const { list, still, extra, exact } = run || (known && known.w === w && performance.now() - known.t < 2000 ? known : measure()); known = null;
        clearTimeout(ends); cancelAnimationFrame(waking); going = chosen = shut; html.setAttribute(MOVES, ""); state(shut); turn(shut); if (w) clip(true);
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) return finish();
        run = { E, shut, from, to: shut ? -E : 0, list, still, extra, exact }; const lite = w && from === -E && extra.length > 0; let mine = start(null, lite); // they haven't moved yet in the first picture: they join right after it, so the press starts as fast as it can
        ends = setTimeout(finish, 6000); // a tab nobody looks at never starts sliding. Long, so a slow moment is never cut off before it starts
        const over = () => { const these = slides; these[0].finished.then(() => { if (slides === these) finish(); }, () => { /* pressed again */ }); };
        mine[0].ready.then(() => {
            if (slides !== mine) return; clearTimeout(ends); ends = setTimeout(finish, TIME + 1000); /* in case the browser never says they're there */ remember(shut);
            if (lite) { const all = steps(); slides = mine = [...mine, ...all.slice(all.length - extra.length).map(slide(run.clock.startTime))]; }
            if (shut && !wide()) { widen(); setTimeout(() => { if (closed() === shut) { watch(); resize(); } }, 50); /* the rows' own work, once it's sliding */ }
            over();
        }, () => { /* pressed again */ });
    };
    // The mouse is on the arrow, or still on the spot that was pressed: everything is made ready to move, so the press has nothing left to wait for
    let warm = 0, again = 0; const READY = "data-roblarx-menu-ready";
    const ready = () => { clearTimeout(warm); warm = 0; if (going !== null) return; html.setAttribute(READY, ""); skip(); known = measure(true); };
    const cool = () => { clearTimeout(warm); warm = setTimeout(() => { warm = 0; if (going !== null) return; html.removeAttribute(READY); wake(); }, spot ? 3000 : 400); if (spot) { clearTimeout(again); again = setTimeout(() => { if (spot && going === null && !document.hidden) ready(); }, 1400); } }; // the mouse is still there after a press: ready for the next one, once the page rests
    arrow.addEventListener("pointerenter", ready); arrow.addEventListener("pointermove", () => { if (going === null && (warm || !far || !known || performance.now() - known.t > 1000)) ready(); }); arrow.addEventListener("pointerleave", cool);
    // Pressing. Buttons in the menu only work when it's fully open and stands still. While it's closed or moving, a press where the arrow is, was
    // or goes only opens or closes it. The same for the spot that was pressed, until the mouse has really left it: the menu slides under the
    // mouse, so the next press there would hit whatever button ended up under it
    let eat = false;
    const near = (e, x, y, w, h) => e.clientX >= x - w && e.clientX <= x + w && e.clientY >= y - h && e.clientY <= y + h;
    const forArrow = e => { if (e.target === arrow || arrow.contains(e.target)) return true; if (spot && near(e, spot.x, spot.y, 12, 12)) return true; if (going === null) return false; const y = innerHeight / 2, edge = menus[0]?.offsetWidth || 0; return near(e, 10, y, 16, 32) || near(e, edge + 10, y, 16, 32); };
    const inMenu = e => !!menus[0]?.contains(e.target), rests = () => going === null && !closed(), here = () => arrow.classList.contains("is-here") && getComputedStyle(arrow).display !== "none";
    const block = e => { e.preventDefault(); e.stopImmediatePropagation(); };
    const pressed = e => {
        eat = false; if (!e.isTrusted || !here()) return;
        if (forArrow(e)) { eat = true; block(e); if (e.button === 0) { spot = { x: e.clientX, y: e.clientY }; go(!closed()); } }
        else if (inMenu(e) && !rests()) { eat = true; block(e); }
    };
    const after = e => { if (e.type === "click" && e.detail === 0) return; /* the keyboard */ if (eat || (here() && inMenu(e) && !rests())) block(e); if (e.type === "click" || e.type === "auxclick") eat = false; };
    const left12 = e => { if (spot && going === null && !near(e, spot.x, spot.y, 12, 12)) { spot = null; cool(); } }, forget = () => { spot = null; }, awake = () => { known = null; if (skipped.length && going === null) { cancelAnimationFrame(waking); far = null; skipped.splice(0).forEach(doze); } }; // scrolling: everything has to be there
    const AFTER = ["mousedown", "pointerup", "mouseup", "click", "auxclick", "dragstart"];
    addEventListener("pointerdown", pressed, true); AFTER.forEach(t => addEventListener(t, after, true)); addEventListener("pointermove", left12, { capture: true, passive: true }); addEventListener("wheel", forget, { capture: true, passive: true }); addEventListener("scroll", awake, { capture: true, passive: true }); addEventListener("keydown", forget, true);
    arrow.addEventListener("click", () => go(!closed())); // the keyboard: a mouse press was handled above and never gets here
    addEventListener("pagehide", finish);
    let fast = null; try { fast = localStorage.getItem(FAST); } catch { /* storage is off */ }
    show(fast === "closed");
    // Open until someone closes it. After that it's how they left it, open or closed; nothing saved here never undoes that
    const take = s => { settings = s; const shut = settings?.general?.menuClosed; if (typeof shut !== "boolean") return; if (chosen === null && shut !== closed()) { show(shut); resize(); } };
    chrome.storage.local.get("settings").then(r => take(r.settings));
    const changed = (c, area) => { if (area === "local" && c.settings) take(c.settings.newValue); }; chrome.storage.onChanged.addListener(changed);
    const put = () => { if (document.body && arrow.parentNode !== document.body) { document.querySelectorAll(".roblarx-menu-arrow").forEach(n => n.remove()); document.body.append(arrow); } };
    // The arrow looks like the menu: its background, its line, its text color, and always on top of it. Only there when the menu is
    let drawing = 0, later = 0;
    const solid = c => c && c !== "transparent" && !/^rgba\(.*, 0\)$/.test(c);
    const paint = () => {
        drawing = 0; const menu = menus[0]; arrow.classList.toggle("is-here", !!menu); if (!menu) return;
        let bg = "", z = 900; for (let n = menu; n; n = n.parentElement) { const s = getComputedStyle(n); if (!bg && solid(s.backgroundColor)) bg = s.backgroundColor; z = Math.max(z, (+s.zIndex || 0) + 1); }
        const s = getComputedStyle(menu), item = menu.querySelector("a, span") || menu, wide = menu.offsetWidth, look = { bg, line: parseFloat(s.borderRightWidth) > 0 && solid(s.borderRightColor) ? s.borderRightColor : "", text: getComputedStyle(item).color, z: String(Math.min(z, 2147483000)), edge: wide > 100 ? menu.offsetLeft + wide + "px" : "" };
        for (const [k, v] of Object.entries(look)) if (v && arrow.style.getPropertyValue("--rx-menu-" + k) !== v) arrow.style.setProperty("--rx-menu-" + k, v);
    };
    const paintSoon = () => { if (!later) { drawing = requestAnimationFrame(paint); later = setTimeout(() => { later = 0; if (going === null) paint(); else paintSoon(); }, 900); } }; // and once more when a color fade is over
    const colors = new MutationObserver(paintSoon), waiting = new MutationObserver(() => { if (menus.length) { waiting.disconnect(); paintSoon(); } });
    const begin = () => { put(); paintSoon(); colors.observe(html, { attributes: true, attributeFilter: ["class"] }); colors.observe(document.body, { attributes: true, attributeFilter: ["class"] }); if (!menus.length) waiting.observe(document.body, { childList: true, subtree: true }); };
    const check = setInterval(() => { if (document.body && !document.hidden) { put(); if (!!menus.length !== arrow.classList.contains("is-here")) paintSoon(); } }, 2000);
    const sized = () => { if (!mine) paintSoon(); }; addEventListener("resize", sized); // our own resize changes nothing about the menu's colors
    if (document.body) begin(); else document.addEventListener("DOMContentLoaded", begin, { once: true });
    document.addEventListener("roblarx:bye", () => { document.removeEventListener("DOMContentLoaded", begin); finish(); removeEventListener("pagehide", finish); removeEventListener("pointerdown", pressed, true); AFTER.forEach(t => removeEventListener(t, after, true)); removeEventListener("pointermove", left12, true); removeEventListener("wheel", forget, true); removeEventListener("scroll", awake, true); cancelAnimationFrame(waking); wake(true); cancelAnimationFrame(watching); eyes?.disconnect(); glides.forEach(g => g.a.cancel()); clearTimeout(again); clearTimeout(warm); html.removeAttribute(READY); removeEventListener("keydown", forget, true); clearInterval(check); clearTimeout(later); cancelAnimationFrame(drawing); colors.disconnect(); waiting.disconnect(); removeEventListener("resize", sized); try { chrome.storage.onChanged.removeListener(changed); } catch { /* already gone */ } arrow.remove(); }, { once: true }); // the menu stays as it is; the new version puts its own arrow
})();
