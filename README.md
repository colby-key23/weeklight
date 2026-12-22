# Weeklight

A calm, focused planner for the work week, rebuilt from the Weeklight 1.0.26 Mac app as a project you own.

```
web/       The planner itself (HTML, CSS, JavaScript). Runs in any browser or inside the Mac app.
mac/       The Mac app: a small Swift window that shows web/, plus a build script.
service/   The connection service for Planning Center, Gmail and planner sync. You host it.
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

## 2b. Build the iPhone and iPad app

The `ios/` folder is an Xcode project (iOS 17 or newer) that shows the same planner in a full-screen
web view. The planner files are copied in from `web/` when it builds, and it gets the same signed
planner updates as the Mac app (from `/updates/latest.json` on the service).

1. Open `ios/Weeklight.xcodeproj` in Xcode.
2. Click the Weeklight project, then the Weeklight target, then **Signing & Capabilities**, and pick your team.
3. Plug in your iPhone or iPad, choose it at the top of the window, and press Run (▶).

Google and Planning Center sign-in pages open in Safari; the planner notices when sign-in finishes.
On screens 700 points wide or less the planner uses a phone layout: a tab bar along the bottom and
the Calendar opening on one day (`js/features/phone-layout.js`).

## Automatic updates

The Mac app checks this repository for a newer planner when it opens and every 4 hours. Updates arrive without reinstalling:

1. Change files in `web/` and raise `version` in `web/js/config.js`.
2. Run `node tools/release.mjs --key /path/to/update-signing-key.pem --notes "What changed"`.
3. Commit and push `service/updates/` with your changes.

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

### Claude plans your week

Weeklight can ask Claude to plan the work week: blocks on the calendar with the tasks to do inside each one.
A draft arrives every Sunday at 3 PM (`TIME_ZONE`) and whenever you press *Plan my week*; nothing changes on
the calendar until you approve it.

1. At https://console.anthropic.com, create an account, add a payment method (set a monthly spend limit
   under **Limits**), and create an API key under **API keys**.
2. Put the key in `ANTHROPIC_API_KEY` on the service (in Render: **Environment**).
3. Optional: `PLAN_MODEL` picks the Claude model (default `claude-opus-5-5`).
4. Only the owner can use Claude planning (it spends the owner's API credit): `OWNER_EMAIL`, or a
   comma-separated `PLAN_EMAILS` list if set. Everyone else doesn't see the button.

When a task with a due date is added, Claude suggests a time for it. It may move Claude-planned
blocks that haven't started, but never meetings, locked blocks or blocks placed by hand, and nothing
changes until the suggestion is approved.

Claude sees your Weeklight calendar, tasks, reminders, yearly goals, your work hours and preferences, and
the Planning Center items you follow (from the Planning Center page's Filter).

### Point the app at it

Edit `web/js/config.js`:

```js
serviceOrigin: 'https://YOUR-SERVICE',
```

Then rebuild the Mac app (`mac/build.sh`).

### Connect

- **Planning Center:** each staff member opens the Planning Center page, clicks *Connect Planning Center*, signs in with their own Planning Center account, and pastes the 8-letter code into the app.
- **Gmail and sync:** in *Request inbox*, click *Connect Gmail*, sign in, and paste the code. The same code also turns on planner sync for that device. Repeat on each device you use.

## Service API (for reference)

| Route | Purpose |
| --- | --- |
| `GET /oauth/start`, `GET /oauth/callback` | Planning Center sign-in, shows a one-time code |
| `POST /api/pair` | Trade a Planning Center code for a device token |
| `GET /api/services/upcoming` | Upcoming plans across your service types (next 120 days) |
| `DELETE /api/disconnect` | Disconnect this person's Planning Center (other staff stay connected) |
| `GET /google/oauth/start`, `GET /google/oauth/callback` | Google sign-in, shows a one-time code |
| `POST /api/email/pair`, `POST /api/planner/pair` | Trade the Google code for Gmail and sync device tokens |
| `GET /api/email/suggestions` | Direct requests and invitations from the last 4 weeks |
| `DELETE /api/email/disconnect` | Disconnect Gmail |
| `GET /slack/oauth/start`, `GET /slack/oauth/callback` | Slack sign-in, shows a one-time code |
| `POST /api/slack/pair` | Trade the Slack code for a device token |
| `GET /api/slack/suggestions` | Requests from direct messages and @mentions in the last 4 weeks |
| `DELETE /api/slack/disconnect` | Disconnect Slack |
| `GET`/`PUT /api/planner/state` | Planner sync, with revision numbers to catch conflicts |
| `GET /api/me/week-plan` | The latest weekly plan from Claude, and planning settings |
| `PUT /api/me/week-plan/settings` | Work hours, preferences, Sunday drafts on or off |
| `POST /api/me/week-plan` | Ask Claude for a draft now (optionally with changes) |
| `POST /api/me/week-plan/decision` | Mark a draft approved or dismissed |
| `POST /api/me/week-plan/fit` | Ask Claude where a newly added task should go |
| `POST /api/me/week-plan/suggestion` | Mark that suggestion approved or dismissed |

Run the tests with `npm test` in `service/`.
