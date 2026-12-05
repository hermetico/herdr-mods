# Spaces Plus

Herdr's Spaces list, telling you more without opening anything: what changed in each space's repo, how
many tabs it has, which space has an agent working or waiting on you, and the active space's tabs right
under it. It also shows the ports a space's programs listen on and the pull request of its branch (click
either to open it), and how busy each machine is. Machines show how many spaces they hold, and an empty
machine offers its recently closed spaces back. A space you aren't using can sleep: its programs end,
so it costs no battery, and it waits under its machine until a click wakes it as it was.

![Spaces Plus](preview.png)

**What you see:** the shipped `spaces` mod (machines, worktrees under their checkout, drag to
reorder), with:

- **Agent dots** where the shipped letter avatar was: one dot per agent in the space, up to four, two by
  two in an 18px slot, in its status color: `working`, `blocked`, `done`, or `idle` at 60%. A single
  agent gets an 8px dot, more get 6px. Hover a dot for the agent and its status. No agent, no dot.

- **A second line** (11px, `dim`) when there is something to say: the repo name if it differs from the
  space name, the branch unless it's `main`/`master`, `↑n` (`ansi2`) and `↓n` (`ansi1`) ahead/behind,
  `n changed` (tracked changes, conflicts and untracked files), and `n tabs` when there are 2 or more.
  Without git it shows the folder (`~/…`) when there are 2 or more tabs. Rows with a second line are
  40px tall; others keep the shipped 30px.
- **Needs you on the right**: a `Needs you` pill (10.5px semibold, theme `blocked` color on a 15% tint
  of it) when an agent in the space is blocked. Other states show only in the dots.
- **The active space's tabs** under it (22px rows, indented 35px) when tabs are shown, a lone
  tab too. A layers icon left of `+` in the Spaces header hides or shows them; hidden, it turns into a
  square. The choice is kept per window in `localStorage` (`tabs.shown`). `1 · <title>`
  and `working 12m` / `needs you` / `done` in that status' color. Settled tabs fold into
  `› n tabs put away`; click to unfold.
- **Ports**, `:5173` chips in `accent` at the end of the second line (or after the branch on a worktree
  row): TCP ports that programs running in the space's folder listen on. Hover: program and address;
  click: opens `http://localhost:5173` (`http://<machine>:5173` for a remote space) in the browser. A
  WSL machine under the Windows app keeps `localhost` (WSL forwards it; its Herdr name resolves
  nowhere), told by `microsoft`/`WSL` in its `/proc/sys/kernel/osrelease`, read once per machine (no
  such file, as on macOS, means not WSL; only a failed read is tried again).
- **Remote localhost links:** Ctrl/Cmd-click `http://localhost:5173`, `127.0.0.1`, `0.0.0.0` or
  `[::1]` with a port, printed in another machine's terminal. `link.js` exports `handleLink`, and
  `mod.json` declares the URL rule; a layout lists the mod in `link_handlers`. It reads where ssh
  goes for that machine with `ssh -G`, which doesn't connect, and if the port answers there within
  2 s, `nc -z -G 2`, opens the link on that address. Otherwise, mostly a server listening on
  localhost only, it starts `ssh -N -L <port>:localhost:<port> <target>` in a space on this
  computer named `tunnel <machine>:<port>`, waits up to 20 s for the port, which leaves room for a
  Touch ID prompt, and opens `http://localhost:<port>`. A second click goes through the same tunnel.
  Closing that space ends it. A port already taken on this computer gets a warning toast instead of
  a guess. A local terminal's link passes to Herdr's usual opener. The machine's name and target
  must match `SAFE_MACHINE`, and everything goes as argv.
- **Pull request**, `#42` before the ports: the newest PR from the space's branch, green when open, `dim`
  when draft, `ansi5` when merged; closed-unmerged ones are left out. Red when a check failed, amber
  when CI has been queued for over 45 minutes; resting on the badge opens a 320px card (`HoverCard`): number and title, branch, state and review pills
(`title` and `reviewDecision` come from the same `gh pr list` call), and each check with its time,
failed first, then running, queued, passed; over 8 checks the passed ones fold into `+N passed`.
Click opens it on GitHub.
- **Machine cards**: each machine is a card, 10px corners, a `border` line on `background`, 4px inside,
  8px apart. Its 30px header: a 13px grip (lucide `grip-vertical`, `grip.svg`), the machine icon, the
  name in semibold `foreground`, and the space count in a 10px badge on `raised`. Drag the grip onto
  another card to move the machine there: the dragged card goes to 50%, and a 2px `accent` line shows
  where it lands, above when moving up, below when moving down. The order is in shared
  `machines.order`. A click elsewhere on the header folds the card. The narrow rail draws no cards.
- **Machine rows** add the number of spaces, and CPU (`muted`) and memory (`dim`) in use (`12% 45%`, red from 90%) on
  connected machines.
- **A machine that isn't connected** keeps its header the same size: the dot takes the state's color,
  and one 22px line under the header says what's going on, with at most one button. Its spaces
  dim to 60%. From `hc machine ls --json`, read every 3 s while a machine is down or a login runs:
  - **reconnecting**, an `ansi4` blue dot and a slow dashed ring, `dashed-spinner.svg`, so it
    never looks like an agent working: `connecting`, or `unreachable` for under a
    minute. herdr-core redials on its own, so there's no button.
  - **unreachable**, `blocked` dot and `wifi-off.svg`: `not reachable · 4m`, `connection
    refused` or `host key`, the full error on hover. **Retry** logs in now.
  - **needs a login**, an `accent` ring and `fingerprint.svg`: `needs a login · next try 1:40`.
    The next try is counted from herdr-core's waits of 2 min, 5 min, then every 10 min, starting
    when the card first saw the machine need a login: herdr-core reports neither the timer nor
    when the login was refused. **Log in** is filled with `accent`.
  - **logging in…** while a login runs, with **Cancel**, which only hides it. Log in
    while it still runs shows it again: one login per machine at a time.
  - **no answer · 3m** when herdr-core gave up after 20 s without a hello: past the network, that's
    mostly an SSH agent such as 1Password still asking to use the key. Retry asks again.
  - **still not reachable** after a Retry that couldn't reach the machine, the reason on hover, with
    Retry again.
  - **login not answered** after 40 s of nothing, mostly a Touch ID prompt left waiting, with Log in.
  - **login refused** when the SSH agent refused to sign, `agent refused operation`: a Deny in
    1Password, or its prompt timing out, which 1Password reports the same way. ssh then falls back to a password, but this is a refusal, so the button is Log in.
  - **Tailscale needs login** when Tailscale SSH, in its check mode, wants a fresh login in the
    browser: `To authenticate, visit: <link>`. herdr-core sees only `no answer within 20 s`, since
    the server holds the connection until someone logs in. **Open link** opens that `https` link;
    the machine reconnects on its own once Tailscale lets it in.
  - **1Password not running** when the login failed and the SSH agent ssh uses for the machine,
    its `IdentityAgent`, doesn't answer, with a path that names 1Password. **Open** starts
    1Password. Another agent says **SSH agent not running**, with Log in. A missing agent alone
    isn't a failure: ssh then tries the machine's key files, and a key without a passphrase logs in.
  - **login wants typing** after a login that asked for a password, a passphrase or a code.
    **Open terminal** starts a space called `login <machine>` running
    `hc machine login <machine>`. The card then says **logging in, in a terminal**, with **Close**,
    which closes that space. The space also closes once the machine is back, and closing it
    yourself drops the card's line.
  - A login's result stays only while it fits: it goes once the machine's state changes or the
    machine is removed.
- **Logging in:** Retry and Log in run `login.exp`, an `expect` script, with the machine's name and
  ssh target, as arguments, never through a shell. On macOS it first checks the network without
  ssh: `ssh -G` for where ssh would go, then `nc -z -G 8` on that port, skipped behind a proxy. So
  no network fails in 8 s at most, and 1Password is never asked for a machine it can't reach. Next
  `ssh-add -l` against that `IdentityAgent`, which lists keys without asking for approval: exit 2
  means nothing answers there, which names the cause if the login then fails. Then
  it runs `hc machine login <machine>` at a terminal, which `hc` needs, and stops at the first thing
  a person would answer: a refusal from the SSH agent, a Tailscale login link, a password, a
  passphrase or a code. `hc` logs in, then has herdr-core connect at once, so a working key skips herdr-core's wait.
  It gives up after 40 s. Its exit codes start at 90, above `hc`'s own. Without `expect`, every
  login offers Open terminal, which needs nothing more.
- **The narrow rail** puts the state's dot on the machine icon; a click folds, as on a wide card.
  Logging in takes a labelled button.
- **Shared state:** `machines.status` holds `{ kind, since }` per machine that isn't connected, for
  pane-plus's header mark. Only herdr-core's state goes in, never a card's own logins, so every
  window writes the same thing. It is emptied when the mod closes.
- **Recent spaces** (up to 3, clock icon, `name · ~/folder`) under a machine with no spaces; click
  reopens one with `space.new`. A recent space that is asleep shows only as asleep.
- **Sleep:** hover a space row and click the moon at its right, `moon.svg` from lucide, or run
  **Spaces: sleep this space** from the palette for the shown space. Sleep refuses, with a warning
  toast naming them, while an agent in the space is `working` or `blocked`: it never cuts off work
  or a question waiting for you. Otherwise it writes the space down, then closes it with
  `space.close`, which ends every terminal in it and their sub-agents. What it writes, per pane:
  - **an agent** resumes its conversation: `claude --resume <id>`, `codex resume <id>`, `pi` and
    `pig --session <id>`, `opencode --session <id>`, `hermes --resume <id>`. The id comes from the
    terminal's `agent.session` label, which the repo's SessionStart hook writes; else, for Claude
    Code, from its own record of the running process, `~/.claude/sessions/<pid>.json`, found among
    the processes under the terminal by `CLAUDE_SESSION_SCRIPT`; else from the `--resume` or
    `--session` it was started with. An agent with no id comes back as a shell in its folder, and
    the toast says so.
  - **a program in front of the shell**, such as `btop`, `top` or `watch nvidia-smi`, runs again in
    a shell that stays when it quits. It's `hc get`'s `foreground`, looking through the wrapper
    Herdr starts a tab's `argv` in. When Herdr can't read it, as for macOS's setuid `top`,
    `FOREGROUND_SCRIPT` asks `ps` for the leader of the tty's foreground process group, with exact
    arguments from `/proc/<pid>/cmdline` on Linux.
  - **a plain shell** comes back as a shell in its last folder.
  - **a mod pane** comes back with its props.

  The space's tabs, their names, the splits and their sizes come from the machine's layout document,
  read with `doc.get` through `hc connect`: the same tree Herdr keeps, `row` for side by side and
  `column` for stacked, with each pane's weight and name.
- **Sleeping spaces** sit at the bottom of their machine's card under `☾ n asleep`, which folds
  them; the fold is kept per window in `localStorage` as `sleep.folded`. A row is 34px: the moon,
  the space's name, and `2 tabs · Claude, btop, shell` under it at 65%, and a **Wake** button with a
  sun, `sun.svg` from lucide, on `raised` with a `border` line. The button and the whole row wake
  it. Hover for every tab's panes and folders. There is no forget: a space you don't want back can
  be woken and closed. **Spaces: wake a sleeping space…** opens a dialog of them all, and **Spaces:
  wake the last space put to sleep** undoes the last Sleep.
- **Wake** builds the space again on its machine: `space.new` with the first tab's first pane and its
  name, `tab.new` for each other tab, then each tab's splits and pane names with `pane.rename`. Then
  it selects the tab that was showing, focuses that tab's first pane, moves the space back to its
  place in the list with `space.move`, and sets the sizes. A split's new terminal opens with `pane.focus` and `terminal.open`, since
  `pane.split` takes no folder; a mod pane splits off with `pane.split`. `splitSteps` orders the
  splits so each pane is split off the one before it, siblings first: Herdr puts a split in the
  same direction beside its pane, in the same row or column. The sizes go into the layout document
  with one `doc.set`, against the version just read, once the new tabs have the saved shape; on a
  conflict it reads again. If it never fits, the panes keep equal sizes. The record goes once the
  space is back; if Wake fails, it stays asleep and a toast says why.

**How it behaves:** click a space to switch, a tab row to select that tab; right-click and drag as in
`spaces`. The list scrolls to the active space only when the active space changes, and not when the
new one is in the machine card already revealed, since it was just picked there. A re-render, a
timer or the list changing size never scrolls it, so a scrolled list stays where you left it. Working times refresh every 30 s. Git is re-read when the space's folder changes. Ports are
read every 10 s per machine, from a constant script: `ss -ltnpH` plus each listener's `/proc/<pid>/cwd`
on Linux, `lsof` on macOS. A socket belongs to the space whose folder, or one of whose panes' live folders, holds the
program's folder most closely (a worktree's server shows on the worktree, not on the checkout around it); home folders take
none; ports from 32768 up (private, ephemeral sockets) and the agents' own (`claude`, `codex`,
`opencode`, `pi`, `hermes`) are left out. Pull requests come from
`gh pr list --state all --json number,headRefName,state,isDraft,url,statusCheckRollup` per repo, at most
every 5 minutes, only for repos with a space on a branch other than `main`/`master`, after the ports (a
slow `gh` never holds up the port chips). Machine load reads `/proc/stat` and
`/proc/meminfo` every 4 s; a machine without `/proc/stat`, such as macOS, runs the constant
`MAC_LOAD_SCRIPT` (`sysctl`, summed `ps -A -o %cpu=`, `vm_stat`) instead, parsed by `macLoad` in `extras.mjs`. With the window in the background: ports once a minute, load every 30 s. With the sidebar narrowed to
a rail nothing is polled: the rail shows none of it. While the window is hidden, covered or minimized,
`window()?.visible === false`, no poll runs at all: ports, load, machines and git all wait.

**Built from:** a copy of the shipped `spaces` mod (herdr-app 0.1.12). Its own helpers are in
`extras.mjs` (pure: `tilde`, `tabLabel`, `changedCount`, `PORTS_SCRIPT`, `parseListeners`,
`assignPorts`, `portUrl`, `isWsl`, `prsByBranch`, CPU/memory parsing, `connection`, `nextLoginTry`). Uses `exec("sh", ["-c", PORTS_SCRIPT], { on })`,
`exec("gh", …)`, `cx.open_url(url)` in the click handlers, `window()?.platform`, `readTextFile("/proc/…", { on })`,
`spaces()`, `machines()`, `panes()` (tab titles, agent names), `exec("git", ["status", "--porcelain=v2", "--branch"])`,
`readTextFile(appHome() + "/view.json")` for `recent` (no herdr function returns it), `run("tab.select")`,
`run("space.new")`, `run("space.close")`, `exec("expect", ["…/login.exp", machine])` and `hc(["machine", "ls", "--json"])` for logins.
Sleep and Wake live in `sleep.mjs`, pure: `leafOf`, `captureTree`, `sleepRecord`, `splitSteps`, `withWeights`,
`unwrap`, `claudeSession`, `parseForeground` and the constant scripts. They use `hc(["get", address, "--json"])`,
`exec("sh", ["-c", SCRIPT, "sh", arg], { on })`, `notify`, `shared`/`setShared` for the records and
`run("space.new" | "tab.new" | "tab.close" | "pane.split" | "pane.focus" | "terminal.open" | "pane.rename" | "space.close")`; icons from the shipped `workspace-chrome` mod (`spinner.svg`, `clock.svg`,
`chevron-right.svg`, `chevron-down.svg`).

**Watch out:**
- A login's Cancel only hides it: the login itself runs until it ends, 48 s at most, and `exec`
  kills it at 55 s.
- The "next try" time is an estimate, counted from when the card first saw the refusal.
- Each window's card runs its own logins, so two windows can each log in to the same machine.
- `recent` entries may have no `machine` field; those are treated as this computer's.
- Herdr keeps closed spaces in `recent` and has no command to drop one.
- The git count runs `git status` per space; a huge repo makes the line appear a moment later.
- No `gh`, or not logged in, or no GitHub remote: no badge, nothing else changes. Same for `ss`/`lsof`.
- `ss` sees only your own processes' pids, which is what a space runs anyway.
- A remote port bound to `127.0.0.1` there can't be opened from here; the tooltip shows the address.
- The WSL check can't tell a WSL instance on this computer from one on another PC (the mod knows no
  machine's host), so a WSL machine on another PC also gets `localhost` links, which point at this
  computer instead.
- Sleeping records are kept by this window's app, in shared state, for every machine. Another
  computer's Herdr doesn't see them, and waking a remote space needs that machine connected.
- Wake starts a new space: its id and terminal addresses are new, and it isn't where the old one
  was in the list. Scrollback is gone, and a program that was mid-task starts over: Sleep is for
  idle spaces.
- Wake's splits move the keyboard focus to each new pane as it builds, so typing during a wake can
  land in the waking space. The space shows at the end of its machine's list for that moment.
- A space picked with the keyboard inside the card already revealed isn't scrolled to, when it is
  out of view.
- A command runs again with the arguments it had. On macOS, when only `ps` could read it, quoted
  arguments with spaces are split at the spaces.
- Herdr's right-click menu for a space is the shipped `menu` mod, which no mod can add to, so Sleep
  is the hover moon and the palette.
- The mod is a copy: when Herdr ships a new `spaces`, merge it (see the repo's README).

**Done when:**
- `herdr-app check mods/spaces-plus` passes and `node mods/spaces-plus/test_logic.mjs` prints `ok`.
- A space in a repo with one edited file shows `1 changed`; a second tab makes `2 tabs` appear and lists
  both tabs under the active space; `tab.settle` on one folds it into `1 tab put away`.
- An agent waiting for approval shows `Needs you` on its space.
- `python3 -m http.server 5173 --bind 127.0.0.1` in a space's folder shows `:5173` within 10 s; a
  worktree on a branch with an open PR shows its `#number`.
- A space of your own with two named tabs, a split, a Claude Code pane that has answered once, `top`
  and a shell in another folder: Sleep ends all of its processes and lists it under `1 asleep`;
  Spaces: wake the last space put to sleep brings back the tabs, splits, sizes, folders, `top`
  running, and Claude in the same conversation.
