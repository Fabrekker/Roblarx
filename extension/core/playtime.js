// Account-local personal playtime. Keep imported totals separate from measured time.
(function (root) {
    const DAY = 86400000, HOUR = 3600000;
    const valid = id => /^[1-9]\d{0,18}$/.test(String(id));
    const empty = name => ({ name, hours: 0, ms: 0, last: 0, recent: {} });
    function seed(state, snapshot) {
        if (!snapshot || state.imported || !Array.isArray(snapshot.games)) return state;
        const next = { ...state, games: { ...state.games } };
        for (const g of snapshot.games) {
            if (!valid(g.placeId) || !Number.isSafeInteger(g.displayedHours) || g.displayedHours < 0 || typeof g.name !== "string") continue;
            const row = next.games[g.placeId] || empty(g.name.slice(0,160));
            next.games[g.placeId] = { ...row, hours: Math.max(row.hours, g.displayedHours) };
        }
        next.imported = true; next.importedAt = Date.now(); // the imported hours already hold everything before this
        return next;
    }
    // Hours from another counter (RoPro): rows = { id, name, minutes }. Off = its total already holds the time Roblarx counted, on = that comes on top.
    // It never makes a total smaller, and doing it again changes nothing. undo = the numbers from before, for untransfer
    // alt = the hours are another account's: they come on top of this one's. What each alt already gave is kept (alts), so only new hours get added
    function transfer(state, rows, onTop, now, alt) {
        const alts = state.alts || {}, share = { ...(alt ? alts[alt] : null) }, given = id => Object.values(alts).reduce((n, a) => n + (a[id] || 0), 0) / 60;
        const games = { ...state.games }, undo = { games: {}, importedAt: state.importedAt || 0 }; let count = 0;
        for (const r of rows || []) {
            if (!valid(r?.id) || !Number.isSafeInteger(r.minutes) || r.minutes < 1 || r.minutes > 6e6 || typeof r.name !== "string" || Object.hasOwn(undo.games, r.id)) continue;
            const old = games[r.id], row = old || empty(r.name.slice(0,160)), others = given(r.id), hours = alt ? row.hours + (r.minutes - (share[r.id] || 0)) / 60 : (r.minutes*60000 - (onTop ? 0 : row.ms)) / HOUR + others;
            if (!(hours > row.hours + 1e-6)) continue;
            if (alt) share[r.id] = r.minutes;
            undo.games[r.id] = old ? old.hours : null; games[r.id] = { ...row, hours }; count++;
        }
        if (!count) return { state, undo, count };
        if (alt) { undo.alts = state.alts || null; return { state: { ...state, games, alts: { ...alts, [alt]: share } }, undo, count }; }
        return { state: { ...state, games, ...(onTop ? {} : { importedAt: now }) }, undo, count }; // importedAt: what the helper still finds from before now is in there already
    }
    // Did the other counter run at the same time? month = its last 30 days. true = it has at least half of what Roblarx counted in those days,
    // so its total holds that time already. false = it was off, so both get added up. null = nothing to go by
    function sameTime(state, month, now) {
        const theirs = new Map((month || []).map(g => [g.id, g.minutes * 60000])); let mine = 0, both = 0;
        for (const g of list(state, "month", now)) { mine += g.total; both += Math.min(g.total, theirs.get(g.id) || 0); }
        return mine < 600000 ? null : both >= mine / 2;
    }
    function untransfer(state, undo) {
        const games = { ...state.games };
        for (const [id, hours] of Object.entries(undo?.games || {})) {
            if (!games[id] || hours !== null && !(Number.isFinite(hours) && hours >= 0)) continue;
            if (hours === null && !games[id].ms && !games[id].last) delete games[id]; else games[id] = { ...games[id], hours: hours || 0 };
        }
        const next = { ...state, games }; if (undo?.alts) next.alts = undo.alts; else if (undo?.alts === null) delete next.alts;
        if (undo?.importedAt > 0) next.importedAt = undo.importedAt; else delete next.importedAt;
        return next;
    }
    const LIVE_LIMIT = 15000, BREAK = 180000;
    // When the last session began, for games saved before that was written down: the time played in each hour shows it.
    // Back from the end for as long as the hours follow each other without a hole. 0 = not known
    function began(g) {
        if (!g.last || !g.recent) return 0;
        let at = g.last;
        for (let h = Math.floor((g.last - 1) / HOUR); g.recent[h] > 0; h--) {
            at = Math.max(h * HOUR, at - g.recent[h]);
            if (at - h * HOUR > 60000) break; // it started inside this hour
            at = h * HOUR;
        }
        return at < g.last ? at : 0;
    }
    const session = g => ({ from: g.from || began(g), to: g.last });
    // How long that session was: the same as the times under the game
    const lasted = g => { const s = session(g); return s.from ? Math.max(0, s.to - s.from) : 0; };
    function elapsed(state,id,now) {
        return state.place===id && state.at ? Math.max(0,Math.min(LIVE_LIMIT,now-state.at)) : 0;
    }
    function sample(state, p, now) {
        if (state.at && now <= state.at) return state;
        const place = p?.userPresenceType === 2 && !p.isRestricted && valid(p.rootPlaceId || p.placeId) ? String(p.rootPlaceId || p.placeId) : "";
        // A fresh explicit exit closes the final short interval. Never extend stale or restricted data.
        if (state.place && !place && !p?.isRestricted && [0,1,3].includes(p?.userPresenceType)
            && state.games?.[state.place] && now-state.at<=LIVE_LIMIT) {
            const closed=sample(state,{userPresenceType:2,rootPlaceId:state.place},now);
            return {...closed,place:""};
        }
        const games = { ...state.games }; let did = state.did || [];
        if (place) {
            const old = games[place] || empty("");
            // from = when this session began. Out for more than 3 minutes = a new session, from 0. Shorter is a server or sub-place switch, or a lost connection
            const from = old.last && now - old.last <= BREAK ? old.from || began(old) || old.last : now;
            const row = games[place] = { ...old, from, recent: { ...old.recent }, last: now, name: p.lastLocation || old.name || "Roblox game" };
            // Count only consecutive observations of this game. Never fill a browser shutdown or an unknown interval.
            if (state.place === place && state.at && now - state.at <= 180000) {
                row.ms += now - state.at;
                const end = did[did.length-1]; // which times were counted here, so what the helper adds is never counted twice
                did = end && end[0] === place && end[2] >= state.at-1 ? [...did.slice(0,-1), [place, end[1], now]] : [...did.filter(d => d[2] > now-31*DAY), [place, state.at, now]];
                for (let t = state.at; t < now;) {
                    const bucket = Math.floor(t/HOUR), end = Math.min(now,(bucket+1)*HOUR);
                    row.recent[bucket] = (row.recent[bucket] || 0) + end-t;
                    t = end;
                }
            }
            for (const k in row.recent) if (+k*HOUR < now-31*DAY) delete row.recent[k];
        }
        return { ...state, games, at: now, place, ...(did.length ? { did } : {}) };
    }
    // What was played while the browser was closed: sessions from the helper ({ place, name, from, to, live }). Only the time that's
    // missing gets added, hour by hour, so taking in the same sessions again changes nothing. A session that went on all along keeps its real start
    function fill(state, rows, now) {
        const since = Math.max(now-31*DAY, state.importedAt || 0), by = {};
        for (const r of rows || []) {
            const a = Math.max(since, +r.from), z = Math.min(now, +r.to);
            if (!valid(r.place) || !(z > a)) continue;
            const g = by[r.place] ||= { name: "", spans: [], live: 0 };
            g.spans.push([a, z]); g.name = r.name || g.name; if (r.live) g.live = Math.max(g.live, z);
        }
        let next = state;
        for (const [place, { name, spans, live }] of Object.entries(by)) {
            const all = [...spans, ...(state.did || []).filter(d => d[0] === place).map(d => [d[1], d[2]])].sort((x,y) => x[0]-y[0]), whole = [];
            for (const [a, z] of all) { const l = whole[whole.length-1]; if (l && a <= l[1]) l[1] = Math.max(l[1], z); else whole.push([a, z]); }
            const old = next.games?.[place] || empty(name || "Roblox game"), row = { ...old, recent: { ...old.recent } }, played = {}; let added = 0;
            for (const [a, z] of whole) for (let t = a; t < z;) { const h = Math.floor(t/HOUR), end = Math.min(z, (h+1)*HOUR); played[h] = (played[h] || 0) + end-t; t = end; }
            for (const [h, ms] of Object.entries(played)) { const miss = ms - (row.recent[h] || 0); if (miss >= 1000) { row.recent[h] = ms; row.ms += miss; added += miss; } }
            // The last session: everything with less than 3 minutes in between is one
            let chain = whole[whole.length-1].slice(); for (let i = whole.length-2; i >= 0 && chain[0]-whole[i][1] <= BREAK; i--) chain[0] = whole[i][0];
            const start = session(old).from;
            if (old.last && old.last >= chain[0]-BREAK && old.last <= chain[1]+BREAK) { row.from = start && start < chain[0] && chain[0]-old.last <= BREAK ? start : start && start >= chain[0] ? chain[0] : start || chain[0]; row.last = Math.max(old.last, chain[1]); }
            else if (chain[1] > (old.last || 0)) { row.from = chain[0]; row.last = chain[1]; }
            if (!added && row.last === old.last && (row.from || 0) === (old.from || 0)) continue;
            next = { ...next, games: { ...next.games, [place]: row } };
            if (added && live && (!next.place || next.place === place || now-(next.at || 0) > BREAK) && live > (next.at || 0)) next = { ...next, at: live, place }; // still in it: counting goes on from here
        }
        return next;
    }
    // Home knows when you came back from the game, seconds before Roblox says it was closed: that moment counts, not when the answer came.
    // Only a moment just now, and never before something already written down
    function moment(state, when, now) {
        if (!Number.isFinite(when) || when > now || now - when > LIVE_LIMIT) return now;
        return when > (state.at || 0) ? when : state.at - when < 2 ? state.at + 1 : now;
    }
    function list(state, view, now) {
        return Object.entries(state.games || {}).map(([id,g]) => {
            const ms = view === "month" ? Object.entries(g.recent).reduce((n,[k,v])=>n+(+k*HOUR>=now-30*DAY?v:0),0) : Math.round(g.hours*HOUR)+g.ms;
            return { ...g, id, total: ms };
        }).filter(g=>view==="recent"?g.last>0:g.total>0 || (g.last && g.last>=now-30*DAY))
          .sort((a,b)=>view==="recent"?b.last-a.last:b.total-a.total || b.last-a.last);
    }
    // Does RoPro have hours that aren't in here yet, and more of them? rows = what its list shows [{id, minutes}], days = its period (0 = all of it)
    function behind(state, rows, days, now) {
        const need = new Map(rows.map(r => [String(r.id), r.minutes*60000])), all = g => Math.round((g?.hours||0)*HOUR)+(g?.ms||0), games = state.games || {};
        const theirs = [...need.values()].reduce((n, v) => n+v, 0); // the two never count to the same minute: an hour or a tenth apart is the same
        if (![...need].some(([id, v]) => all(games[id]) < v-Math.max(HOUR, v/10))) return false;
        const ours = Object.entries(games).reduce((n, [id, g]) => n+Math.max(days ? Object.entries(g.recent||{}).reduce((m, [k, v]) => m+(+k*HOUR>=now-days*DAY ? v : 0), 0) : all(g), Math.min(all(g), need.get(id)||0)), 0);
        return theirs > ours;
    }
    // Days without a record: since the last sign of life (at) until now, minus what the helper has. Only a day or longer counts.
    // What was blank before gets checked again too, so a helper that answers later still fills it
    function blanks(old, at, now, periods) {
        let open = [...(old || []), ...(at && now-at >= DAY ? [[at, now]] : [])];
        for (const [a, z] of periods || []) open = open.flatMap(([f, t]) => z <= f || a >= t ? [[f, t]] : [[f, Math.min(a, t)], [Math.max(z, f), t]]);
        return open.filter(([f, t]) => t-f >= DAY).slice(-12);
    }
    root.RoblarxPlaytime = { blanks, behind, seed, transfer, untransfer, sameTime, sample, fill, moment, list, elapsed, session, lasted };
})(globalThis);
