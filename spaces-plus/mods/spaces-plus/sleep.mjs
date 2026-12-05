// spaces-plus: Sleep and Wake. Sleep writes down what a space holds, then closes it, so its
// programs end and cost nothing; Wake builds it again. Pure, with no herdr imports, so
// `node test_logic.mjs` loads it.
//
// A sleeping space is a record kept in shared state under SLEEPING:
//   { id, machine, name, named, folder, index, slept_at, tabs: [{ name, named, active, tree }] }
// `tree` follows the machine's own layout document: a split is { split: "right" | "down", weight,
// children }, a pane is a leaf { kind, folder, argv?, app?, session?, mod?, props?, name?, weight }.
// Leaf kinds: "agent" resumes its session, "command" runs again what was in front of the shell,
// "shell" is a plain shell in its folder, "mod" is a mod pane with its props.

export const SLEEPING = "spaces-plus.sleeping";
export const WAKE_NOW = "spaces-plus.wake-now";

const RESUME = {
  claude: (id) => ["claude", "--resume", id],
  codex: (id) => ["codex", "resume", id],
  pi: (id) => ["pi", "--session", id],
  pig: (id) => ["pig", "--session", id],
  opencode: (id) => ["opencode", "--session", id],
  hermes: (id) => ["hermes", "--resume", id],
};
// The flags each agent takes a session id after, newest spelling first.
const SESSION_FLAGS = {
  claude: ["--resume", "-r", "--session-id"],
  codex: ["resume"],
  pi: ["--session"],
  pig: ["--session"],
  opencode: ["--session", "-s"],
  hermes: ["--resume"],
};
const NAMES = { claude: "Claude", codex: "Codex", pi: "Pi", pig: "PiG", opencode: "OpenCode", hermes: "Hermes" };

/** The known agent an app name or program path means, such as `claude-code` or `/usr/bin/codex`, or null.
 *  The same rule as agents-ids, copied so this mod stands alone. */
export function agentKey(app) {
  const key = (typeof app === "string" ? app : "").toLowerCase().replace(/^.*\//, "").replace(/-code$/, "");
  return Object.hasOwn(RESUME, key) ? key : null;
}

/** The command that resumes a session, or null for an unknown agent or an id that isn't plain
 *  letters, digits, `-`, `_` and `.`: ids come from labels and files any program can write. */
export function resumeArgv(app, id) {
  const key = agentKey(app);
  return key && /^[\w.-]{4,128}$/.test(id ?? "") ? RESUME[key](id) : null;
}

/** The session id an agent was started with, such as `claude --resume <id>`, or null. */
export function sessionFromArgv(key, argv) {
  if (!Object.hasOwn(SESSION_FLAGS, key) || !Array.isArray(argv)) return null;
  for (let i = argv.length - 2; i >= 0; i--) if (SESSION_FLAGS[key].includes(argv[i]) && resumeArgv(key, argv[i + 1])) return argv[i + 1];
  return null;
}

/** The session id in Claude Code's own record of a running process, `~/.claude/sessions/<pid>.json`,
 *  from CLAUDE_SESSION_SCRIPT's output: the first record with a usable id, or null. */
export function claudeSession(out) {
  for (const part of String(out ?? "").split(/^----$/m)) {
    try {
      const d = JSON.parse(part);
      if (d && resumeArgv("claude", d.sessionId)) return d.sessionId;
    } catch {}
  }
  return null;
}

/** Prints Claude Code's records for the processes under the terminal's shell, `$1`, nearest first,
 *  each followed by a `----` line. Claude runs below Herdr's wrapper shell, so its own process id
 *  isn't the one Herdr reports. A constant script, run with `sh -c` on the space's machine. */
export const CLAUDE_SESSION_SCRIPT = `
ps -A -o pid=,ppid= 2>/dev/null | awk -v root="$1" '
  { up[$1] = $2 }
  END { for (k in up) { d = 0; x = k; while (x != root && (x in up) && x > 1 && d < 64) { x = up[x]; d++ } if (x == root) print d, k } }' |
  sort -n | while read -r _ pid; do
    f="$HOME/.claude/sessions/$pid.json"
    [ -r "$f" ] && { cat "$f"; printf '\\n----\\n'; }
  done
exit 0
`;

/** Prints what runs in front of the terminal whose process id is `$1`, when Herdr can't say, such as
 *  for macOS's setuid `top`: the foreground process group's leader on its tty, which may be `$1`
 *  itself when Herdr started the program. One argument per line from /proc on Linux, else the
 *  command line as one line; a shell in front prints the shell. A constant script, run with `sh -c`
 *  on the space's machine. */
export const FOREGROUND_SCRIPT = `
tty=$(ps -o tty= -p "$1" 2>/dev/null | tr -d ' ')
case "$tty" in ""|"?"|"??") exit 0 ;; esac
fg=$(ps -t "$tty" -o pid=,tpgid= 2>/dev/null | awk '$1 == $2 { print $1; exit }')
[ -n "$fg" ] || exit 0
if [ -r "/proc/$fg/cmdline" ]; then tr '\\0' '\\n' < "/proc/$fg/cmdline"; else ps -o command= -p "$fg"; fi
`;

/** FOREGROUND_SCRIPT's output as an argv, or null when nothing else was in front. */
export function parseForeground(out) {
  const lines = String(out ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  return lines.length > 1 ? lines : lines[0].split(/\s+/);
}

const SHELLS = new Set(["sh", "bash", "zsh", "fish", "dash", "ksh", "mksh", "tcsh", "csh", "nu", "pwsh", "powershell", "xonsh", "elvish", "login"]);
/** Whether a program path is a shell. A login shell's `-zsh` counts too. */
export const isShell = (program) => SHELLS.has(String(program ?? "").replace(/^.*\//, "").replace(/^-/, "").replace(/\.exe$/i, ""));

const words = (argv) => Array.isArray(argv) && argv.length && argv.every((a) => typeof a === "string") ? unwrap(argv.slice(0, 64)) : null;

/** The program inside Herdr's own wrapper: an `argv` given to a new tab or split runs as
 *  `<shell> -lic '<run it, then exec the shell>' <shell> <argv...>`, or `sh -c ... sh <argv...>`,
 *  and Herdr reports the wrapper as the foreground while it runs. */
export function unwrap(argv) {
  const wrapped = argv.length > 4 && isShell(argv[0]) && (argv[1] === "-lic" || argv[1] === "-c") && /\bexec\b/.test(argv[2]) && isShell(argv[3]);
  return wrapped ? argv.slice(4) : argv;
}

/** The agent a terminal runs now, or null: its live status report, the program in front of its
 *  shell, or its `agent.app` label. A label outlives its agent, so it comes last. */
export function agentOf(term, fgArgv) {
  if (!term) return null;
  const fg = words(fgArgv);
  if (fg && isShell(fg[0])) return null;
  return agentKey(term.status?.app) ?? (fg ? agentKey(fg[0]) : null) ?? agentKey(term.labels?.["agent.app"]);
}

/** What a pane becomes on Wake. `content`: the layout block's content, `{terminal}` or `{mod, props}`;
 *  `term`: `hc get --json` of its terminal; `x`: { fgArgv, claudeSession } read on the machine when
 *  Herdr's own `foreground` isn't enough. */
export function leafOf(content, term, x = {}) {
  if (content?.mod) return { kind: "mod", mod: content.mod, props: content.props ?? null };
  const fg = term?.foreground ?? null;
  const fgArgv = words(fg?.argv) ?? words(x.fgArgv);
  const folder = fg?.cwd ?? term?.cwd ?? null;
  const key = agentOf(term, fgArgv);
  if (key) {
    const label = term?.labels?.["agent.session"];
    const labelled = agentKey(term?.labels?.["agent.app"]) === key && resumeArgv(key, label) ? label : null;
    const session = labelled ?? (key === "claude" ? x.claudeSession ?? null : null) ?? sessionFromArgv(key, fgArgv);
    const argv = resumeArgv(key, session);
    if (argv) return { kind: "agent", app: key, session, argv, folder };
    return { kind: "shell", folder, note: `${NAMES[key]} had no session id to resume` };
  }
  if (!fgArgv || isShell(fgArgv[0])) return { kind: "shell", folder };
  return { kind: "command", argv: fgArgv, folder };
}

/** The tab's layout tree as a record tree. `leafAt(block)` gives a leaf for each pane. */
export function captureTree(node, leafAt) {
  const weight = typeof node?.size?.weight === "number" ? node.size.weight : null;
  if (node?.type === "block") return { ...leafAt(node), weight };
  return { split: node?.type === "column" ? "down" : "right", weight, children: (node?.children ?? []).map((c) => captureTree(c, leafAt)) };
}

/** The panes of a record tree, left to right and top to bottom. */
export const leaves = (tree) => (tree?.children ? tree.children.flatMap(leaves) : tree ? [tree] : []);

/** The terminals of a layout tree, in the same order. */
export const blockTerminals = (node) => (node?.type === "block" ? (node.content?.terminal ? [node.content.terminal] : []) : (node?.children ?? []).flatMap(blockTerminals));

/** The splits that build a tree from its first pane, as leaf numbers in `leaves` order: split leaf
 *  `at` toward `dir` to make leaf `leaf`. Siblings come first, then each child's own splits: a pane
 *  holds the room of every later sibling until they are split off it, and Herdr puts a split in the
 *  same direction beside its pane in the same row or column. */
export function splitSteps(tree) {
  const order = leaves(tree);
  const at = new Map(order.map((l, i) => [l, i]));
  const first = (n) => at.get(leaves(n)[0]);
  const steps = [];
  const walk = (n) => {
    if (!n?.children) return;
    for (let i = 1; i < n.children.length; i++) steps.push({ at: first(n.children[i - 1]), dir: n.split, leaf: first(n.children[i]) });
    n.children.forEach(walk);
  };
  walk(tree);
  return steps;
}

/** A space's local id: remote ids carry a `machine/` prefix that the machine's own document omits. */
export const localId = (id, machine) => (machine && String(id).startsWith(`${machine}/`) ? String(id).slice(machine.length + 1) : String(id));

/** The space in a machine's layout document, or null. */
export const docSpace = (doc, spaceId, machine) => (doc?.spaces ?? []).find((s) => s.id === localId(spaceId, machine)) ?? null;

/** The record of a space going to sleep. `space`: spaces()'s entry; `ds`: the document's; `leafAt`
 *  gives each block's leaf; `names`: layout pane id -> the name someone gave it. */
export function sleepRecord(space, ds, leafAt, names, now) {
  const info = new Map((space.tabs ?? []).map((t) => [localId(t.id, space.machine), t]));
  const tabs = (ds.tabs ?? []).map((tab) => {
    const named = info.get(tab.id)?.named ?? Boolean(tab.name);
    const tree = captureTree(tab.root, (block) => {
      const leaf = leafAt(block);
      return names[block.id] ? { ...leaf, name: names[block.id] } : leaf;
    });
    return { name: named ? (info.get(tab.id)?.name ?? tab.name) : "", named, active: Boolean(info.get(tab.id)?.active), tree };
  });
  return { id: `${space.id}@${now}`, machine: space.machine ?? null, name: space.name, named: Boolean(space.named), folder: ds.folder || space.folder || "", index: space.index ?? null, slept_at: now, tabs };
}

/** Agents in the space that Sleep would cut off: working, or waiting for an answer. */
export const busyAgents = (agentList, spaceId) => agentList.filter((a) => a.space === spaceId && (a.status === "working" || a.status === "blocked"));

/** "Claude, btop, shell" for a sleeping row's second line and tooltip. */
export function leafLabel(l) {
  if (l.kind === "agent") return NAMES[l.app] ?? l.app;
  if (l.kind === "command") return l.argv.map((a) => a.replace(/^.*\//, "")).join(" ").slice(0, 40);
  if (l.kind === "mod") return l.mod;
  return "shell";
}
export function sleepSummary(rec) {
  const all = rec.tabs.flatMap((t) => leaves(t.tree));
  const seen = [...new Set(all.map(leafLabel))];
  const tabs = rec.tabs.length > 1 ? `${rec.tabs.length} tabs · ` : "";
  return tabs + (seen.length > 3 ? `${seen.slice(0, 3).join(", ")} +${seen.length - 3}` : seen.join(", "));
}

/** The sleeping records, keeping only well-formed ones: shared state may hold anything. */
export const sleepingList = (value) => (Array.isArray(value) ? value.filter((r) => r && typeof r.id === "string" && Array.isArray(r.tabs) && r.tabs.length) : []);

/** The layout document with the woken space's split sizes set from the record, as `{ value }`;
 *  `{ wait: true }` while its tabs don't have the record's shape yet, since the app writes splits a
 *  moment later; `{ skip: true }` when there is nothing to set or the space is gone. */
export function withWeights(doc, spaceId, machine, rec, tabIds) {
  const ds = docSpace(doc, spaceId, machine);
  if (!ds) return { skip: true };
  let changed = false;
  const fit = (node, saved, root) => {
    if (saved.children) {
      if (node?.type !== (saved.split === "down" ? "column" : "row") || node.children?.length !== saved.children.length) return null;
      const kids = node.children.map((c, i) => fit(c, saved.children[i], false));
      if (kids.some((k) => !k)) return null;
      const out = { ...node, children: kids };
      return root ? out : weigh(out, saved);
    }
    return node?.type === "block" ? weigh({ ...node }, saved) : null;
  };
  const weigh = (node, saved) => {
    if (typeof saved.weight !== "number" || node.size?.weight === saved.weight) return node;
    changed = true;
    return { ...node, size: { weight: saved.weight } };
  };
  const tabs = [];
  for (const tab of ds.tabs ?? []) {
    const i = tabIds.findIndex((id) => localId(id, machine) === tab.id);
    if (i < 0) { tabs.push(tab); continue; }
    const root = fit(tab.root, rec.tabs[i].tree, true);
    if (!root) return { wait: true };
    tabs.push({ ...tab, root });
  }
  if (tabIds.some((id) => !(ds.tabs ?? []).some((t) => t.id === localId(id, machine)))) return { wait: true };
  if (!changed) return { skip: true };
  return { value: { ...doc, spaces: doc.spaces.map((s) => (s === ds ? { ...ds, tabs } : s)) } };
}

/** The JSON-RPC line `hc connect` reads for the layout document: `on` names another machine. */
export const docRequest = (method, params, machine) => JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { name: "herdr-app", ...params, ...(machine ? { on: machine } : {}) } });
/** Sends `$1` to herdr-core and prints its answer. A constant script; the request is an argument. */
export const DOC_SCRIPT = `printf '%s\\n' "$1" | hc connect`;
/** `hc connect`'s answer: its result, or throws with the error's kind. */
export function docAnswer(out) {
  const line = String(out ?? "").split("\n").find((l) => l.trim());
  const d = line ? JSON.parse(line) : null;
  if (d?.result) return d.result;
  throw new Error(d?.error?.data?.kind ?? d?.error?.message ?? "no answer from herdr-core");
}
