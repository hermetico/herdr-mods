// spaces-plus: a copy of Herdr's shipped `spaces` mod. Adds: a second line (folder, tab count,
// git with changed-file count), the space's agent status, the active space's tabs (settled ones
// folded), space counts and state on machine rows, and recent spaces to reopen under an empty machine.
// Also: the ports a space's programs listen on (click:
// open in the browser), the pull request of its branch (gh; click: open it), CPU and memory on
// machine rows. Sleep and Wake: a space's programs end and it waits, dimmed under its machine, until
// clicked; sleep.mjs holds that logic. Its own helpers live in extras.mjs. Merge `spaces` updates via the repo's upstream branch.
// Workspace spaces: stable colored avatars, worktrees under their checkout,
// grouped by machine when more than one is known. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind. Agent state lives in the agents list, not here. Click to
// switch, right-click for its menu, drag to reorder.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, HoverCard, ScrollHandle } from "gpui-base";
import { agents, spaces, machines, panes, run, openOverlay, exec, hc, theme, shared, setShared, watchFolder, window, layout, readTextFile, appHome, notify, props, closeOverlay, nextCommand } from "herdr";
import { machineOrder, moveMachine, MAC_LOAD_SCRIPT, macLoad, PORTS_SCRIPT, assignPorts, portsOf, spaceFolders, changedCount, ciStatus, cpuPercent, prCard, connection, cpuTimes, duration, isWsl, loginOutcome, SAFE_MACHINE, memPercent, offlineTimes, parseListeners, portUrl, prsByBranch, tabLabel, tilde } from "./extras.mjs";
// spaces-plus: Sleep and Wake.
import { SLEEPING, WAKE_NOW, CLAUDE_SESSION_SCRIPT, DOC_SCRIPT, FOREGROUND_SCRIPT, agentOf, blockTerminals, busyAgents, claudeSession, docAnswer, docRequest, docSpace, leafLabel, leafOf, leaves, localId, parseForeground, sleepingList, sleepRecord, sleepSummary, splitSteps, withWeights } from "./sleep.mjs";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
// spaces-plus: the space's place and every live folder of its panes.
const folders = (s, ps) => {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return spaceFolders(place(s, ps), ps.filter((p) => tabs.has(p.tab) && p.cwd).map((p) => p.cwd));
};
const rowHeight = ({ tree }, two) => (two ? 40 : tree ? 28 : 30);
const RAIL_CELL = 32;
// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
const SIDE_MIN = 48;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

// What a stored color name looks like on an avatar (the same in every mod
// that draws space avatars): one strong color per hue, light and dark alike.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;
function spaceAvatar(name) {
  return EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?");
}

// A space speaks up only when something in it needs you.
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

export default class Spaces extends View {
  init(_props, cx) {
    // spaces-plus: the palette's Wake dialog is a copy of this mod that only lists sleeping spaces.
    if (_props?.wake) return;
    this.initSleep(cx);
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    this.offlineSince = {}; // first observation, not the actual disconnect time
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    // spaces-plus: what each machine's card shows of its login, and the login running, by machine.
    this.logins = {};
    this.running = {};
    this.refused = {}; // machine -> when it was first seen needing a login, for the next-try countdown
    this.recent = [];
    this.showSettled = false;
    this.tabsShown = localStorage.getItem("tabs.shown") !== "false"; // spaces-plus: the tab rows under the active space
    this.ports = new Map(); // JSON [machine, folder] -> [{ host, port, name }]
    this.sharesLocalhost = new Map(); // spaces-plus: machine -> true when its localhost is this computer's (WSL under a Windows app)
    this.prs = {}; // repo -> { at, branches: Map branch -> { number, state, draft, url } }
    this.load = {}; // machine ("" here) -> { prev, cpu, mem }
    this.macs = new Set(); // spaces-plus: machines read with MAC_LOAD_SCRIPT (no /proc)
    this.refreshMachines(cx);
    this.refreshPorts(cx);
    // spaces-plus: the polls rest while the window is hidden, covered or minimized.
    const away = () => window()?.visible === false;
    cx.timer.every(10000, (cx) => { if (!away()) this.refreshPorts(cx); });
    cx.timer.every(4000, (cx) => { if (!away()) this.refreshLoad(cx); });
    cx.timer.every(15000, cx => { if (!away()) this.refreshMachines(cx); });
    // spaces-plus: every 3 s while a machine is down, so its card keeps up.
    cx.timer.every(3000, (cx) => {
      if (away()) return;
      const down = this.machines.some((m) => m.state !== "connected") || machines().some((m) => m.name && m.layout === "unavailable");
      if (down || Object.keys(this.running).length) this.refreshMachines(cx);
    });
    cx.timer.every(30000, (cx) => cx.notify()); // working-since times
    // Refresh only when the refs or the changed files could have changed (see `due`).
    cx.timer.every(250, (cx) => { if (!away()) this.checkNew(cx); });
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0) {
          this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary);
          this.offlineSince = offlineTimes(this.machines, this.offlineSince);
          this.afterMachines(cx);
        }
      } catch {}
      // Closed spaces (`recent` in view.json: {name, folder, machine?}); no herdr function reads them.
      try { this.recent = JSON.parse(await readTextFile(`${appHome()}/view.json`) ?? "{}").recent ?? []; } catch {}
      cx.notify();
    });
  }

  // Listening ports per space folder, one look per machine with spaces; once a minute while the
  // window is in the background.
  refreshPorts(cx) {
    // spaces-plus: nothing polled here is drawn on the rail.
    if (this.portsBusy || narrow() || (!window()?.active && Date.now() - (this.portsAt ?? 0) < 60000)) return;
    this.portsBusy = true;
    this.portsAt = Date.now();
    const sp = spaces(), ps = panes();
    const byMachine = new Map();
    for (const s of sp) {
      const m = s.machine ?? null;
      // spaces-plus: every pane's folder too, so a server run from a tab in a repo finds its space.
      byMachine.set(m, [...(byMachine.get(m) ?? []), ...folders(s, ps)]);
    }
    cx.spawn(async (cx) => {
      const next = new Map();
      for (const [on, folders] of byMachine) {
        try {
          const r = await exec("sh", ["-c", PORTS_SCRIPT], { on });
          for (const [f, list] of assignPorts(parseListeners(r.stdout), folders)) next.set(JSON.stringify([on, f]), list);
          // spaces-plus: WSL forwards its localhost to Windows, where its Herdr name resolves nowhere.
          // Asked once per machine: no such file (macOS, BSD) is not WSL; a rejected read is asked again.
          if (on && !this.sharesLocalhost.has(on) && window()?.platform === "windows") {
            try { this.sharesLocalhost.set(on, isWsl(await readTextFile("/proc/sys/kernel/osrelease", { on }))); } catch {}
          }
        } catch {} // the machine is away: no ports shown for it
      }
      this.ports = next;
      this.portsBusy = false;
      cx.notify();
      // spaces-plus: gh can take its full 30 s; port chips don't wait for it.
      if (this.prsBusy) return;
      this.prsBusy = true;
      try { await this.refreshPrs(sp, ps); } finally { this.prsBusy = false; }
      cx.notify();
    });
  }

  // Each shown repo's pull requests by branch, from `gh` on its machine, at most every 5 minutes.
  // Only repos with a space on a branch other than main/master; no gh or no login: none shown.
  async refreshPrs(sp, ps) {
    const now = Date.now();
    const seen = new Set();
    for (const s of sp) {
      const g = this.git[where(s, ps)];
      if (!g?.branch || ["main", "master"].includes(g.branch) || seen.has(g.repo)) continue;
      seen.add(g.repo);
      if (now - (this.prs[g.repo]?.at ?? 0) < 300000) continue;
      this.prs[g.repo] = { at: now, branches: this.prs[g.repo]?.branches ?? new Map() };
      try {
        const r = await exec("gh", ["pr", "list", "--state", "all", "--limit", "100", "--json", "number,headRefName,state,isDraft,url,title,reviewDecision,statusCheckRollup"], { cwd: place(s, ps), on: s.machine ?? null });
        if (r.code === 0) this.prs[g.repo].branches = prsByBranch(r.stdout, this.prs[g.repo].branches, now);
      } catch {}
    }
  }

  pr(g) {
    return g?.branch && !["main", "master"].includes(g.branch) ? this.prs[g.repo]?.branches.get(g.branch) ?? null : null;
  }

  // CPU and memory of each machine with a header row (this computer too), from its /proc; every
  // 30 s while the window is in the background.
  refreshLoad(cx) {
    if (this.loadBusy || narrow() || !this.machines.length || (!window()?.active && Date.now() - (this.loadAt ?? 0) < 30000)) return;
    this.loadBusy = true;
    this.loadAt = Date.now();
    const names = ["", ...this.machines.filter((m) => m.state === "connected").map((m) => m.name)];
    cx.spawn(async (cx) => {
      for (const m of names) {
        const on = m || null;
        // spaces-plus: macOS has no /proc; a machine without it is read with MAC_LOAD_SCRIPT.
        if (this.macs.has(m) || (await readTextFile("/proc/stat", { on }).catch(() => null)) === null) {
          const load = macLoad((await exec("sh", ["-c", MAC_LOAD_SCRIPT], { on }).catch(() => null))?.stdout);
          if (load) { this.macs.add(m); this.load[m] = { prev: null, cpu: load.cpu, mem: Math.round((100 * load.used) / load.total) }; continue; }
          this.macs.delete(m);
        }
        const [stat, mem] = await Promise.all([readTextFile("/proc/stat", { on }).catch(() => null), readTextFile("/proc/meminfo", { on }).catch(() => null)]);
        const now = cpuTimes(stat);
        const old = this.load[m];
        this.load[m] = now ? { prev: now, cpu: cpuPercent(old?.prev, now) ?? old?.cpu ?? null, mem: memPercent(mem) } : null;
      }
      this.loadBusy = false;
      cx.notify();
    });
  }

  // A machine row's CPU and memory in use; red from 90%.
  loadChip(l, t, m) {
    const pct = (v) => (v === null ? "\u2014" : `${v}%`);
    const hot = (v) => (v ?? 0) >= 90;
    // No separator between the two: a narrow sidebar needs the room for the machine's name.
    return h_flex().id(`load-${m ?? "local"}`).flex_none().gap(5).text_size(10.5)
      .tooltip(`${m ?? "This computer"}: CPU ${pct(l.cpu)}, memory ${pct(l.mem)} in use`)
      .when(l.cpu !== null, (el) => el.child(div().text_color(hot(l.cpu) ? t.blocked : t.muted).child(pct(l.cpu))))
      .child(div().text_color(hot(l.mem) ? t.blocked : t.dim).child(pct(l.mem)));
  }

  // spaces-plus: the pull request badge's hover card (title, state and review, each check).
  prCard(pr, g, t) {
    const c = prCard(pr);
    const pill = ([text, tone]) => div().flex_none().px(7).h(18).rounded(5).bg((t[tone] ?? t.dim).slice(0, 7) + "26").text_size(10.5).font_semibold().text_color(t[tone] ?? t.dim).flex().items_center().child(text);
    return v_flex().w(320).text_size(11.8).bg(t.popover ?? t.chrome).border(1).border_color(t.border).rounded(8).shadow_lg()
      .child(v_flex().px(14).pt(10).pb(10).gap(4)
        .child(h_flex().gap(8).child(div().flex_none().font_bold().text_color(t.ansi5).child(`#${pr.number}`)).child(div().flex_1().min_w(0).truncate().font_bold().text_color(t.foreground).child(pr.title || g.branch)))
        .child(div().truncate().text_size(11).text_color(t.dim).child(g.branch))
        .child(h_flex().pt(4).gap(6).child(pill(c.state)).when(Boolean(c.review), (el) => el.child(pill(c.review)))))
      .when(c.rows.length > 0, (el) => el.child(v_flex().px(14).py(10).gap(6).border_t(1).border_color(t.border)
        .child(div().text_size(11).text_color(t.muted).child(`Checks · ${c.summary}`))
        .children(c.rows.map((r) => h_flex().gap(8).items_center()
          .child(div().w(12).flex_none().font_bold().text_color(t[r.tone]).child(r.mark))
          .child(div().flex_1().min_w(0).truncate().text_color(r.mark === "✗" ? t.foreground : t.muted).child(r.name))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(r.right))))
        .when(c.more > 0, (el) => el.child(div().pl(20).text_size(11).text_color(t.dim).child(`+${c.more} passed`)))))
      .child(div().px(14).py(8).border_t(1).border_color(t.border).text_size(11).text_color(t.dim).child("click: open on GitHub"));
  }

  // The space's ports and its branch's pull request, as small clickable chips.
  chips(w, g, t, ps) {
    const out = [];
    const pr = this.pr(g);
    if (pr) {
      const ci = ciStatus(pr.checks);
      const color = ci?.tone === "error" ? t.ansi1 : ci?.tone === "warning" ? t.ansi3 : pr.state === "MERGED" ? t.ansi5 : pr.draft ? t.dim : t.ansi2;
      out.push(HoverCard.new(`pr-card-${w.id}`).open_delay(300).content(this.prCard(pr, g, t)).trigger(div().id(`pr-${w.id}`).flex_none().text_color(color).hover((s) => s.text_color(t.foreground))
        // spaces-plus: the app's own URL opener; Windows has no xdg-open or open.
        .on_click((_e, cx) => { cx.stop_propagation(); cx.open_url(pr.url); })
        .child(`#${pr.number}`)));
    }
    // spaces-plus: the ports of the space's place and of each of its panes' folders.
    for (const p of portsOf(this.ports, w.machine ?? null, folders(w, ps))) {
      const url = portUrl(p, w.machine ?? null, this.sharesLocalhost.get(w.machine) === true);
      out.push(div().id(`port-${w.id}-${p.port}`).flex_none().text_color(t.accent).hover((s) => s.text_color(t.foreground))
        .tooltip(`${p.name} listens on ${p.host}:${p.port}\nclick: open ${url}`)
        .on_click((_e, cx) => { cx.stop_propagation(); cx.open_url(url); })
        .child(`:${p.port}`));
    }
    return out;
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      // spaces-plus: `git status` for the changed-file count, without taking git's lock.
      const [branch, counts, status] = await Promise.all([
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
        exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v2"], { cwd, on }),
      ]);
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, changed: status.code === 0 ? changedCount(status.stdout) : 0, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: w.id } } });
  }

  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered() {
    const sp = spaces(), ps = panes();
    const ready = (w) => this.shown.has(w.id) || where(w, ps) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    const list = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null }));
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: null });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      const kids = list.filter((k) => nested(k) && k.g.repo === r.g.repo);
      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─" }));
    }
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = JSON.stringify([order, target, machines()]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(Date.now())) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter(r => this.shown.has(r.w.id));
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed) {
    const rows = this.ordered();
    const ps = panes();
    const draw = (r) => (collapsed ? [this.compact(r, t)] : [this.row(r, t, ps), ...(r.w.active && this.tabsShown ? this.tabRows(r.w, t, ps) : [])]);
    // Where the active space lands among the list's children, so the list can scroll to it. Each
    // machine is one card, so it's the card's place.
    this.activeAt = -1;
    this.activeIsCard = false; // spaces-plus: activeAt names a machine card, not a row
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => div().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(8).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (loading(null) && !rows.length) return [loadingRow(null)];
      const drawn = rows.map(draw);
      const at = rows.findIndex(r => r.w.active);
      if (at >= 0) this.activeAt = drawn.slice(0, at).reduce((n, d) => n + d.length, 0);
      return [...drawn.flat(), ...this.sleepRows(null, t, collapsed)]; // spaces-plus: sleeping spaces last
    }
    // spaces-plus: machines in the person's order (drag a header), each a card holding its spaces.
    const order = machineOrder(["", ...remote], shared("machines.order"));
    const machineNames = order.map((k) => k || null);
    return machineNames.map((m, cardAt) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      // spaces-plus: the connection's state, and the one thing to do about it.
      const view = m && !this.rebuilt(machine) ? connection(machine, this.offlineSince[m], this.logins[m], m, Date.now(), this.refused[m]) : null;
      const dotColor = !view ? (connected ? t.ansi2 : t.dim) : { reconnecting: t.ansi4, logging: t.accent, unreachable: t.blocked, login: t.accent, typing: t.accent, agent: t.accent }[view.kind];
      const folded = this.folded.has(m);
      // spaces-plus: a press on the header starts a drag; released on the same card it folds it.
      const key = m ?? "";
      const head = h_flex().id(`machine-${m ?? "local"}`).h(30).flex_none().px(collapsed ? 2 : 8).gap(7).items_center().rounded(7).text_size(11.5).text_color(t.dim)
        .when(Boolean(view), el => el.tooltip(view.tooltip))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click(() => this.fold(m))
        .when(!collapsed, el => el.ml(-4).child(div().id(`machine-grip-${m ?? "local"}`).flex_none().py(3).rounded(4).cursor_grab().text_color(t.dim)
          .hover(s => s.text_color(t.foreground).bg(t.raised))
          .tooltip("Drag to reorder")
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.machinePressed = key; this.machineOver = key; cx.notify(); })
          .child(svg("mods/spaces-plus/grip.svg").size(13))))
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .child(div().relative().flex_none().child(svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).text_color(connected ? t.muted : t.dim))
          .when(collapsed && Boolean(m), el => el.child(div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(dotColor))))
        .when(!collapsed, el => el.child(div().flex_shrink(1).min_w(0).truncate().font_semibold().text_color(connected ? t.foreground : t.dim).child(m ?? "This computer"))
          .when(mine.length > 0, el => el.child(div().flex_none().px(5).h(16).rounded(4).bg(t.raised).text_size(10).text_color(t.muted).flex().items_center().child(String(mine.length))))
          .child(div().flex_1())
          .when(connected && Boolean(this.load[m ?? ""]), el => el.child(this.loadChip(this.load[m ?? ""], t, m)))
          // spaces-plus: no "connected" word: the green dot says it, and the name keeps the room.
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .child(this.machineDot(view, connected, t))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .child(svg("mods/workspace-chrome/plus.svg").size(12)).when(!collapsed, el => el.child("New space there"));
      const card = (rows) => this.machineCard(key, order, rows, t, collapsed);
      if (!collapsed && rebuilt) return card([head]);
      // An empty machine offers its recently closed spaces back, up to three.
      const again = collapsed || !connected ? [] : this.recent.filter((r) => (r.machine ?? null) === m && r.folder && !this.asleep(r)).slice(0, 3).map((r, n) =>
        h_flex().id(`recent-${m ?? "local"}-${n}`).h(24).flex_none().px(8).gap(7).items_center().rounded(7)
          .text_size(11.5).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
          .tooltip(`Reopen ${r.name} in ${r.folder}`)
          .on_click(() => run("space.new", { name: r.name, folder: r.folder, machine: m ?? "" }))
          .child(svg("mods/workspace-chrome/clock.svg").size(12).flex_none().text_color(t.dim))
          .child(div().min_w(0).truncate().child(`${r.name} \u00b7 ${tilde(r.folder)}`)));
      // spaces-plus: reconnecting turns a slow dashed blue ring, unlike an agent's working spinner.
      const spins = view && (view.kind === "reconnecting" || view.kind === "logging");
      const icon = view && (view.kind === "reconnecting" ? "mods/spaces-plus/dashed-spinner.svg" : view.kind === "logging" ? "mods/workspace-chrome/spinner.svg" : `mods/spaces-plus/${{ unreachable: "wifi-off", login: "fingerprint", typing: "circle-alert", agent: "power" }[view.kind]}.svg`);
      const status = !collapsed && view && !rebuilt ? [h_flex().id(`machine-status-${m}`).h(22).flex_none().pl(28).pr(6).gap(6).items_center()
        .text_size(10.5).text_color(t.muted).tooltip(view.tooltip)
        .child(spins ? svg(icon).size(11).flex_none().text_color(dotColor).spin(view.kind === "reconnecting" ? 2400 : 900) : svg(icon).size(11).flex_none().text_color(view.kind === "typing" ? t.blocked : dotColor))
        .child(div().flex_1().min_w(0).truncate().child(view.text))
        .when(Boolean(view.action), el => el.child(this.connectButton(m, view.action, t)))] : [];
      const dimmed = (el) => (view ? el.opacity(0.6) : el);
      if (!folded && mine.some(r => r.w.active)) { this.activeAt = cardAt; this.activeIsCard = true; }
      return card([head, ...status, ...(folded ? [] : mine.length ? mine.flatMap(draw).map(dimmed) : connected ? [loading(m) ? loadingRow(m) : empty, ...again] : []), ...(folded ? [] : this.sleepRows(m, t, collapsed))]);
    });
  }

  // spaces-plus: what the card's own logins left behind is dropped once it no longer fits: the
  // machine is back, its state changed since, the login space was closed, or the machine is gone.
  afterMachines(cx) {
    const names = new Set(this.machines.map((x) => x.name));
    for (const m of Object.keys(this.logins)) if (!names.has(m)) delete this.logins[m];
    for (const machine of this.machines) {
      const m = machine.name, login = this.logins[m];
      const space = spaces().find((w) => !w.machine && w.name === `login ${m}`);
      if (machine.state === "connected") {
        if (login && login.phase !== "waiting") delete this.logins[m];
        if (space) run("space.close", { id: space.id, confirmed: true });
      } else if (login?.phase === "terminal" && !space && Date.now() - login.at > 10000) delete this.logins[m]; // its space may not show yet
      else if (login && login.phase !== "waiting" && login.phase !== "terminal" && login.state !== machine.state) delete this.logins[m];
      if (machine.state === "needs_login") this.refused[m] ??= Date.now();
      else delete this.refused[m];
    }
    this.publishStatus();
  }

  // What herdr-core says of each machine that isn't connected, for pane-plus's header mark. Only
  // herdr-core's state, never this card's logins, so every window publishes the same thing.
  publishStatus() {
    const status = {};
    for (const machine of this.machines) {
      const view = connection(machine, this.offlineSince[machine.name], null);
      if (view) status[machine.name] = { kind: view.kind, since: machine.since_ms ?? this.offlineSince[machine.name] ?? null };
    }
    if (JSON.stringify(status) !== JSON.stringify(shared("machines.status") ?? {})) setShared("machines.status", status);
  }

  // Nothing stale for pane-plus once this mod is gone.
  async close() {
    setShared("machines.status", {});
  }

  // `hc machine login` logs in, then has herdr-core connect at once. It runs only at a terminal:
  // login.exp gives it one, checks the network first, and stops at the first prompt a person would
  // answer. One login per machine at a time: Log in while one still runs, after a Cancel, shows it again.
  login(m, cx) {
    if (!SAFE_MACHINE.test(m)) return;
    if (this.running[m]) {
      this.logins[m] = { phase: "waiting", tries: this.running[m] };
      cx.notify();
      return;
    }
    const machine = this.machines.find((x) => x.name === m);
    const target = !machine?.via && SAFE_MACHINE.test(machine?.target ?? "") ? machine.target : "";
    const tries = (this.loginTries = (this.loginTries ?? 0) + 1);
    this.running[m] = tries;
    this.logins[m] = { phase: "waiting", tries };
    cx.notify();
    cx.spawn(async (cx) => {
      let outcome;
      try {
        const r = await exec("expect", [`${appHome()}/mods/spaces-plus/login.exp`, m, target], { timeout: 55000 });
        outcome = loginOutcome(r.code, `${r.stdout}\n${r.stderr}`);
      } catch (e) {
        // Killed at the limit: nothing answered. Otherwise no expect here: a terminal can still log in.
        outcome = { kind: /tim(e|ed) ?out/i.test(String(e?.message ?? e)) ? "unanswered" : "typing" };
      }
      if (this.running[m] === tries) delete this.running[m];
      if (this.logins[m]?.tries === tries) {
        const state = this.machines.find((x) => x.name === m)?.state;
        if (outcome.kind === "ok") delete this.logins[m];
        else if (outcome.kind === "network") this.logins[m] = { phase: "failed", why: outcome.why, state };
        else this.logins[m] = { phase: outcome.kind, url: outcome.url, onePassword: outcome.onePassword, state };
      }
      this.refreshMachines(cx);
    });
  }

  // Hides the login; the login itself runs until it ends, at most 55 s.
  cancelLogin(m, cx) {
    delete this.logins[m];
    cx.notify();
  }

  loginTerminal(m, cx) {
    if (!SAFE_MACHINE.test(m)) return;
    this.logins[m] = { phase: "terminal", at: Date.now() };
    run("space.new", { name: `login ${m}`, machine: "", argv: ["hc", "machine", "login", m], focus: true });
    cx.notify();
  }

  closeLoginTerminal(m, cx) {
    const space = spaces().find((w) => !w.machine && w.name === `login ${m}`);
    if (space) run("space.close", { id: space.id, confirmed: true });
    delete this.logins[m];
    cx.notify();
  }

  connectButton(m, action, t) {
    const strong = action === "login" || action === "terminal" || action === "link" || action === "open1p";
    return h_flex().id(`machine-${action}-${m}`).flex_none().h(20).px(7).gap(4).items_center().rounded(5).text_size(10.5).cursor_pointer()
      .when(strong, (el) => el.bg(t.accent).text_color(t.accent_foreground).font_semibold())
      .when(action === "retry", (el) => el.bg(t.raised).text_color(t.foreground))
      .when(action === "cancel" || action === "close", (el) => el.text_color(t.muted).hover((st) => st.text_color(t.foreground)))
      .hover((st) => st.opacity(0.85))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (action === "cancel") this.cancelLogin(m, cx);
        else if (action === "close") this.closeLoginTerminal(m, cx);
        else if (action === "terminal") this.loginTerminal(m, cx);
        else if (action === "link") { const url = this.logins[m]?.url; if (/^https:\/\/\S+$/.test(url ?? "")) cx.open_url(url); }
        else if (action === "open1p") cx.spawn(async (cx) => { await exec("open", ["-a", "1Password"]).catch(() => null); delete this.logins[m]; cx.notify(); });
        else this.login(m, cx);
      })
      .when(action === "retry", (el) => el.child(svg("mods/spaces-plus/rotate-cw.svg").size(10)))
      .when(action === "terminal", (el) => el.child(svg("mods/workspace-chrome/terminal.svg").size(10)))
      .when(action === "link", (el) => el.child(svg("mods/spaces-plus/external-link.svg").size(10)))
      .child({ retry: "Retry", login: "Log in", cancel: "Cancel", close: "Close", terminal: "Open terminal", link: "Open link", open1p: "Open" }[action]);
  }

  // The machine's dot: green when connected, the state's color otherwise; a ring around it when
  // it waits for a login.
  machineDot(view, connected, t) {
    if (!view) return div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim);
    const color = { reconnecting: t.ansi4, logging: t.accent, unreachable: t.blocked, login: t.accent, typing: t.accent, agent: t.accent }[view.kind];
    if (view.kind !== "login" && view.kind !== "typing" && view.kind !== "agent") return div().size(6).rounded(3).flex_none().bg(color);
    return div().size(10).rounded(5).flex_none().border_1().border_color(color).flex().items_center().justify_center()
      .child(div().size(4).rounded(2).bg(color));
  }

  fold(m) {
    this.folded.has(m) ? this.folded.delete(m) : this.folded.add(m);
    localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
  }

  // spaces-plus: one machine's card. Dragging a header's grip over another card shows where it
  // lands, and releasing moves it there.
  machineCard(key, order, rows, t, collapsed) {
    const from = this.machinePressed ?? null, here = from !== null && this.machineOver === key && from !== key;
    const below = here && order.indexOf(from) < order.indexOf(key);
    return v_flex().id(`machine-card-${key || "local"}`).relative().flex_none().gap(1)
      .when(!collapsed, (el) => el.p(4).rounded(10).border_1().border_color(t.border).bg(t.background))
      .when(from === key && this.machineOver !== key, (el) => el.opacity(0.5))
      .when(here, (el) => el.child(div().absolute().left(6).right(6).h(2).rounded(1).bg(t.accent).when(below, (l) => l.bottom(-6)).when(!below, (l) => l.top(-6))))
      .on_mouse_move((_e, cx) => {
        if (this.machinePressed == null || this.machineOver === key) return;
        this.machineOver = key;
        cx.notify();
      })
      .on_mouse_up("left", (_e, cx) => {
        const start = this.machinePressed;
        this.machinePressed = null;
        this.machineOver = null;
        if (start == null) return;
        if (start !== key) setShared("machines.order", moveMachine(order, start, key));
        cx.notify();
      })
      .children(rows);
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go: nearly every space is on one. When the row is full, it
  // and the name both start from their text's width and give way in proportion.
  gitTail(g, tree, name, t, chips = []) {
    const raw = g.branch ?? "detached";
    const fullName = name.toLowerCase();
    const emoji = EMOJI.exec(name)?.[0];
    const label = emoji ? name.slice(emoji.length).trim().toLowerCase() : fullName;
    const same = (a) => {
      const text = a.toLowerCase();
      return text === fullName || text === label;
    };
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    const repo = tree || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .flex_auto()
      .min_w(where ? SIDE_MIN : 0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)))
      .children(chips);
  }

  // The space's most urgent agent: Needs you, a spinner, or a dot for done; idle says nothing.
  status(t, s) {
    if (s === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    if (s === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (s === "done") return div().size(7).mx(3).flex_none().rounded(4).bg(t.done);
    return null;
  }

  // Line two, only when it has something: git (repo/branch, ahead/behind, changed files) or
  // the folder, then the tab count when there is more than one.
  detail(w, g, name, t, ps) {
    const tabs = w.tabs.filter((x) => !x.settled).length;
    const parts = [];
    if (g) {
      const raw = g.branch ?? "detached";
      const same = (a) => a.toLowerCase() === name.toLowerCase();
      const where = [same(g.name) ? "" : g.name, same(raw) || raw === "master" || raw === "main" ? "" : raw].filter(Boolean).join(" \u00b7 ");
      if (where) parts.push(div().min_w(0).truncate().child(where));
      if (g.ahead > 0) parts.push(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`));
      if (g.behind > 0) parts.push(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`));
      if (g.changed > 0) parts.push(div().flex_none().child(`${g.changed} changed`));
    } else if (tabs > 1) parts.push(div().min_w(0).truncate().child(tilde(place(w, ps))));
    if (tabs > 1) parts.push(div().flex_none().child(`${tabs} tabs`));
    parts.push(...this.chips(w, g, t, ps));
    if (!parts.length) return null;
    return h_flex().min_w(0).gap(5).items_center().text_size(11).text_color(t.dim)
      .children(parts.flatMap((p, n) => (n ? [div().flex_none().child("\u00b7"), p] : [p])));
  }

  // The active space's tabs (2 or more, or any put away): name, status, how long it has been working.
  tabRows(w, t, ps) {
    const live = w.tabs.filter((x) => !x.settled);
    const away = w.tabs.filter((x) => x.settled);
    // spaces-plus: the toggle asks for the tabs, so a lone tab is listed too.
    if (!live.length && !away.length) return [];
    const now = Date.now();
    const tabRow = (x) => {
      const word = x.status === "working" && x.working_since ? `working ${duration(now - x.working_since)}` : x.status === "blocked" ? "needs you" : x.status === "done" ? "done" : "";
      return h_flex().id(`tab-${x.id}`).h(22).flex_none().pl(35).pr(8).gap(6).items_center().rounded(6).text_size(11.5)
        .when(x.active && !x.settled, (el) => el.bg(t.raised))
        .hover((s) => s.bg(t.hover))
        .on_click(() => run("tab.select", { id: x.id }))
        .child(div().flex_1().min_w(0).truncate().text_color(x.active ? t.foreground : t.muted).child(tabLabel(x, ps)))
        .when(Boolean(word), (el) => el.child(div().flex_none().text_size(10.5).text_color(t[x.status] ?? t.dim).child(word)));
    };
    const rows = live.map(tabRow);
    if (away.length) {
      rows.push(h_flex().id(`settled-${w.id}`).h(22).flex_none().pl(35).pr(8).gap(5).items_center().rounded(6).text_size(11).text_color(t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { this.showSettled = !this.showSettled; cx.notify(); })
        .child(svg(`mods/workspace-chrome/chevron-${this.showSettled ? "down" : "right"}.svg`).size(11).flex_none())
        .child(`${away.length} ${away.length === 1 ? "tab" : "tabs"} put away`));
      if (this.showSettled) rows.push(...away.map(tabRow));
    }
    return rows;
  }

  row({ w, i, g, tree }, t, ps) {
    const on = w.active;
    const name = w.name;
    const second = tree ? null : this.detail(w, g, name, t, ps);
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(s => s.id === this.pressed);
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(rowHeight({ tree }, Boolean(second)))
      .flex_none()
      .justify_center()
      .rounded(8)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        const source = spaces().find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) run("space.select", { id: w.id });
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .on_hover((h, cx) => this.hoverRow(w.id, h, cx)) // spaces-plus: the moon shows on hover
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          // spaces-plus: one dot per agent in the space, in its status color, where the letter avatar was.
          .when(!tree, el => el.child(this.agentDots(w, t)))
          .child(v_flex().flex_1().min_w(0).gap(1)
            .child(h_flex().min_w(0).gap(5).items_center()
              .child(div().flex_shrink(0).max_w(150).truncate().text_color(t.foreground).child(name))
              .child(tree && g ? this.gitTail(g, tree, name, t, this.chips(w, g, t, ps)) : div().flex_1()))
            .when(Boolean(second), (el) => el.child(second)))
          .when(w.status === "blocked", (el) => el.child(this.status(t, w.status)))
          .when(this.hovered === w.id, (el) => el.child(this.sleepButton(w, t))),
      );
  }

  // spaces-plus: up to four dots, two by two, for the space's agents; none when it has no agent.
  agentDots(w, t) {
    const list = agents().filter((a) => a.space === w.id).slice(0, 4);
    const dot = (a) => div().id(`agent-dot-${a.pane}`).size(list.length === 1 ? 8 : 6).rounded(4).flex_none()
      .bg(t[a.status] ?? t.idle).when(a.status === "idle", (d) => d.opacity(0.6))
      .tooltip(`${a.title || a.app || "Agent"}: ${a.status === "blocked" ? "needs you" : a.status}`);
    return h_flex().w(18).h(18).flex_none().flex_wrap().gap(2).items_center().justify_center().children(list.map(dot));
  }

  compact({ w, i }, t) {
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .child(div().text_color(w.active ? t.foreground : t.muted).child(String(i + 1)))
      .child(div().absolute().right(5).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  render() {
    const t = theme();
    if (props()?.wake) return this.wakeDialog(t); // spaces-plus: the palette's Wake dialog
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    const list = this.grouped(t, collapsed);
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    // spaces-plus: only when the active space changes, never on a re-render, so a scrolled list stays
    // put. A card holds many spaces: one picked inside the card already revealed is in view, and
    // revealing the card again would pull a scrolled card back to its top.
    const active = sp.find(p => p.active)?.id;
    if (active !== this.revealed) {
      const sameCard = this.activeIsCard && this.activeAt === this.revealedAt;
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0 && !sameCard) this.scroll.scroll_to_item(this.activeAt);
    }
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .child(h_flex().h(31).pl(16).pr(10).items_center().justify_between().text_size(11.5).text_color(t.dim)
        .when(collapsed, el => el.pl(0).pr(0).justify_center())
        .when(!collapsed, el => el.child("Spaces").child(div().flex_1()))
        // spaces-plus: show or hide the active space's tab rows.
        .when(!collapsed, el => el.child(div().id("space-tabs").size(26).flex_none().flex().items_center().justify_center().rounded(6)
          .text_color(this.tabsShown ? t.muted : t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
          .tooltip(this.tabsShown ? "Hide tabs" : "Show tabs")
          .on_click((_e, cx) => { this.tabsShown = !this.tabsShown; localStorage.setItem("tabs.shown", String(this.tabsShown)); cx.notify(); })
          .child(svg(`mods/workspace-chrome/${this.tabsShown ? "layers" : "square"}.svg`).size(14))))
        .child(div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(6).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => run("space.new")).child(svg("mods/workspace-chrome/plus.svg").size(14))))
      .child(v_flex().flex_1().min_h(0).px(8).pb(14).gap(collapsed ? 0 : 8).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // spaces-plus: no reveal on a size change. It fired while the list was scrolled and pulled it back.
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; this.machinePressed = null; this.machineOver = null; cx.notify(); })
        .children(list));
  }

  // spaces-plus: Sleep and Wake, with the logic in sleep.mjs. Records live in shared state, so they survive a restart;
  // this computer keeps them, for other machines' spaces too.

  initSleep(cx) {
    this.hovered = null;
    this.dozing = new Set(); // space ids going to sleep now
    this.waking = new Set(); // record ids waking now
    try { this.sleepFolded = new Set(JSON.parse(localStorage.getItem("sleep.folded") ?? "[]")); } catch { this.sleepFolded = new Set(); }
    this.wakeSeen = shared(WAKE_NOW)?.at ?? null;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "sleep") { const w = spaces().find((x) => x.active); if (w) this.sleep(w, cx); }
        else if (c === "wake-last") { const r = sleepingList(shared(SLEEPING)).at(-1); if (r) this.wake(r, cx); }
        else if (c === "wake") openOverlay({ mod: "spaces-plus", kind: "dialog", width: 460, height: 380, props: { wake: true } });
      }
    });
    // The Wake dialog asks through shared state: its own copy closes before a wake is done.
    cx.timer.every(300, (cx) => {
      const ask = shared(WAKE_NOW);
      if (!ask?.at || ask.at === this.wakeSeen) return;
      this.wakeSeen = ask.at;
      const rec = sleepingList(shared(SLEEPING)).find((r) => r.id === ask.id);
      if (rec) this.wake(rec, cx);
    });
  }

  hoverRow(id, on, cx) {
    const next = on ? id : this.hovered === id ? null : this.hovered;
    if (next !== this.hovered) { this.hovered = next; cx.notify(); }
  }

  // A recently closed space that is asleep shows once, as asleep.
  asleep(r) {
    return sleepingList(shared(SLEEPING)).some((x) => (x.machine ?? null) === (r.machine ?? null) && x.name === r.name);
  }

  sleepButton(w, t) {
    const busy = this.dozing.has(w.id);
    return div().id(`sleep-${w.id}`).size(20).flex_none().flex().items_center().justify_center().rounded(5)
      .text_color(t.dim).hover((s) => s.bg(t.raised).text_color(t.foreground))
      .tooltip(busy ? "Going to sleep…" : "Sleep: end its programs, wake it later from here")
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); })
      .on_mouse_up("left", (_e, cx) => { cx.stop_propagation(); if (!busy) cx.spawn(async (cx) => this.sleep(w, cx)); })
      .child(svg(busy ? "mods/workspace-chrome/spinner.svg" : "mods/spaces-plus/moon.svg").size(13).when(busy, (el) => el.spin(900)));
  }

  // Runs `args` on the space's machine with a constant script; null when it can't.
  async onMachine(machine, script, args, timeout = 10000) {
    try {
      const r = await exec("sh", ["-c", script, "sh", ...args], { on: machine, timeout });
      return r.code === 0 ? r.stdout : null;
    } catch { return null; }
  }

  async layoutDoc(method, params, machine) {
    const out = await this.onMachine(null, DOC_SCRIPT, [docRequest(method, params, machine)], 15000);
    if (out == null) throw new Error("herdr-core didn't answer");
    return docAnswer(out);
  }

  // Writes down what the space holds, then closes it. Agents that are working or waiting for an answer
  // keep it awake: Sleep refuses and says which.
  async sleep(w, cx) {
    const say = (title, body, level) => notify({ title, body, level });
    const busy = busyAgents(agents(), w.id);
    if (busy.length) return say(`${w.name} stays awake`, `${busy.map((a) => a.title || a.app || a.address).join(", ")}: ${busy.length > 1 ? "agents are" : "an agent is"} working or waiting for you. Sleep it once they're done.`, "warning");
    if (this.dozing.has(w.id)) return;
    this.dozing.add(w.id);
    cx.notify();
    try {
      const m = w.machine ?? null;
      const ds = docSpace((await this.layoutDoc("doc.get", {}, m)).value, w.id, m);
      if (!ds) throw new Error("its layout isn't readable");
      const terms = {}, extra = {};
      for (const tab of ds.tabs ?? []) for (const id of blockTerminals(tab.root)) {
        const r = await hc(["get", m ? `${m}/${id}` : id, "--json"]).catch(() => null);
        let k = null;
        try { k = r?.code === 0 ? JSON.parse(r.stdout) : null; } catch {}
        terms[id] = k;
        const x = (extra[id] = {});
        if (k?.state === "live" && !k.foreground && k.pid) x.fgArgv = parseForeground(await this.onMachine(m, FOREGROUND_SCRIPT, [String(k.pid)]));
        if (agentOf(k, k?.foreground?.argv ?? x.fgArgv) === "claude" && k.pid) x.claudeSession = claudeSession(await this.onMachine(m, CLAUDE_SESSION_SCRIPT, [String(k.pid)]));
      }
      const names = Object.fromEntries(panes().filter((p) => p.name).map((p) => [localId(p.pane, m), p.name]));
      const rec = sleepRecord(w, ds, (b) => leafOf(b.content, terms[b.content?.terminal], extra[b.content?.terminal]), names, Date.now());
      // It may have started working while this looked.
      const late = busyAgents(agents(), w.id);
      if (late.length) return say(`${w.name} stays awake`, `${late[0].title || late[0].app}: started working. Sleep it once it's done.`, "warning");
      setShared(SLEEPING, [...sleepingList(shared(SLEEPING)), rec]);
      run("space.close", { id: w.id, confirmed: true });
      const lost = rec.tabs.flatMap((t) => leaves(t.tree)).filter((l) => l.note).map((l) => l.note);
      say(`${w.name} is asleep`, lost.length ? `${lost.join("; ")}: it comes back as a shell.` : "Click it under its machine in Spaces to wake it.", lost.length ? "warning" : "success");
    } catch (e) {
      say(`Couldn't put ${w.name} to sleep`, String(e?.message ?? e), "error");
    } finally {
      this.dozing.delete(w.id);
      cx.notify();
    }
  }

  // A woken space no longer sleeps.
  dropRecord(rec) {
    setShared(SLEEPING, sleepingList(shared(SLEEPING)).filter((r) => r.id !== rec.id));
  }

  // Builds the space again: its first tab with the space, the others as tabs, then each tab's splits,
  // pane names and sizes. A record goes only once its space is back.
  async wake(rec, cx) {
    if (this.waking.has(rec.id)) return;
    const m = rec.machine ?? null;
    if (m && !machines().some((x) => x.name === m && x.layout === "ready")) {
      notify({ title: `Can't wake ${rec.name} yet`, body: `${m} isn't connected.`, level: "warning" });
      return;
    }
    this.waking.add(rec.id);
    cx.notify();
    const until = async (find, ms = 8000) => {
      for (const end = Date.now() + ms; Date.now() < end; await cx.sleep(60)) {
        const v = find();
        if (v) return v;
      }
      throw new Error("Herdr didn't make it in time");
    };
    const terminal = (l) => ({ ...(l.folder ? { folder: l.folder } : {}), ...(l.argv ? { argv: l.argv } : {}) });
    try {
      const before = new Set(spaces().map((x) => x.id));
      const lead = leaves(rec.tabs[0].tree)[0];
      const own = lead.kind !== "mod";
      run("space.new", { ...(rec.named ? { name: rec.name } : {}), ...(m ? { machine: m } : { machine: "" }),
        ...(own ? terminal(lead) : {}), ...(own || !rec.folder ? {} : { folder: rec.folder }), ...(own && rec.tabs[0].named ? { tab: rec.tabs[0].name } : {}) });
      const sid = (await until(() => spaces().find((x) => !before.has(x.id) && (x.machine ?? null) === m))).id;
      const tabsOf = () => spaces().find((x) => x.id === sid)?.tabs ?? [];
      const first = (await until(() => tabsOf()[0])).id;
      const tabIds = own ? [first] : [];
      for (const tab of rec.tabs.slice(own ? 1 : 0)) {
        const known = new Set(tabsOf().map((x) => x.id));
        const l = leaves(tab.tree)[0];
        run("tab.new", { space: sid, focus: false, ...(tab.named ? { name: tab.name } : {}),
          ...(l.kind === "mod" ? { mod: l.mod, ...(l.props ? { props: l.props } : {}) } : terminal(l)) });
        tabIds.push((await until(() => tabsOf().find((x) => !known.has(x.id)))).id);
      }
      if (!own) run("tab.close", { id: first, confirmed: true });
      const firstPanes = [];
      for (const [i, tab] of rec.tabs.entries()) {
        const order = leaves(tab.tree);
        const pane = [await until(() => panes().find((p) => p.tab === tabIds[i])?.pane)];
        firstPanes[i] = pane[0];
        for (const st of splitSteps(tab.tree)) {
          const known = new Set(panes().filter((p) => p.tab === tabIds[i]).map((p) => p.pane));
          const l = order[st.leaf];
          if (l.kind === "mod") run("pane.split", { pane: pane[st.at], direction: st.dir, mod: l.mod, ...(l.props ? { props: l.props } : {}) });
          else {
            // pane.split takes no folder; terminal.open does, beside the focused pane.
            run("pane.focus", { pane: pane[st.at] });
            run("terminal.open", { place: st.dir, ...terminal(l) });
          }
          pane[st.leaf] = await until(() => panes().find((p) => p.tab === tabIds[i] && !known.has(p.pane))?.pane);
        }
        order.forEach((l, k) => { if (l.name && pane[k]) run("pane.rename", { pane: pane[k], name: l.name }); });
      }
      // The tab that was showing, its first pane focused, and the space back in its place in the list.
      const shownAt = Math.max(0, rec.tabs.findIndex((tab) => tab.active));
      run("tab.select", { id: tabIds[shownAt] });
      if (firstPanes[shownAt]) run("pane.focus", { pane: firstPanes[shownAt] });
      const count = spaces().length;
      if (Number.isInteger(rec.index) && rec.index >= 1) run("space.move", { id: sid, index: Math.min(rec.index, count) });
      // Sizes: the layout document, once the app has written the splits; equal sizes if it never fits.
      for (let n = 0; n < 20; n++) {
        const got = await this.layoutDoc("doc.get", {}, m);
        const fit = withWeights(got.value, sid, m, rec, tabIds);
        if (fit.skip) break;
        if (fit.value) {
          try { await this.layoutDoc("doc.set", { value: fit.value, version: got.version }, m); break; } catch (e) { if (String(e?.message) !== "conflict") break; }
        }
        await cx.sleep(250);
      }
      this.dropRecord(rec);
    } catch (e) {
      notify({ title: `Couldn't wake ${rec.name}`, body: `${String(e?.message ?? e)}. It stays asleep; what came back so far stays open.`, level: "error" });
    } finally {
      this.waking.delete(rec.id);
      cx.notify();
    }
  }

  // Under each machine: its sleeping spaces, dimmed with a moon, folded behind one line.
  sleepRows(m, t, collapsed) {
    const list = sleepingList(shared(SLEEPING)).filter((r) => (r.machine ?? null) === m);
    if (collapsed || !list.length) return [];
    const key = m ?? "";
    const folded = this.sleepFolded?.has(key);
    const head = h_flex().id(`asleep-${key || "local"}`).h(24).flex_none().px(8).gap(7).items_center().rounded(7)
      .text_size(11.5).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        if (folded) this.sleepFolded.delete(key); else this.sleepFolded.add(key);
        localStorage.setItem("sleep.folded", JSON.stringify([...this.sleepFolded]));
        cx.notify();
      })
      .child(svg("mods/spaces-plus/moon.svg").size(12).flex_none())
      .child(div().flex_1().child(`${list.length} asleep`))
      .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none());
    if (folded) return [head];
    return [head, ...list.map((r) => this.sleepRow(r, t))];
  }

  sleepRow(r, t) {
    const waking = this.waking?.has(r.id);
    const tip = [`Click to wake ${r.name}`, ...r.tabs.map((tab, i) => `${tab.named ? tab.name : `Tab ${i + 1}`}: ${leaves(tab.tree).map((l) => `${leafLabel(l)}${l.folder ? ` in ${tilde(l.folder)}` : ""}`).join(", ")}`)].join("\n");
    const wake = (cx) => { if (!waking) cx.spawn(async (cx) => this.wake(r, cx)); };
    return h_flex().id(`asleep-${r.id}`).h(34).flex_none().pl(8).pr(4).gap(7).items_center().rounded(7).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(tip)
      .on_click((_e, cx) => wake(cx))
      .child(svg(waking ? "mods/workspace-chrome/spinner.svg" : "mods/spaces-plus/moon.svg").size(12).flex_none().text_color(t.dim).when(waking, (el) => el.spin(900)))
      .child(v_flex().flex_1().min_w(0).opacity(waking ? 1 : 0.65)
        .child(div().min_w(0).truncate().text_size(12).child(waking ? `Waking ${r.name}…` : r.name))
        .child(div().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(sleepSummary(r))))
      // spaces-plus: an explicit Wake, the same as clicking the row.
      .when(!waking, (el) => el.child(h_flex().id(`wake-btn-${r.id}`).flex_none().h(22).px(7).gap(4).items_center().rounded(5)
        .border_1().border_color(t.border).bg(t.raised).text_size(11).text_color(t.foreground)
        .hover((s) => s.bg(t.hover).border_color(t.accent))
        .on_click((_e, cx) => { cx.stop_propagation(); wake(cx); })
        .child(svg("mods/spaces-plus/sun.svg").size(11).text_color(t.accent))
        .child("Wake")));
  }

  // The palette's Wake: every sleeping space, by machine; a click wakes it in the sidebar's copy.
  wakeDialog(t) {
    const list = sleepingList(shared(SLEEPING));
    const close = () => closeOverlay(props().overlay);
    const row = (r) => h_flex().id(`wake-${r.id}`).h(40).flex_none().px(10).gap(9).items_center().rounded(7)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click(() => { setShared(WAKE_NOW, { id: r.id, at: Date.now() }); close(); })
      .child(svg("mods/spaces-plus/moon.svg").size(14).flex_none().text_color(t.dim))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(13).text_color(t.foreground).child(r.name))
        .child(div().truncate().text_size(11).text_color(t.dim).child(`${r.machine ?? "This computer"} · ${sleepSummary(r)}`)));
    return v_flex().size_full().bg(t.popover).p(12).gap(8).text_color(t.foreground)
      .child(div().text_size(15).font_semibold().child("Wake a space"))
      .child(div().text_size(12).text_color(t.muted).child(list.length ? "Its tabs, splits and folders come back; agents resume their conversation." : "Nothing is asleep. Hover a space in the Spaces list and click its moon, or run Spaces: sleep this space."))
      .child(v_flex().flex_1().min_h(0).gap(2).overflow_y_scrollbar().children(list.map(row)));
  }
}
