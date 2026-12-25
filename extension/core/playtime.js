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
        next.imported = true;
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
        const games = { ...state.games };
        if (place) {
            const old = games[place] || empty("");
            // from = when this session began. Out for more than 3 minutes = a new session, from 0. Shorter is a server or sub-place switch, or a lost connection
            const from = old.last && now - old.last <= BREAK ? old.from || began(old) || old.last : now;
            const row = games[place] = { ...old, from, recent: { ...old.recent }, last: now, name: p.lastLocation || old.name || "Roblox game" };
            // Count only consecutive observations of this game. Never fill a browser shutdown or an unknown interval.
            if (state.place === place && state.at && now - state.at <= 180000) {
                row.ms += now - state.at;
                for (let t = state.at; t < now;) {
                    const bucket = Math.floor(t/HOUR), end = Math.min(now,(bucket+1)*HOUR);
                    row.recent[bucket] = (row.recent[bucket] || 0) + end-t;
                    t = end;
                }
            }
            for (const k in row.recent) if (+k*HOUR < now-31*DAY) delete row.recent[k];
        }
        return { ...state, games, at: now, place };
    }
    // Home knows when you came back from the game, seconds before Roblox says it was closed: that moment counts, not when the answer came.
    // Only a moment just now, and never before something already written down
    function moment(state, when, now) {
        if (!Number.isFinite(when) || when > now || now - when > LIVE_LIMIT) return now;
        return when > (state.at || 0) ? when : state.at - when < 2 ? state.at + 1 : now;
    }
    function list(state, view, now) {
        return Object.entries(state.games || {}).map(([id,g]) => {
            const ms = view === "month" ? Object.entries(g.recent).reduce((n,[k,v])=>n+(+k*HOUR>=now-30*DAY?v:0),0) : g.hours*HOUR+g.ms;
            return { ...g, id, total: ms };
        }).filter(g=>view==="recent"?g.last>0:g.total>0 || (g.last && g.last>=now-30*DAY))
          .sort((a,b)=>view==="recent"?b.last-a.last:b.total-a.total || b.last-a.last);
    }
    root.RoblarxPlaytime = { seed, sample, moment, list, elapsed, session, lasted };
})(globalThis);
