# Roblarx

Our own private browser extension for the Roblox website (Brave, Chrome, Edge - any Chrome-based browser).
Never published to a store; you load it yourself. 100% our own code.

## Tools
- **Home page**
  - **Connections row:** your connections in your order (drag anyone anywhere; everyone you placed stays put), then in
    game, online, offline. Live updates only change the dot and text. Uses Roblox's own font, heading and sizes so it fits in.
  - **Connection search:** filters the row as you type, by display name or username. Covers everyone, also past 200 people.
  - **Game card:** hover a friend for their game (picture, creator, about, players, likes, genre, updated), how
    long they've been playing (see Play time), which of your connections are in
    the same server or game (hover a face for the name + username), **Join** (only when you click it) and Pin / Unpin.
- **Connections page:** Pin buttons on each card, and a search box to pin anyone.

## Play time
Roblox never says when someone started playing, so `background.js` refreshes statuses every 2 minutes while the browser is open, also
without a Roblox tab (open tabs pass on what they see live). It shows whole hours ("about 3 h"), or minutes under an hour
when it saw them start. Missed the start? The last time they were seen off that game, and the newest badge they earned in it (looked up
once, when you hover them), narrow it down: "about 3 h" or "between 3 and 8 h". No clue: "at least 2 h", or nothing in the first hour.
Rejoining or changing server in the same game within 3 minutes doesn't restart it. Off switch: popup > Home > Game card. The Data tab shows when it last looked.

## Notifications
Settings > Notifications: pick people, then "Joins a game" / "Comes online". Quiet by default: a card at the top only while you're on Roblox,
for what happens right then. Optional: "Catch me up" (one card with who got on while you were away) and "Outside of Roblox" (Windows
notifications). The people you picked are checked every 10 seconds in the background, page or no page (others every 2 minutes). Bells next to people on Home and
the Connections page add / remove them.

## Popup
Tabs: Home, Connections, Look, Data (reopens on the last one). Every tool has its own on/off; an arrow opens its settings.
"Find a tool or setting" searches all tabs. Look = your own color for each status circle (in game, online, in Studio, offline;
themes never change those) and themes (Auto matches Roblox; Midnight, Ocean, Forest, Sunset, Rose, Mono,
Daylight, and Custom: pick 4 colors, the rest is worked out and text stays readable). "Color the Roblox website too": the theme also fills
Roblox's own color slots (styles/site.css, page/site-theme.js) - colors only, so nothing moves. Auto = Roblox as it is. Sticker art: our own drawings in popup/art.js.

## Install in Brave (first time)
1. Open `brave://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the folder this README is in.
4. Pin it: puzzle icon in the toolbar -> pin **Roblarx**.
5. Open roblox.com (signed in) once, so the popup knows your account.

## Updates keep your data
- Roblarx has a **fixed extension ID** (the `key` in manifest.json): fodiogmoifkkibmfgncojodknnpfobdo. Brave always treats it
  as the same extension, wherever the folder is, so saved data (pins, order, settings) stays.
- **Self-updating:** Brave runs Roblarx straight from this folder. background.js checks once a minute whether the
  `version` in manifest.json changed and reloads the extension; open Roblox tabs show a small "Roblarx updated - Refresh".
  **Every update must raise the version number** (0.2.0 -> 0.2.1 ...), or it won't reload by itself.
- Saved data has a `dataVersion`; if an update ever changes how data is saved, content.js converts the old data first.
- **Second copy:** your settings and order are also kept in roblox.com's own storage in this browser. If the extension was
  removed and added again, they come back by themselves the next time roblox.com opens. (A broken PC, or clearing
  roblox.com's site data and removing the extension, takes both: that's what the backup file is for.)
- **Back up / Restore** in the popup's Data tab: a JSON file with everything Roblarx saved (to Downloads).

## Is live working?
Open the popup's Data tab: it shows how many updates came **live** vs from the **backup check**. Live updates come from the connection the Roblox site already opens (the extension only listens to it).
If friend status never comes through live, the backup check (default every 10 s, 5-60 s) keeps the row current.

## Safety
- Only reads what you can already see. Never clicks, joins, chats or sends anything by itself; Join is a plain link to
  Roblox's own `roblox://userId=` that only works when you click it.
- **Lookups only, enforced in code** (`isAllowedRequest` in core/logic.js): any request that isn't on the short list of
  lookups is refused, so nothing can change your account. Never reads your password or login cookie.
- At most 60 requests a minute, one at a time with a short gap; if Roblox says "slow down" (429) it pauses (15 s, doubling up to 5 min).
- The backup check only runs while the Roblox tab is visible; the background check is about 1 request per 50 connections every
  2 minutes, and takes a 5+ minute break if Roblox says slow down.
- Nothing personal in the code. Your account ID, your order and a copy of your connections list live only in this
  browser's extension storage.

## How it's built (to add more features later)
- `manifest.json` - the extension's ID card (fixed ID key, version number).
- `background.js` - self-update check + play time / statuses while no Roblox tab is open.
- `core/net.js` - the one place every Roblox request goes through (page and background).
- `styles/themes.css` - the themes.
- `icons/` - our own icon (icon.svg = the drawing; 16/32/48/128 px PNGs made from it).
- `page/live-tap.js` - listens to the Roblox site's own live connection (read-only).
- `core/logic.js` - ordering + live-message logic (no browser APIs, tested).
- `core/schema.js` - every tab, tool and setting; the popup draws itself from here.
- `core/core.js` - saved data, settings, the gentle Roblox data helper, the live listener, page helpers.
- `features/friend-pins.js` - the Connections row, search and pins. `features/friend-card.js` - the game card.
- `content.js` - starts each feature on its pages.
- `popup/` - the popup.
- `styles/roblarx.css` - the look on roblox.com.

**New feature:** add an entry to `core/schema.js` (a new Roblox page = a new tab there), a file in `features/` that calls `Roblarx.feature({ id, matches, start })`
(start returns a stop function), and list the file in `manifest.json` before `content.js`.

## Tests
- `node test/logic.test.js` (ordering, pins, search, full list, game card texts, safety lock, your data).
- `node test/background.test.js` (the background check with a pretend browser).
- `node test/browser.test.js [folder for screenshots]` (Windows + Edge): uses the real extension code in a hidden window like a
  person would - search, hover, pin, switches, and losing all data on purpose.
- **Preview kit** (to see the real look before and after every visual change): `node test/preview/server.js`,
  then open http://127.0.0.1:8787/home (home row; add ?mode=light), /users/1/friends (Connections page), /popup/preview.html?theme=ocean
  (popup; any theme). It runs the REAL extension code on a fake page with made-up friends (test/preview/stubs.js).
  Screenshot without a window: `msedge --headless=new --window-size=1060,330 --screenshot=out.png http://127.0.0.1:8787/home`.
