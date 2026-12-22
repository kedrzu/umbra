# Umbra

A personal assistant in Claude Code, run under [Paseo](https://paseo.sh) on the Mac (and the Paseo phone app over
Tailscale). The model, rules and decisions: `CLAUDE.md` and `docs/design/assistant/`. Every tool is a command of
the `umbra` CLI (`cli/umbra.ts`, `@nzyme/*` packages), called as `bun umbra …`: no MCP servers or containers of
our own.

## Setup

```bash
./setup.sh                          # vault symlink, qmd, .mcp.json, bun install, sign-in hints
./setup-morning-routine.sh          # the 8:00 catch-up run (Paseo schedule + launchd guard)
./setup-morning-routine.sh --status # diagnostics
```

The morning run starts `/catch-up unattended` at 8:00, Monday to Friday, through a Paseo schedule. A launchd guard
(`scripts/morning-routine-guard.sh`) catches up a run lost to a reboot or a daemon restart. Settings are in
`scripts/morning-routine.env`.

A second schedule, `./setup-gear-watch.sh` (`scripts/gear-watch.env`), runs `/gear-watch unattended` every Thursday
at 9:00 on the same installer and guard. It reads second-hand offers with `bun umbra market …` into
`~/.umbra/market.sqlite`, where the searches live too, and writes what is worth a look to the vault.

### Worktrees

A new Paseo worktree runs `setup.sh` by itself (`paseo.json`): it catches up with `origin/main`, links the vault
and the main checkout's `.env`, copies `.claude/settings.local.json` and installs dependencies. The agent's session
starts when that is done. The ledger, bank data, keychain and published site are shared by all checkouts.

`scripts/land.sh --title "…" --body "…"` lands a worktree's commits: tests, pull request, merge, and an update of
the main checkout, which the morning run works from. The `setup-*.sh` installers write absolute paths into launchd
and Paseo, so in a worktree they only do `--status` and `--dry-run`.

### Google Cloud

One Google Cloud project and one Desktop-app OAuth client serve Gmail and Calendar. Enable the **Gmail API**
and the **Google Calendar API** on it, then store the client in the keychain ([Gmail, step 1](#1-store-the-oauth-client)).

## Gmail

Gmail is not a container: it is the `umbra` CLI (`cli/umbra.ts`, commands of
[`@nzyme/gmail-cli`](https://www.npmjs.com/package/@nzyme/gmail-cli)), which agents call as
`bun umbra gmail …`. It never sends mail or permanently deletes anything. The OAuth client and the
refresh tokens live in the macOS keychain (scope `umbra`, `bun umbra secrets list`), nowhere on disk.

### 1. Store the OAuth client

The client is the Desktop-app JSON from Google Cloud Console (Gmail API enabled). Import its id and
secret into the keychain; the values are piped, never printed:

```bash
bun install
CLIENT_JSON=~/.config/umbra/gmail-credentials.json
jq -r '(.installed // .web).client_id' "$CLIENT_JSON" | bun umbra secrets set GOOGLE_CLIENT_ID
jq -r '(.installed // .web).client_secret' "$CLIENT_JSON" | bun umbra secrets set GOOGLE_CLIENT_SECRET
```

After that the JSON file is no longer read and can be deleted.

### 2. Sign in each account

Signing in opens a browser, so you run it, never the agent:

```bash
bun umbra gmail auth --login-hint kedrzu@gmail.com
bun umbra gmail accounts
```

Only the personal account listed in `cli/UmbraGmail.ts` is usable (work mail is out of scope, D10); any other is shown as `not allowed`.
`invalid_grant` on a later command means the token expired or was revoked: run `auth` again.

### 3. Smoke test

```bash
bun umbra gmail --help
bun umbra gmail search "in:inbox" --view unprocessed --limit 5 --account kedrzu@gmail.com
bun umbra gmail labels list --account kedrzu@gmail.com
```

## Calendar

The `umbra` CLI again (commands of [`@nzyme/gcal-cli`](https://www.npmjs.com/package/@nzyme/gcal-cli)),
`bun umbra calendar …`: events, busy times, and creating, changing and deleting events the account organizes.
It uses the same OAuth client as Gmail with its own token (`CALENDAR_TOKENS` in the keychain). Sign in each
account yourself:

```bash
bun umbra calendar auth --login-hint kedrzu@gmail.com
bun umbra calendar auth --login-hint kedrzu@healed.care
bun umbra calendar accounts
```

Every event the CLI creates, changes or deletes is appended to `~/.umbra/calendar-journal.jsonl` with the
event before and after (D18), so a change can be found and undone. The `calendar` skill says how.
