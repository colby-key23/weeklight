# Weeklight

A calm, focused planner for the work week, rebuilt from the Weeklight 1.0.26 Mac app as a project you own.

```
web/       The planner itself (HTML, CSS, JavaScript). Runs in any browser or inside the Mac app.
mac/       The Mac app: a small Swift window that shows web/, plus a build script.
service/   The connection service for Planning Center, Gmail and planner sync. You host it.
present/   Weeklight Present: church presentation software for Sunday slides (see below).
tools/     Release script, and the ProPresenter converter.
```

## What changed from 1.0.26

- Same screens, colors, features and saved data, plus automatic signed updates (below). Data keys in the browser are unchanged (`weeklight-planner-v1`, `weeklight-weekly-tasks-v1`, …).
- The scattered `releases/1.0.25` and `1.0.26` folders are merged into one readable source tree in `web/js`.
- The app no longer downloads new code from the internet each time it opens. It only runs what is in this folder.
- Fonts are bundled, so the planner looks right offline.
- The Mac app now opens web links in your browser instead of inside the planner window, and the "Disconnect" confirmation dialogs work.
- The connection service is new code that you host. Point the app at it in `web/js/config.js`.

## 1. Try the planner in a browser

Open `web/index.html` in Safari or Chrome. Data is saved in that browser.

## 2. Build the Mac app

On your Mac, with the Xcode command line tools installed (`xcode-select --install`):

```
cd mac
./build.sh
open ../build/Weeklight.app
```

The app keeps the bundle id `com.weeklight.planner`, the same as the old app, so WebKit should reuse the planner data you already have on this Mac. Quit the old app before opening the new one. If your data does not show up, open the old app, connect planner sync, then connect sync in the new app and it will pull everything across.

## Automatic updates

The Mac app checks this repository for a newer planner when it opens and every 4 hours. Updates arrive without reinstalling:

1. Change files in `web/` and raise `version` in `web/js/config.js`.
2. Run `node tools/release.mjs --key /path/to/update-signing-key.pem --notes "What changed"`.
3. Commit and push `updates/` with your changes.

Each update is a zip of `web/` signed with an Ed25519 key. The app checks the signature against the public key in `mac/Info.plist` before installing, so a changed or forged file is refused. Keep the private key out of this repository.

Updates cover the planner (everything in `web/`). Changes to the Mac app itself (`mac/`) still need a new download; raise `minAppVersion` in `web/js/config.js` when a planner update depends on them. Weeklight › Check for Updates… checks right away.

## 3. Set up the connection service

The service is a single Node.js program with no dependencies (Node 20 or newer). It needs a public HTTPS address because Planning Center and Google send you back to it after sign-in.

### Host it

The easiest way is Render, using the `render.yaml` in this repository: in Render choose **New → Blueprint**, pick this repository and click **Apply**. It needs Render's Starter plan (about $7 a month) because the service keeps its data on a small disk. Render fills in the public address by itself.

Other options:

Any host that runs Node or Docker and keeps a small data folder works, for example Render, Railway or Fly.io, or an always-on computer behind a tunnel such as Cloudflare Tunnel.

```
cd service
cp .env.example .env    # then fill it in
npm start               # or: docker build -t weeklight-service . && docker run -p 8787:8787 -v weeklight-data:/data --env-file .env weeklight-service
```

Keep `DATA_DIR` on persistent storage. It holds your sign-in tokens and synced planner data.

### Planning Center

1. Go to https://api.planningcenteronline.com/oauth/applications and create an application.
2. Redirect URI: `https://YOUR-SERVICE/oauth/callback`
3. Put the Client ID and Secret in `PCO_CLIENT_ID` and `PCO_CLIENT_SECRET`.

### Google (Gmail)

1. In Google Cloud console, create a project, enable the **Gmail API**, and set up the OAuth consent screen.
   - If your email is a Google Workspace account, choose **Internal**. That skips Google's review and sign-ins don't expire.
   - With a personal Gmail account, leave the app in **Testing** and add yourself as a test user. Google then asks you to sign in again every 7 days.
2. Create an OAuth client of type **Web application** with redirect URI `https://YOUR-SERVICE/google/oauth/callback`.
3. Put the Client ID and Secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. Set `OWNER_EMAIL` to your address so nobody else can connect.

The service asks only for read-only Gmail access. It never sends, deletes or changes email.

### Slack

1. Go to https://api.slack.com/apps → **Create New App** → **From an app manifest**, choose your workspace, and paste `service/slack-manifest.json` with `YOUR-WEEKLIGHT-SERVICE.onrender.com` replaced by your service's address.
2. Under **Basic Information → App Credentials**, copy the Client ID and Client Secret into `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET`.
3. Some workspaces need an admin to approve new apps; Slack will say so when you connect.

Weeklight reads your direct messages, group messages and @mentions from the last four weeks with your own Slack permissions. It never posts.

### Point the app at it

Edit `web/js/config.js`:

```js
serviceOrigin: 'https://YOUR-SERVICE',
```

Then rebuild the Mac app (`mac/build.sh`).

### Connect

- **Planning Center:** on the calendar page, click *Connect Planning Center*, sign in, copy the 8-letter code and paste it into the app.
- **Gmail and sync:** in *Request inbox*, click *Connect Gmail*, sign in, and paste the code. The same code also turns on planner sync for that device. Repeat on each device you use.

## Weeklight Present

Presentation software for running service slides on the projector, built around your Planning Center plans.

- **Opens your plan from Planning Center.** Pick an upcoming plan and its order of service appears, with headers, songs and other items. Sync again any time with ↻. The last plan is saved on the computer, so the service still runs if the internet drops.
- **Finds the slides for each song** by its CCLI number, then by title, in your song library. If a song isn't in the library but has lyrics in Planning Center, those are used. Planning Center's song order (Verse 1, Chorus, …) is followed when it's set.
- **Other items** (welcome, announcements, liturgy) can show a library presentation or the item's description from Planning Center. The choice is remembered for the item's title, so a weekly "Goodbye Slide" only needs setting once.
- **Audience screen and stage screen.** The audience screen is for the projector or TV; the stage screen is a confidence monitor with the current and next slide, a clock and your notes. Each opens in its own window: drag it to that display, then double-click it (or press F) for full screen. In Chrome, the audience screen opens on the second display by itself once you allow window placement.
- **Look:** font, size, colors, a background picture, text shadow, all capitals, and a lower-third layout for livestreams.
- **Keys:** → or Space next slide (continues into the next item), ← previous, Esc clear, B black.

### On the Mac mini (recommended)

**Weeklight Present.app** is a Mac app for macOS 13 (Ventura) or newer, on Apple silicon or Intel.

- When a projector or TV is connected, the audience screen fills it by itself (no menu bar, no pointer). With a third display, the stage screen fills that one; otherwise it opens as a window you can drag anywhere. Plugging a display in or out moves the screens to match.
- The Mac and its displays stay awake while the audience or stage screen is open.
- **Screens** menu: Show Audience Screen (⌘1), Show Stage Screen (⌘2), Close Audience and Stage Screens (⌥⌘W).
- Everything runs on the Mac itself. Only Planning Center needs the internet, and the last plan synced is kept for when the internet is down.
- Your song library stays in the app between launches.
- To connect Planning Center, click *Connect Planning Center*: sign-in opens in your web browser, then paste the one-time code into the app.

**Get it without building:** on GitHub, open the **Actions** tab → *Weeklight Present for Mac* → the latest green run → download **Weeklight-Present-mac** under *Artifacts*. Unzip it (twice: GitHub wraps the zip in another zip) and drag *Weeklight Present* into Applications. The first time, macOS blocks it because it isn't from the App Store or signed with an Apple Developer ID: open it once, then go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway** (on macOS 13 and 14 you can instead right-click the app and choose **Open**). If macOS says the app "is damaged", run `xattr -dr com.apple.quarantine "/Applications/Weeklight Present.app"` in Terminal once.

**Or build it** on a Mac with the Xcode command line tools (`xcode-select --install`):

```
mac/build-present.sh
open "build/Weeklight Present.app"
```

The Mac app gets plans through the service set in `present/js/config.js` (`serviceOrigin`). Rebuild the app after changing anything in `present/`.

### In a browser

Weeklight Present is also served by the connection service at **https://YOUR-SERVICE/present/** (for this project, https://weeklight-service.onrender.com/present/). Use Chrome or Edge on the computer that drives the projector. Pair it with Planning Center the same way as the planner: *Connect Planning Center*, sign in, paste the code. If you already paired the planner in the same browser on the same address, it is paired already.

To try it on your own computer: `cd service && npm start`, then open http://localhost:8787/present/.

With Docker, the image only holds `service/`, so mount the presenter: add `-v "$(pwd)/../present:/present" -e PRESENT_DIR=/present` to `docker run`.

### Bring in your ProPresenter songs

In **Library**, click *Import files…* or drop files onto the page. It reads:

| File | From |
| --- | --- |
| `.pro` | ProPresenter 7 |
| `.pro6`, `.pro5`, `.pro4` | ProPresenter 6, 5, 4 |
| `.probundle`, `.proplaylist`, `.pro6plx` | ProPresenter bundles and playlists (every presentation inside) |
| `.zip` | A zip of your whole ProPresenter library folder |
| `.txt` | Weeklight song files |

Conversion happens in the browser; files are not uploaded. Group names and colors, slide order, arrangements (the one selected in ProPresenter becomes the default), slide notes and CCLI details come across. Pictures and videos don't: Weeklight Present shows text slides on your chosen background. Songs already in the library (same CCLI number or title) are updated rather than duplicated.

Where to find the files on the ProPresenter computer:

- ProPresenter 7, Mac: `~/Documents/ProPresenter/Libraries/` (each library is a folder of `.pro` files). Windows: `Documents\ProPresenter\Libraries\`.
- ProPresenter 6: `~/Documents/ProPresenter6/` (`.pro6` files).

Zip the library folder and drop the zip in, or select all the files at once.

### Song files you can read

Every song is plain text, so you can read and edit it anywhere and nothing is locked in a format only one program understands. *Export .txt* saves one song; *Export all* saves the library as a zip of `.txt` files. The editor in Library uses the same text:

```
Title: Amazing Grace
Author: John Newton
CCLI: 22025
Order: Verse 1, Verse 2, Chorus, Verse 2

[Verse 1]
Amazing grace how sweet the sound
That saved a wretch like me

I once was lost but now am found
Was blind but now I see
// lines starting with // are notes only the operator sees

[Chorus]
...
```

A blank line starts a new slide, `[Name]` starts a group, `Order:` sets the order (add more with `Order (Short): …`), and `(blank)` makes an empty slide.

### Convert a whole library from the command line

On any computer with Node.js 20 or newer:

```
node tools/propresenter-to-text.mjs ~/Documents/ProPresenter/Libraries --out ~/Desktop/Weeklight\ Songs
```

It searches folders (and zips, bundles and playlists inside them) and writes one `Title.txt` per song, listing anything it skipped. Import the resulting folder's files into Library.

### Where the library lives

Songs, looks and choices are stored in the browser on that computer (IndexedDB). Use *Export all* as a backup, and to move the library to another computer (import the `.txt` files there).

## Service API (for reference)

| Route | Purpose |
| --- | --- |
| `GET /oauth/start`, `GET /oauth/callback` | Planning Center sign-in, shows a one-time code |
| `POST /api/pair` | Trade a Planning Center code for a device token |
| `GET /api/services/upcoming` | Upcoming plans across your service types (next 120 days) |
| `GET /api/services/plan?serviceType=…&plan=…` | One plan's items, with songs, CCLI numbers and arrangement lyrics (Weeklight Present) |
| `GET /present/` | Weeklight Present |
| `DELETE /api/disconnect` | Disconnect Planning Center on all devices |
| `GET /google/oauth/start`, `GET /google/oauth/callback` | Google sign-in, shows a one-time code |
| `POST /api/email/pair`, `POST /api/planner/pair` | Trade the Google code for Gmail and sync device tokens |
| `GET /api/email/suggestions` | Direct requests and invitations from the last 4 weeks |
| `DELETE /api/email/disconnect` | Disconnect Gmail |
| `GET /slack/oauth/start`, `GET /slack/oauth/callback` | Slack sign-in, shows a one-time code |
| `POST /api/slack/pair` | Trade the Slack code for a device token |
| `GET /api/slack/suggestions` | Requests from direct messages and @mentions in the last 4 weeks |
| `DELETE /api/slack/disconnect` | Disconnect Slack |
| `GET`/`PUT /api/planner/state` | Planner sync, with revision numbers to catch conflicts |

Run the tests with `npm test` in `service/` (they cover the service and the ProPresenter converter).
