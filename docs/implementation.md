# Implementation and development

The React and TypeScript console uses TanStack Router for navigation, TanStack Query for API state,
TanStack Form for forms, and TanStack Hotkeys for contextual keyboard controls. A Cloudflare Worker
serves the frontend and proxies the [Hot Aisle API](https://admin.hotaisle.app/api/docs/).
Paths below are relative to the repository root unless they are links.

Typography uses Instrument Sans Variable for UI text, IBM Plex Mono at weights 400 and 500 for
technical text (500 for emphasis), and DSEG7 Classic Regular at weight 400 for digital readouts.
Keep CSS weights aligned with these loaded faces rather than relying on synthesized bold text.

Production builds publish `/version.json` with the build time and release PR URL. Open pages check
on load, every five minutes while visible, and when refocused after a minute. A newer build shows
a quiet reload suggestion and its GitHub PR; it never reloads automatically. “Later” dismisses that
build for the current page. Checks omit credentials, bypass the browser cache, and fail silently
offline. Development and preview do not check production versions.

## First-party rental attribution

The website can pass a random visit reference in a URL fragment. The console removes the
fragment before routing. A tagged referral (`#ref=`) replaces any saved reference. An untagged
website visit (`#via=`) only fills a missing reference and does not identify a campaign.
Either reference stays in first-party local storage across browser restarts until sign-out,
opt-out or site data removal. A sign-in in another tab stops the locked tab from using it.
Global Privacy Control, Do Not Track, browser automation, denied analytics and unavailable
storage disable measurement. The browser sends the reference only to this Worker for sign-in,
account, team creation and rental milestones. Direct SSH commands carry no reference.
The console can retry a page-load or launch-form milestone once after a network error, timeout
or server error, while the same visit is still eligible. It never retries a rental or payment
to record a milestone.

The Worker accepts the account step only after an authenticated upstream response. It replaces
the email with a purpose-separated HMAC key before sending the event to the private attribution
queue. Raw emails, API credentials and response bodies stay out of the queue. The key changes
if the Worker session secret rotates. For a successful server or VM creation, the Worker reads
the top-level `deployment_id` from a copy of the API response. It sends only the validated UUID,
product, visit reference and event metadata. The browser receives the original status and body.
A missing ID or a failed measurement never triggers a second reservation request. Public campaign
tags and a reference alone do not prove an ad click.

## Development

Use Bun 1.4.4, Node 26 LTS, and [mkcert](https://github.com/FiloSottile/mkcert).
Install mkcert (`brew install mkcert` on macOS), then run `mkcert -install` once to trust
its local certificate authority. `bun run dev` generates a fresh certificate for both
local hostnames at startup. It does not fall back to HTTP.

```sh
git clone https://github.com/hotaisle/hotaisle-console
cd hotaisle-console
bun install --frozen-lockfile
cp .dev.vars.example .dev.vars
# Set SESSION_SECRET and a separate HISTORY_SECRET in .dev.vars to 32+ random characters each.
bun run dev
```

Open [the console](https://localhost:8787/). It connects to the real API; launching, reserving, rebuilding,
ending machines, and purchasing credits have real effects. HTTPS has separate browser storage from the old
HTTP origin, so previously saved local preferences, keys, and history won't appear here.

For reliable Fast Refresh, component modules export only React components. Keep internal constants
private and shared runtime helpers in separate `.ts` modules so edits do not invalidate component boundaries.

To explore the machine UX without renting hardware, keep `bun run dev` running. It builds and
watches the preview alongside the normal console.

Open [the machine preview](https://preview.localhost:8787/__preview/). The toolbar offers Empty, Assigned, Cloud-init,
Booting, Running, Multiple machines, Bare metal, Ended, History (200 runs), and Launch failure scenarios.
Preview mounts the same app, routes, and styles as live. Scenario controls sit outside the app and
the preview transport answers its API requests with simulated data.
Running starts past the minimum reservation so the estimated cost can increase immediately.
Choose Empty, then hold Launch to watch assignment and SSH readiness. Cloud-init adds a simulated booting phase. Try
ending a machine to see the minimum-charge confirmation and receipt. Reload or Reset returns to the selected
scenario; simulated changes are held only in memory.
End preview returns to the normal local console on the same port, outside the simulated environment.

Open [the bare-metal example](https://preview.localhost:8787/__preview/?scenario=bare-metal) for an assigned
8× MI300X server. Server Operations provides simulated bare-metal power operations, support access, and reinstall; End exercises
the eight-hour minimum and release receipt. Console opens a local, read-only mock console in a new tab;
its simulated API response never contains a real session URL.

Use the Autopay row to open [Setup](https://preview.localhost:8787/__preview/?scenario=auto-rebill-setup),
Setup pending, Active, Payment update pending, Payment processing, Payment failed, or Cap reached.
The header shows the current Autopay status beside the balance, with a green **Autopay on** badge when active.
**Setup pending** shows the amounts awaiting Stripe authorization. **Payment update pending** shows
the current policy and remaining cap separately from the amounts awaiting approval. In Setup,
turn on **Set up autopay** to inspect the form with a low balance. **Payment failed** shows Autopay
off and highlights that the failed top-up won't be retried. The orange **Autopay disabled** badge
opens Add credits from other pages and stays visible
in the header on Add credits. The old settings and payment method are cleared, and restarting Autopay
requires a new Stripe authorization. You can cancel pending setup, edit settings, or turn off simulated
autopay. **Cap reached** shows the **Autopay cap reached** badge when the remaining monthly cap can't
cover another automatic top-up.

The dedicated `preview.localhost` origin isolates browser storage from the normal console. No login is needed:
each page starts a fresh simulated session, independent of expired sessions and other preview tabs.
API calls are simulated in the browser, sockets are blocked, unknown operations fail locally, and checkout
is disabled. Its assets live in `web/preview-dist`, independently of production's `web/dist`, so normal builds
cannot overwrite the preview. A local Vite middleware serves only this isolated origin; it never falls back
to the real console or forwards real API requests. Preview code is a separate build entry outside
`web/src`; normal builds exclude it. Production builds
and Worker packaging reject preview files or fixture code. Production requests to `/__preview/` return 404.
Open preview pages reload automatically after each successful rebuild, keeping the URL but
resetting simulated state. If you started the Worker directly, run `bun run preview` for a one-off
build or `bun run dev:preview` to watch for changes. A missing preview shows build instructions
instead of redirecting into the real account. The normal console stays at `https://localhost:8787`.

For the scripted walkthrough, run `bun run showcase` and open
[Showcase studio](https://preview.localhost:8787/__preview/showcase.html). It follows sign-in, first-team
setup, credits, machine launch, release, and history. Only then does it return to Teams & tokens to
manage member permissions and create a team-limited API token, before opening Settings.
See [the recording guide](showcase.md) for beat timing, capture, and MP4 export.
Follow [the media sync process](media-sync.md) to refresh README, website, and blog screenshots
alongside the video, captions, transcript, and poster before a UI-changing PR.

```sh
bun run check             # Ultracite/Biome lint and formatting
bun run fix               # Apply supported fixes, then resolve remaining findings
bun run typecheck         # Tooling, Worker, app, and test types
bun run test              # Component and Worker projects
bun run test:components   # Vitest, Testing Library, jsdom
bun run test:worker       # Cloudflare's isolated Workers runtime
bun run build             # Frontend, then Worker packaging
```

Keep the existing development process running during browser verification. Frontend changes need
`bun run build:web:dev`, or an already-running `bun run --cwd web watch` process.

Local builds (`bun run dev`, `bun run build:web:dev`, and the frontend watcher) and preview builds work
without GitHub access or a pull request. Their footer shows the build time without a PR link.
The production build footer links to the source pull request. Production builds require a valid PR URL, resolved with
the authenticated `gh` CLI from the branch or commit. For an offline build, supply the verified URL with
`VITE_BUILD_PR_URL=https://github.com/hotaisle/hotaisle-console/pull/<number> bun run build`.
CI supplies the PR URL directly for pull-request builds and resolves it from the merged commit on `main`.

Bun manages the root, `web`, and `worker` workspaces with one `bun.lock`. Frontend tools, type checks, and helper
scripts run under Bun. Cloudflare's TypeScript configuration loader requires Node, so `cf`, the Worker bundler,
and Vitest orchestration use Node. Do not force those commands to run with `--bun`.

`web/dist/` is generated frontend output used by the Worker build. It is ignored by Git and can be deleted;
`bun run build` recreates it. Do not check build output or dependency directories into the repository.
Source, configuration, fixtures, and tests are TypeScript. Ultracite/Biome and EditorConfig use tabs; YAML uses
spaces as required by its syntax.

## Navigation

Pages use URLs for bookmarks and browser navigation. History URLs reopen after signing in to the same account
in the same browser. Encrypted history does not sync across devices or browser profiles.

Expired account authentication returns immediately to sign-in (or browser-key unlock) with a dismissible
explanation and the original destination preserved. Private queries are cancelled and cleared before
network sign-out cleanup finishes; late cleanup cannot sign out a newly authenticated session.
Connection failures retain their retry screen rather than discarding the session. The local preview's
**Session ended** scenario exercises the expired-session redirect without real credentials.

Calculator links such as `/?gpus=4` open the launch form for the last selected team, or the
first available membership. The count (1, 2, 4 or 8) survives sign-in, key unlock, team creation
and invitation acceptance. The link selects neither a hardware class nor an image and does not
start a rental.

Launch choices retain a compact hardware-class fingerprint in the validated `offer` search parameter:
`vm-` or `bm-` followed by a URL-safe SHA-256 digest (46 characters total). Full hardware specifications
stay in availability data rather than being serialized into the address. Machine selection and navigation
to settings or credits drop launch parameters; browser back restores the previous launch URL.
GPU count alone does not identify a class: two whole-server configurations may both have eight GPUs.
Selection, estimates, stage specifications, and reservation requests use the same class. Identity excludes
stock and prices, so polling and catalog reordering preserve the selection. If an explicitly selected class
disappears or sells out, launch is blocked rather than silently choosing another. Count-only legacy links
retain their available-size fallback; numeric shortcuts apply only to unambiguous GPU counts.
The picker renders its available-size fallback before synchronizing the URL, so selection and pricing
do not briefly appear empty. Option rows do not replay staggered entrance animations when inventory loads.
Size options sort by GPU count, CPU cores, RAM, and disk capacity, ascending. Equal-size VM and
bare-metal classes use machine type and their stable hardware fingerprint as tie-breakers.
Availability counts, prices, and API response order never reorder the picker.

The machine inspector waits for the machine list and the selected machine's first status result before
showing details. Background status refreshes leave the inspector visible.
Add credits and Autopay settings keep the server drawing but omit machine details.

The team chooser refreshes memberships and invitations every 30 seconds while active, and on returning to
the tab. Failed background updates keep the current list visible and offer a retry in a dismissible notice.
Team selection and creation omit the account/sign-out footer; sign-out remains in account settings.
First-team creation shows a focused setup screen without team/token navigation and opens the new
team's machines after updating the account cache. Creating additional teams returns to `/teams`.
Accepting an invitation still opens that team's machines.
Returning to teams exposes the compact **Teams & tokens** area, with URL-backed Teams and
API tokens navigation tabs. Team cards show the user's membership permissions; team management
retains Details, Members, and Invite subtabs. Tokens belong to the signed-in user, never to a team.
The token editor offers every accepted membership in a compact permission matrix with a shared role
key. Unchecked teams have no access. Permissions outside the user's membership cannot be added;
existing grants can be removed. Upstream authorization remains authoritative when membership access
changes. Account-level read/manage capabilities are labeled explicitly, separately from team roles.
There are no team-scoped token lists or `tokenTeam` navigation parameters.
Team owners edit current members' permissions inline on the Members tab. Each member has an
independent draft, explicit Save, and Cancel; unchanged forms cannot submit. Successful
saves refresh authoritative team and account permissions. Pending invitations and non-owner
views are read-only. The editor guards against clearing all permissions or removing the last
current owner; these client-side safeguards do not replace upstream authorization.
The Members panel uses the available page width, with compact permission controls alongside
the member's actions where space allows. Narrow screens wrap controls without shrinking buttons.
One compact, aligned two-column permission key below the member list explains all four roles;
it stacks on narrow screens. Hover hints and
accessible checkbox descriptions remain available. Compact editors retain a screen-reader
fieldset legend without repeating a visible Permissions heading on every card.
The sole current owner's status appears in the member header, not beneath the action buttons.

Team management has separate Details, Members, and Invite pages, presented as navigation tabs.
Each tab is a native link with an active-page indicator; reload and browser history retain the selected
section. Only owners can edit team details or send invitations.
Team-detail saves remain disabled until the submitted values differ from the saved values (including
trimmed names). Successful saves reset the baseline and replace the button label with “Saved”; an
accessible status announcement stays out of layout, so feedback does not move the controls.

Standard action buttons use one shared 44px height, 16px text, and 16px horizontal padding, with no
small/large variants or page-specific sizing. Icon buttons use a 44px square target. Pending, copied,
and saved labels reserve their space through `ButtonLabels`.
Single-line fields and selects share the same 44px height and 16px text as buttons, including
authentication, team, token, and settings forms. Side-by-side fields and actions align at both edges;
stacked mobile sign-in controls fill the same width.
Mobile access panels use shrinkable grid tracks and container-based permission layouts so member
cards, token grants, and expanded timestamps stay inside the available width. Narrow console views
wrap launch and checkout labels, stack machine readouts, and retain full-width history pagination.
Settings segmented controls keep 44px touch targets on small screens and coarse-pointer devices;
editable SSH fields retain 16px text to avoid focus zoom on mobile browsers.
The token editor keeps Created and Updated timestamps inline beside its token-name heading,
wrapping naturally on narrow screens. Token names in the list link directly to editing when permitted;
the API tokens tab returns to the list without a redundant breadcrumb trail.
Team grants use plain labeled checkboxes within each team row, without nested option boxes;
the full 44px-high labels remain clickable.
Desktop team permission rows are capped at 45rem with content-sized permission columns and the
standard card background. Help text uses the full available width; the two-column permission key
is capped at 53rem to keep its columns close together.
4px block padding keeps rows compact without reducing checkbox label hit targets.
Token Save compares current form values with the latest saved token, including refreshed metadata;
unchanged or reverted values keep it disabled.
Team management pairs a prominent team name with a smaller muted monospace handle, without a
redundant label. The Teams tab returns to the list without a duplicate All teams link.
Team lists use compact rows with identity, readable permissions, and equally sized Manage/Open
links aligned on desktop. Narrow screens wrap these regions in reading order.
Team names link directly to that team's management Details tab.
Member permission saves make the controls inert while pending rather than changing native checkbox
disabled styling or fading the permission rows.
The API-token ownership explanation lives in a help popover beside the access tabs rather than
an in-flow paragraph. It reuses the shared anchored popover, with keyboard and outside dismissal.
Team detail tabs retain their panel chrome while loading, using field or member skeletons instead
of visible loading text. The loading region exposes a labeled busy progress indicator.
The team invitation hint uses the available page width, wrapping only when the screen requires it.
Teams & tokens uses a 12px page grid gap without inherited auth form or paragraph margins stacking
on top of it. Introductory copy uses normal 16px text rather than the sign-in lead style.
List-level create actions appear above both teams and API tokens; form submission actions remain
below their fields.
The token editor heading follows the live label field; typing does not persist changes until Save.

| URL                                       | Page                                                                  |
| ----------------------------------------- | --------------------------------------------------------------------- |
| `/sign-in`                                | Email sign-in                                                         |
| `/sign-in/check-email`                    | Email approval                                                        |
| `/sign-in/key`                            | Save an API key locally                                               |
| `/unlock`                                 | Unlock the saved API key                                              |
| `/teams`                                  | First-team setup or team list                                         |
| `/account/api-tokens`                     | Teams & tokens: API tokens                                            |
| `/account/api-tokens/new`                 | Create an API token                                                   |
| `/account/api-tokens/:prefix`             | Edit an API token                                                     |
| `/teams/new`                              | Create a team                                                         |
| `/teams/:team/details`                    | Team details                                                          |
| `/teams/:team/members`                    | Members and pending invitations                                       |
| `/teams/:team/invite`                     | Invite a team member                                                  |
| `/teams/:team/machines`                   | Machines                                                              |
| `/teams/:team/machines/:kind/:deployment` | Selected machine                                                      |
| `/teams/:team/launch`                     | Launch a machine                                                      |
| `/teams/:team/settings`                   | Preferences and account                                               |
| `/teams/:team/credits`                    | Credits checkout                                                      |
| `/teams/:team/settings#ssh-keys`          | SSH keys                                                              |
| `/teams/:team/keys`                       | Redirects to SSH keys in Settings                                     |
| `/teams/:team/image`                      | Cloud-init URL                                                        |
| `/teams/:team/history/:kind/:run`         | An earlier run                                                        |
| `/teams/:team/history?page=2&pageSize=12` | Machine history, entries per page adapt to the panel's visible height |

Machine identity uses the API’s team, collection and `deployment_id`. In machine/history URLs, `:kind` is
`virtual_machines` or `bare_metal`, and the selected machine/run uses its deployment ID. Same-name
resources and successive rentals remain distinct; names are display labels. Legacy name-only URLs upgrade
when there is one match; ambiguous links ask you to choose a machine. Existing encrypted history
replays without rewriting stored entries; older entries without deployment IDs retain name-based identity. The local preview includes a same-name VM/bare-metal scenario.

Launch size and image are validated URL search parameters: `gpus` and `image`. Custom cloud-init
URLs stay in account-scoped encrypted browser storage.
Press `?` outside text fields for keyboard controls in the current page or action section. TanStack
Hotkeys scopes pause background commands in dialogs and menus. The list includes only enabled commands;
`C` copies the selected ready machine’s SSH command, and size/hold-to-launch shortcuts belong to the
launch view. Keyboard shortcuts can be disabled in Settings without disabling native control activation.

The theme selector is available before and after sign-in. Light, Dark, and System apply to every view and the server drawing, and persist in browser preferences.

Dropdowns that save preferences immediately, such as Session length and Default image, show a green
checkmark on success or a red X and a warning on failure. The mark fades after three seconds.
Failed writes leave the previous selection in effect. Launch choices in the URL are not saved preferences.

Sign-in preserves the requested console destination. Worker assets use SPA fallback for direct page requests.

## Credentials and records

Availability refreshes every ten seconds while the browser is active, and on returning to it. Each browser makes
authenticated requests through the stateless proxy. There are no server-side rooms, socket tickets, or stored
team channels.

**API keys:** The browser encrypts the saved key with AES-256-GCM and a passphrase-derived key
(PBKDF2-HMAC-SHA-256, 600,000 iterations). Each saved copy gets a random salt and IV. Only ciphertext, salt,
IV, and a format version are saved in local storage. The passphrase is never sent to the server. Reloading
requires unlocking again; signing out clears the unlocked key from memory. Forgetting the saved key deletes
its encrypted local copy. Lost passphrases cannot be recovered.

After unlocking, each API request carries the key over HTTPS in its authorization header. The Worker accepts
`Bearer` and legacy `Token` API-key headers and forwards exactly one `Authorization: Bearer <credential>`
header. Raw and typed `ha_ak_` API keys need no migration. An explicit authorization header never falls back
to a cookie. The Worker does not create API-key cookies or persist keys in a database or application logs.
This stateless proxy avoids requiring CORS changes on the upstream API.

**Email sign-in:** The approval screen shows a comparison code derived from the private claim ticket.
The code must match the email approval page before approving; it is not an authentication credential.
The Worker handles Hot Aisle's email approval flow. Completion exchanges the private claim ticket at
`POST /user/email/complete/` for an HTTP 200 JSON TokenPair: `access_token`, `refresh_token`,
`token_type: Bearer`, `access_token_expires_at`, `refresh_token_expires_at`, `session_expires_at`, and
`session_handle`. The private claim and resulting pair stay in an AES-GCM encrypted, HttpOnly, Secure,
SameSite=Strict cookie. Frontend completion remains `{done: true, user, teams}`; status and completion
never expose tokens or session handles. Legacy v1 session cookies, including old email and API-key
cookies, require a new sign-in. Browser API-key and history ciphertext formats are unchanged.

V2 email cookies live until the fixed logical-session deadline, not the shorter access-token deadline.
Console schedules a status check for one minute before the access token expires, using a relative delay
from the Worker rather than the browser clock. While the Console session is active, even in a background
tab, it sends `POST /auth/refresh` when renewal is due. The POST uses the same Web Lock as protected
requests and rechecks the current cookie, so a tab that already renewed does not cause a second rotation.
Returning to the tab checks again in case the browser suspended timers. If the browser was suspended
or offline past the server's idle limit, sign in again. Renewal does not restart the selected Console
session length or extend the server's absolute deadline. Once access lasts to that deadline, Console
checks at the deadline without rotating again.

On that POST or before an authenticated resource or history-key request, the Worker refreshes access
with at most one `POST /auth/token/` exchange when renewal is due. Its URL-encoded body is
`grant_type=refresh_token&refresh_token=...`, with no authorization header. The Worker validates token
types, deadlines, rotated credentials, the unchanged session handle, and the unchanged absolute deadline
before replacing both tokens atomically. Resources receive only `Authorization: Bearer <access_token>`;
refresh tokens are body-only. Resource requests, including mutations, are sent once and never replayed on
401. Every response after successful renewal retains the replacement cookie, including resource errors.

Renewal is single-use: failed, malformed, rejected, or lost exchanges are terminal, never automatically
retried with a potentially spent token. The Worker marks refresh failures `X-Session-Ended: true` and
retains the old verifier only in an encrypted ended cookie for explicit logout. It cannot authorize or
renew an ended cookie. The browser serializes complete cookie-authenticated exchanges, including response
bodies, email polling, and sign-out, across tabs with same-origin Web Locks. It persists only nonsecret
coordination state before an exchange. Cancellation epochs are stored separately from exchange phases,
so completing an older request cannot restore a canceled sign-in. After an interrupted resource request,
startup checks the cookie through the non-renewing status endpoint before permitting protected requests.
It resumes only when the Worker confirms a valid session whose access token is outside the renewal
window. This preserves sign-in across reloads during ordinary polling and after a replacement cookie
arrived but its response body was lost. An uncertain exchange still requiring renewal, interrupted login,
or explicit sign-out cannot be recovered this way and requires fresh sign-in. No mutation is replayed.
Fully received resource errors, including 5xx responses, preserve sign-in unless authentication is rejected
or the Worker explicitly marks the session ended. Encrypted API keys and history are preserved. Browsers
without Web Locks fail email paths closed with guidance to use a current browser or an API key; sign-out
still attempts remote revocation. API-key traffic remains
stateless and concurrent. No per-isolate lock, Durable Object, KV, D1, or server-side session store is used.

Sign-out always clears the local cookie and posts its current or spent refresh verifier as JSON to
`POST /auth/logout/`, without authorization. Authentic spent verifiers can revoke a family after a lost
renewal response. Remote failure is reported visibly; local sign-out never falsely claims confirmed
revocation. API keys themselves are never revoked by sign-out. Starting a replacement email login revokes
the previous cookie session before discarding its only verifier; failed revocation retains an ended cookie
instead of orphaning that session.

**Console session length:** Settings shows 60 minutes, 4 hours, 12 hours, 24 hours, or Infinite.
Without a saved choice, email sign-ins show Infinite (no Console timer), and API keys show 60 minutes.
A saved choice applies to both sign-in methods. Limits run from sign-in or unlock, not the last
activity, and cannot extend a server session. Browser preferences and a nonsecret start/ended marker
synchronize across tabs. Expiration clears decrypted keys and private caches and returns to sign-in with
the original destination retained. With browser storage blocked, the local deadline survives only in
the current page's memory. No Worker-side session storage is added.

**Browser history:** Launch details and receipts are saved as append-only AES-256-GCM encrypted entries in
local storage, with a fresh random IV for each write. Entry IDs and account scope are authenticated with the
ciphertext. No names, team handles, receipts, or decryption keys are stored in plaintext. Both sign-in methods
unlock the same account's history automatically. The Worker verifies the credential with Hot Aisle before
deriving the key with HKDF-SHA-256 from a dedicated `HISTORY_SECRET`, the origin, and the account's verified
email and creation time. It returns the key in a non-cacheable response and never stores per-user keys.
The browser imports a non-extractable key and retains it only in memory. This is login-gated encryption;
the Worker can derive the key, and scripts executing in an unlocked session can access history.

**Custom cloud-init links:** The selected URL is encrypted in browser storage with the same account-scoped
key and a separate authenticated storage label. It is not stored in plaintext preferences or route search.
On the first successful unlock after this change, the browser encrypts an older `hotaisle-ui:prefs.customURL`
value and removes that plaintext field only after the encrypted write succeeds. A failed migration leaves
the old value intact and shows a warning. Existing bookmarked URLs may still contain an older `cloudInit`
query parameter; opening the console replaces that parameter in the current tab, but cannot erase browser
history or bookmarks created before this change.

Sign-out clears decrypted history, keys, and private caches, and signals other open tabs to lock. It never
clears encrypted history. Reload, account switches, and pruning of the active machine view do not delete
saved entries either. There is no automatic history expiry or retention deletion. Full storage or damaged
ciphertext produces a warning and preserves existing entries; unsaved new entries remain in memory.
Browser-managed eviction, clearing site data, or private browsing can still remove local storage.
Machines continue running in Hot Aisle independently of the browser. Notes are not a console feature.

Back up `HISTORY_SECRET` securely and preserve it across deployments. Changing it makes saved history
unreadable unless a key migration is implemented. Account email changes likewise require migration because
the current upstream user response has no immutable user ID. Missing configuration disables persistent
history with a visible warning; it never silently falls back to another key or replaces encrypted entries.

All active `/auth` and `/api` requests require the console's custom request header and reject a nonmatching
`Origin` when one is present. The proxy uses a configured upstream URL, forwards only the required headers,
and rejects upstream redirects. The Worker serves a Content Security Policy. Retired `/records/*` and `/live/*` endpoints
return 410 without accessing data bindings. Production Workers Logs and Issues are enabled, with invocation
logs and traces disabled. The configuration requires query-string redaction, which the
[2026-11-11 follow-up](security-audit-2026-11-10/RESOLUTION-2026-11-11.md) confirmed in production.
Cloudflare may retain exception and issue
metadata, including request details. The application must not log credentials, account identifiers, or request bodies.
Security documentation is public on GitHub even though it is excluded from deployment assets; follow the
[publication policy](SECURITY-PUBLICATION.md) before adding evidence or operational details.

The Worker configuration caps each production invocation at 1000 ms of CPU time and 10 subrequests.
Cloudflare enforces these resource caps only on its network. The Worker also rejects email-start bodies
over 1024 bytes and proxied API bodies over 1 MiB with HTTP 413, reading them incrementally instead of
calling `req.text()` or `req.arrayBuffer()`. CPU time does not include waiting on the Hot Aisle API.

Cloudflare Rate Limiting bindings guard the upstream calls. Email starts allow 3 per address and 10 per
client IP per minute; upstream credential checks allow 60 per IP per minute. Proxied API reads allow 120
per credential and path per minute, while writes allow 30 per credential per minute. This per-path read
limit leaves room for the console's polling across many machines. Exceeded limits return HTTP 429 with
`Retry-After: 60`; a limiter error returns 503 before the upstream call. The Worker sends only
purpose-separated HMAC digests to Cloudflare's temporary rate counters, never raw email addresses,
IP addresses, or API keys. These counters are separate from browser history and account data. Cloudflare
enforces binding limits approximately per location, so this is an abuse brake, not a strict global quota.

The retired `Account` and `Availability` Durable Object classes remain represented by
explicit `state: "deleted"` tombstones.
Do not re-export or bind the retired classes, or restore their data.

## Billing

Ending a virtual machine releases it with `DELETE` and deletes its data. VM actions follow HotManager's TUI:
state, start, graceful reboot, hard reset, rebuild, and delete. VM serial console access remains in the TUI.
Bare-metal actions include power state, a one-time console link, power on, graceful/forced shutdown,
warm/cold reboot, AC reset, reinstall, support access, and release. Shutdown does not stop billing.
Opening Server Operations does not request a console session. **Console** opens a fresh one-time link
in a new tab. If the browser blocks the tab, the menu shows the link instead. **Copy URL** copies
the displayed link or requests one without opening a tab. Closing the menu clears the displayed link,
not the clipboard. Treat this URL like a password.
Owners and operators can enable or disable support staff SSH access through Server Operations. The action follows the
API's `support_access_enabled` state; missing state disables the control rather than assuming access is off.
Failed changes show an error notice without changing the reported setting. Support access controls are
bare-metal only; the VM API does not expose an equivalent operation.
Minimum reservations come from the API: currently one minute
for 1-GPU VMs, 30 minutes per GPU for larger VMs, and eight hours for bare metal. The confirmation and estimated receipt account for the minimum. A failed release
must never be displayed as a successful end.

Active VM and bare-metal counters use the API's `reservation.started_at`, including for manually
assigned machines. The browser prefers `reservation.hourly_rate_cents` and
`reservation.minimum_reservation_minutes` when provided. If the rate is missing, Console uses the
team's hourly rate only when the machine list and balance counts agree on one machine of the same kind.
If the minimum is missing, Console estimates it using the standard minimum for that machine size.
An estimated minimum never authorizes a forced release.
The browser advances elapsed time locally between resource refreshes and estimates cost as
`max(elapsed_seconds, minimum_reservation_minutes * 60) * hourly_rate_cents / 3600`.
The hourly rate is the total for the reservation, not per GPU; fractional cents are retained until display.
Powered-off machines continue accumulating reservation time. Cost is labeled as an estimate, not a final
invoice, and includes the minimum reservation. Client clock skew, price changes and billing adjustments
can affect its accuracy.

Saved launch records and current offers never supply active timing or pricing. Without a start time or
an attributable rate, the estimate remains unknown; a known zero price remains zero.
Successful release receipts capture the local estimate and timing at release, then remain saved past
history rather than an authority for a later active reservation.

There is no automatic shutdown timer: the upstream API cannot schedule an end, and a browser timer could fail
while the machine continues billing. Add-credit checkout uses Hot Aisle's Stripe checkout link; this app does
not handle card details or claim a payment succeeded before confirmation.

The **Add credits** header shows the current team balance when available.
Add credits and Autopay settings show their titles only in the panel, not in the navigation header.
Add credits shows the minimum beside the custom amount: $20 for a one-time purchase or $25 for
autopay. Credits do not reserve a machine. A capacity notice appears only when availability is confirmed
empty and the team has no provisioned machines; loading or failed requests do not imply a shortage.
Billing amounts accept up to two decimal places. Invalid values are highlighted and explained next to the field.
Add credits defaults to a one-time top-up, even when the balance is $0. Turn on **Set up autopay**
to choose a balance trigger and monthly cap. A divider separates Autopay from the amount selector,
labeled **Top-up amount** for one-time credits and **Autopay amount** when setting up Autopay.
The Add credits Back control returns to the page that opened checkout, preserving launch choices in
the URL. A direct checkout link goes back to the same team's machine page.
**Cancel** on the one-time Stripe checkout screen returns to the same team's compute picker
without waiting for a balance refresh. It does not cancel the Stripe session itself.

**Autopay settings** has its own team URL (`/teams/$team/credits/autopay`). When opened from
**Add credits**, it adds a history entry. Browser Back, the panel arrow, and **Cancel** return to
**Add credits** and discard unsaved changes. Browser Forward and reload reopen the editor with the
saved amounts. From a direct link, the panel arrow and **Cancel** return to the same team’s
**Add credits** page.

Autopay setup shows the balance threshold and monthly cap.
While setup is pending, Add credits shows the submitted trigger, top-up amount, and monthly cap from
the API, even after reload. The standalone preview exercises the same pending-settings response.
Autopay uses the team's hourly rate from the balance API to show the runway above the API
minimum at the trigger and the time between top-ups.
It warns below 24 hours of runway and hides the estimates when the hourly rate is zero or
unavailable. These estimates assume steady usage and do not account for the cap or payment delays.
On first load, Add credits waits for Autopay status, balance, and capacity before showing the form.
Cached data stays visible during background refreshes.
The cap summary labels the limit **Monthly cap (UTC)** and mentions pending payments only when a
payment has reserved part of the cap.
The Autopay switch is on **Add credits**, not in the settings editor. Turning it off stops future
top-ups; a payment already processing can still complete.
If you reopen setup in the same tab while the previous amounts are still cached, the form
prefills them. Turning Autopay back on still requires authorization on Stripe.
The purchaser who started setup can choose **Continue setup on Stripe** to resume the existing
session while it is open. **Cancel setup** is a separate action. The preview shows both controls
but never opens a real Stripe checkout.
**Edit settings** shows the $25 minimum in the top-up amount label.
After a successful save, Add credits shows a confirmation with a green checkmark.
**Update payment on Stripe** opens Stripe directly using the latest saved Autopay amounts.
The new payment method takes effect after Stripe authorization succeeds.
The local **No capacity** preview starts with no provisioned machines and zero available quantities
to exercise this warning without real payments.

## Repository workflow

Work on a descriptive branch and open a PR into `main`. PRs authored by `jon-hotaisle` or `clint-hotaisle`
can merge without approval. Other authors need either maintainer's approval of the current commit, enforced
by the pinned required workflow. Signed commits, resolved review threads, and the passing `test` CI job
remain required. The default branch blocks direct pushes, force pushes, and deletion, with no administrator
bypass. The imported history and original developer attribution must be preserved.

CI runs lint, builds, deployment dry-run, types, and all test projects on GitHub-hosted Ubuntu 24.04.
Actions are pinned to exact commits. Fork workflows require approval and use a read-only repository token.
Hot Aisle's private runner group is not used for this public repository. CI does not publish deployments.

## Deploy

Deploy `hotaisle-console` to the Hot Aisle Cloudflare account that owns the active `hotaisle.app` zone.
The account ID is pinned in `worker/cloudflare.config.ts`.
The Worker configuration declares `console.hotaisle.app` as its production custom domain. Cloudflare manages
the domain's DNS record and TLS certificate; a separate CNAME to `workers.dev` is not needed.
All requests pass through the Worker so frontend assets and SPA pages receive its security headers.

Authenticate the CLI with a user who has access to that account before the first deployment:

```sh
bun run --cwd worker cf auth login
```

Email-login issuance uses a dedicated Ed25519 identity to appear as **Hot Aisle Console** on hotManager's
approval page. Generate it once:

```sh
bun run identity:email-login
```

This writes an ignored, owner-only `.cloudflare/email-login-identity/worker-secrets.json` containing
`EMAIL_LOGIN_SIGNING_KEY` (base64 PKCS#8 DER), plus `hotmanager-client.json` containing only its public
registration entry. The command refuses to overwrite an existing identity. Back up the private key securely;
never commit it, expose it to the browser, or reuse `SESSION_SECRET` or `HISTORY_SECRET` for signing.
Merge the public entry into hotManager's existing `EMAIL_AUTH_CLIENTS` JSON array, preserving other clients,
and activate that configuration before deploying the signed Worker. The client ID is `hotaisle-console`;
the server-configured display name is `Hot Aisle Console`.

The Worker signs only `POST /api/user/email/login/` using RFC 9421 with a SHA-256 content digest, a new
32-byte nonce, and a 60-second signature lifetime. The signature covers the method, canonical upstream
HTTPS URL, and exact serialized body. Redirects are never followed, and a missing or invalid key disables
email-login issuance instead of falling back to an unverified request. Existing sessions and API-key sign-in
are unaffected. Wait/completion requests are not signed. Start a new sign-in after rollout to see the verified
client name; existing unsigned approval links remain unverified.

For an existing Worker, upload the signing secret with the new build while retaining its existing secrets:

```sh
bun run build
bun run --cwd worker cf deploy --prebuilt --secrets-file ../.cloudflare/email-login-identity/worker-secrets.json
```

For local email-login development, add this generated `EMAIL_LOGIN_SIGNING_KEY` to the ignored `.dev.vars`
file using a local editor or secret tool; never paste it into shell command arguments or logs. Automated
tests use a public RFC 8032 test vector and an isolated verifier, with no real identity key or account.

For the first deployment, also configure independent random `SESSION_SECRET` and `HISTORY_SECRET` values in
the ignored `.dev.vars` file (32+ characters each), and back them up securely. Then upload them:

```sh
bun run build
bun run --cwd worker cf deploy --prebuilt --secrets-file ../.dev.vars
```

For an existing deployment, add `HISTORY_SECRET` once while preserving its current `SESSION_SECRET`.
For later deployments, use `bun run deploy` to retain all existing secrets. Never generate a new history secret as
part of routine deployment; saved browser history depends on it.

Deployment uses the `cf` CLI and Cloudflare Vite plugin to package and publish the prebuilt Worker. Their beta
versions are pinned in the workspace. `bun run --cwd worker cf deploy --prebuilt --dry-run` validates packaging
without publishing. Live account operations and production deployment still need separate verification.

Connect this Worker to `hotaisle/hotaisle-console` with Cloudflare Workers Builds. Watch only
the protected `main` branch and disable preview builds. GitHub Actions continues to validate
PRs; Cloudflare handles production builds and deployment when changes merge into main.
The [native GitHub integration](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/)
requires repository access through the Cloudflare Workers & Pages GitHub App.

Use the repository root and these build settings:

| Setting                   | Value                       |
| ------------------------- | --------------------------- |
| Build command             | `bun run build:cloudflare`  |
| Deploy command            | `bun run deploy:cloudflare` |
| `NODE_VERSION`            | `26.13.0`                   |
| `BUN_VERSION`             | `1.4.4`                     |
| `SKIP_DEPENDENCY_INSTALL` | `1`                         |
| `CF_SEND_TELEMETRY`       | `false`                     |

The build command installs frozen dependencies, runs lint/types/tests, builds the application,
and validates the prebuilt Worker. The deploy command publishes that same output through `cf`
only if its source is still the current main commit. It skips older revisions. Build metadata
retains the merged PR link using public GitHub metadata, so Cloudflare needs no GitHub API key.
These commands are active on main.

Workers Builds still needs a build credential to deploy. Keep a dedicated, non-expiring user
token in Cloudflare's build configuration. [Workers Builds currently supports user tokens](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/#api-token),
whose Workers Scripts Edit permission covers the Hot Aisle account. Limit Workers Routes Edit
and Zone Read to `hotaisle.app`; do not add storage, billing or token-administration permissions.
GitHub Actions does not need a Cloudflare secret. The Worker's existing session, history and signing secrets
are retained by deployment and are not supplied to build commands. Never put build-token values
in source, command arguments, PRs or chat. Local checks do not validate the live native integration.

The main-only connection is active. See [the activation record](cloudflare-builds.md)
for the verified settings and the first-build verification boundary.

See [AGENTS.md](../AGENTS.md) for the source layout and implementation rules.

## Screenshots

These views use simulated machines from the local development preview.

![MI300X size selection, cost estimate, and server illustration](order.jpg)

## Credits

The original developer is [StayLameBro](https://github.com/StayLameBro). The imported commit history preserves
GitHub authorship and contribution attribution.

Drawing kit: [Anatomy](https://github.com/wheresryan22/anatomy) by Ryan, MIT License
(`web/src/features/stage/iso/LICENSE-anatomy.txt`). Hardware references include Dell's PowerEdge XE9680 manuals,
AMD's MI300X data sheet, Hot Aisle's data-center information, and ServeTheHome's module photographs.

Digits: [DSEG](https://github.com/keshikan/DSEG) by keshikan, SIL Open Font License 1.1
(`web/src/assets/fonts/DSEG-LICENSE.txt`). Instrument Sans and IBM Plex Mono are also OFL licensed.
