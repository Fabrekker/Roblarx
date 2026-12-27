// The yearly recap's own record. Playtime keeps the hours for 31 days; this keeps a whole year per account, in "year:<account>:<year>",
// for good. Every time it's written from the hours Playtime has, never added up on top, so doing it again changes nothing
// { since, old: [games known before], names: { place: name }, d: { "0131": { place: [seconds, of those after 12 AM] } }, top: [seconds, place] }
(function (root) {
    const HOUR = 3600000, DAY = 86400000, FIRST = 2026;
    const P = () => root.RoblarxPlaytime, two = n => String(n).padStart(2, "0"), keyOf = (id, y) => `year:${id}:${y}`;
    // On Home from December 10 until the end of January 1, every year. Worked out from the date, so there's no list of years that runs out
    function showing(now) {
        const d = new Date(now), y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
        const year = m === 11 && day >= 10 ? y : m === 0 && day === 1 ? y - 1 : 0;
        return year >= FIRST ? year : 0;
    }
    const yearsIn = state => { const all = new Set(); for (const g of Object.values(state?.games || {})) { for (const k in g.recent || {}) all.add(new Date(k * HOUR).getFullYear()); } return [...all].sort(); };
    function fresh(state, year, before) {
        const games = Object.entries(state.games || {}), start = +new Date(year, 0, 1), old = new Set(before ? [...(before.old || []), ...Object.keys(before.names || {})] : []);
        let since = before ? before.since : Date.now();
        for (const [id, g] of games) {
            let now = 0; for (const [k, ms] of Object.entries(g.recent || {})) { if (!before) since = Math.min(since, k * HOUR); if (k * HOUR >= start) now += ms; }
            if (g.hours > 0 || g.ms - now > 60000) old.add(id);
            if (g.hours > 0) since = 0; // totals from before Roblarx: the history goes further back
        }
        return { since, old: [...old], names: {}, d: {}, top: [0, ""] };
    }
    function take(saved, state, year, before) {
        const was = saved?.d ? saved : fresh(state, year, before), next = { ...was, names: { ...was.names }, d: { ...was.d }, top: was.top || [0, ""] }, sum = {};
        for (const [id, g] of Object.entries(state.games || {})) {
            let any = false;
            for (const [k, ms] of Object.entries(g.recent || {})) {
                const at = new Date(k * HOUR); if (at.getFullYear() !== year || !(ms > 0)) continue;
                const day = two(at.getMonth() + 1) + two(at.getDate()), row = ((sum[day] ||= {})[id] ||= [0, 0]);
                row[0] += ms / 1000; if (at.getHours() < 5) row[1] += ms / 1000; any = true;
            }
            if (any && g.name) next.names[id] = g.name;
            const s = P().session(g), long = s.from ? Math.round((s.to - s.from) / 1000) : 0;
            if (long > next.top[0] && new Date(s.to).getFullYear() === year) next.top = [long, id];
        }
        for (const [day, games] of Object.entries(sum)) {
            const row = next.d[day] = { ...next.d[day] };
            for (const [id, [all, night]] of Object.entries(games)) { const o = row[id] || [0, 0]; row[id] = [Math.max(o[0], Math.round(all)), Math.max(o[1], Math.round(night))]; } // hours that are gone from Playtime by now stay counted
        }
        return next;
    }
    // Everything the recap shows. Seconds, games as place ids
    function sum(data, year) {
        const total = {}, months = Array(12).fill(0), monthGame = months.map(() => ({})), week = Array(7).fill(0), weekGame = week.map(() => ({})), night = {}, days = {}, first = {}, played = [], add = (o, k, n) => { o[k] = (o[k] || 0) + n; };
        for (const day of Object.keys(data?.d || {}).sort()) {
            const at = new Date(year, day.slice(0, 2) - 1, +day.slice(2), 12), m = at.getMonth(), w = at.getDay(); let any = 0;
            for (const [id, [s, n]] of Object.entries(data.d[day])) { if (!(s > 0)) continue; any += s; add(total, id, s); months[m] += s; add(monthGame[m], id, s); week[w] += s; add(weekGame[w], id, s); if (n) add(night, id, n); if (s >= 60) { add(days, id, 1); first[id] ||= +at; } }
            if (any >= 60) played.push([Math.round(at / DAY), day]);
        }
        const best = o => Object.keys(o).sort((a, b) => o[b] - o[a] || a - b)[0], games = Object.keys(total).sort((a, b) => total[b] - total[a] || a - b), all = months.reduce((a, b) => a + b, 0), month = months.indexOf(Math.max(...months)), day = week.indexOf(Math.max(...week));
        let run = [], streak = []; for (const p of played) { run = run.length && p[0] - run[run.length - 1][0] === 1 ? [...run, p] : [p]; if (run.length > streak.length) streak = run; }
        const inRun = {}; for (const [, d] of streak) for (const [id, [s]] of Object.entries(data.d[d])) add(inRun, id, s);
        const old = new Set(data?.old || []), weekend = {}; for (const w of [0, 6]) for (const [id, s] of Object.entries(weekGame[w])) add(weekend, id, s);
        const found = games.find(id => !old.has(id) && first[id] - (data.since || 0) > 14 * DAY); // only new when Roblarx was there before it
        // Not the whole year: Roblarx came later (or it's 2026, when it started keeping the year in December). Then the recap says since when
        const start = +new Date(year, 0, 1), day1 = played.length ? +new Date(year, played[0][1].slice(0, 2) - 1, +played[0][1].slice(2), 12) : 0, from = year === 2026 ? day1 : data?.since > start + 2 * DAY ? data.since : 0;
        const row = (kind, id, n) => id ? { kind, id, n } : null, late = best(night);
        return { year, from, total: all, games: games.slice(0, 5).map(id => ({ id, s: total[id] })), months, cards: [row("month", best(monthGame[month]), month), row("session", data?.top?.[1], data?.top?.[0]), row("day", best(weekGame[day]), day),
            row("night", late) || row("weekend", best(weekend)), row("new", found, total[found]) || row("often", best(days), days[best(days)]), row("streak", best(inRun), streak.length)].filter(Boolean), names: data?.names || {} };
    }
    // Is there enough for a recap? (what sum() gives)
    const enough = d => d.total >= 3600 && d.games.length > 0 && ["month", "session", "day", "streak"].every(k => d.cards.some(c => c.kind === k));
    // Recap Moments: every year of this account that has been shown, newest first. This year joins in on December 10
    const moments = (all, id, now) => Object.keys(all || {}).map(k => k.match(/^year:(\d+):(\d{4})$/)).filter(m => m && m[1] === String(id) && +m[2] >= FIRST && (+m[2] < new Date(now).getFullYear() || +m[2] === showing(now)))
        .map(m => sum(all[m[0]], +m[2])).filter(enough).sort((a, b) => b.year - a.year);
    root.RoblarxYear = { showing, yearsIn, take, sum, keyOf, enough, moments, FIRST };
})(globalThis);
