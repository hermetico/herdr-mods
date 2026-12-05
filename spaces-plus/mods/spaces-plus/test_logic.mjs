// Self-check for spaces-plus' pure helpers (no window needed): node mods/spaces-plus/test_logic.mjs
import assert from "node:assert/strict";
import * as extras from "./extras.mjs";
import { machineOrder, moveMachine, assignPorts, changedCount, cpuPercent, macLoad, portsOf, spaceFolders, cpuTimes, duration, isWsl, memPercent, parseListeners, portUrl, prsByBranch, tabLabel, tilde } from "./extras.mjs";

assert.equal(tilde("/home/alex/code/x"), "~/code/x");
assert.equal(changedCount("# branch.head main\n1 .M N... a b\n? new.txt\nu UU x\n2 R. y\n# branch.ab +0 -0\n"), 4);
assert.equal(changedCount("# branch.head main\n"), 0);
assert.equal(duration(90 * 60000), "1h");

const ps = [{ tab: "t1", terminal: "t1n", title: "⠋ Open herdr-app session", program: { name: "Hermes", agent: true } }];
assert.equal(tabLabel({ id: "t1", index: 1, name: "1", named: false }, ps), "1 · Open herdr-app session");
assert.equal(tabLabel({ id: "t1", index: 1, name: "fix", named: true }, ps), "fix");
assert.equal(tabLabel({ id: "t2", index: 2, name: "2", named: false }, ps), "2");

// Ports: what PORTS_SCRIPT prints (ss on Linux; lsof on macOS prints the same shape).
const out = [
  "127.0.0.1:5173\t11\tnode\t/home/alex/code/web",
  "[::1]:5173\t11\tnode\t/home/alex/code/web",               // the same server on IPv6: once
  "*:8000\t12\tuvicorn\t/home/alex/code/api/.worktrees/fix",  // a worktree inside the checkout
  "0.0.0.0:3000\t13\tnode\t/home/alex/code/api/web",
  "100.64.0.2%tailscale0:9000\t14\tpython3\t/home/alex/code/api",
  "127.0.0.1:41234\t15\tnode\t/home/alex/code/web",            // ephemeral: left out
  "127.0.0.1:4096\t16\topencode\t/home/alex/code/web",         // an agent's own server: left out
  "127.0.0.1:2222\t17\tsshd-ish\t/home/alex",                  // under home only: no space
  "garbage",
].join("\n");
const listeners = parseListeners(out);
assert.equal(listeners.length, 6);
assert.deepEqual(listeners[4], { host: "100.64.0.2", port: 9000, pid: 14, name: "python3", cwd: "/home/alex/code/api" });
const ports = assignPorts(listeners, ["/home/alex/code/web", "/home/alex/code/api", "/home/alex/code/api/.worktrees/fix/", "/home/alex", null]);
assert.deepEqual(ports.get("/home/alex/code/web"), [{ host: "localhost", port: 5173, name: "node" }]);
assert.deepEqual(ports.get("/home/alex/code/api").map((p) => p.port), [3000, 9000]);   // web/ is inside api
assert.deepEqual(ports.get("/home/alex/code/api/.worktrees/fix").map((p) => p.port), [8000]); // the closest folder wins
assert.equal(ports.get("/home/alex"), undefined);
assert.equal(portUrl({ host: "localhost", port: 5173 }, null), "http://localhost:5173");
assert.equal(portUrl({ host: "localhost", port: 5173 }, "vps"), "http://vps:5173");
assert.equal(portUrl({ host: "100.64.0.2", port: 9000 }, "vps"), "http://100.64.0.2:9000");
// A WSL machine seen from a Windows app: its localhost is forwarded, its Herdr name resolves nowhere.
assert.equal(portUrl({ host: "localhost", port: 5173 }, "dev", true), "http://localhost:5173");
assert.equal(portUrl({ host: "172.20.1.5", port: 5173 }, "dev", true), "http://172.20.1.5:5173");
assert.equal(isWsl("6.6.87.2-microsoft-standard-WSL2\n"), true);
assert.equal(isWsl("4.4.0-19041-Microsoft\n"), true); // WSL1
assert.equal(isWsl("6.8.0-45-generic\n"), false);
assert.equal(isWsl(null), false);

// Pull requests: the newest per branch; closed-unmerged ones go.
const prs = prsByBranch(JSON.stringify([
  { number: 12, headRefName: "fix", state: "OPEN", isDraft: true, url: "https://github.com/o/r/pull/12" },
  { number: 9, headRefName: "fix", state: "MERGED", isDraft: false, url: "u9" },
  { number: 8, headRefName: "old", state: "CLOSED", isDraft: false, url: "u8" },
  { number: 7, headRefName: "done", state: "MERGED", isDraft: false, url: "u7" },
]));
assert.deepEqual(prs.get("fix"), { number: 12, state: "OPEN", draft: true, url: "https://github.com/o/r/pull/12", title: "", review: "" });
assert.equal(prs.get("old"), undefined);
assert.equal(prs.get("done").state, "MERGED");
assert.equal(prsByBranch("not json").size, 0);

// CI: failures beat stuck queues; no alert for normal running or passing checks.
assert.equal(typeof extras.ciStatus, "function");
{
  const now = Date.parse("2030-01-01T01:00:00Z");
  const card = extras.prCard({ number: 5, state: "OPEN", draft: false, review: "CHANGES_REQUESTED", checks: [
    { name: "lint", status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2030-01-01T00:00:00Z", completedAt: "2030-01-01T00:02:00Z" },
    { name: "test", status: "COMPLETED", conclusion: "FAILURE", startedAt: "2030-01-01T00:00:00Z", completedAt: "2030-01-01T00:04:00Z" },
    { name: "build", status: "IN_PROGRESS", startedAt: "2030-01-01T00:55:00Z" },
    { name: "deploy", status: "QUEUED", queuedSince: now - 6 * 60000 },
  ] }, now);
  assert.deepEqual(card.state, ["open", "ansi2"]);
  assert.deepEqual(card.review, ["changes requested", "ansi1"]);
  assert.equal(card.summary, "1 failed, 1 running, 1 queued, 1 passed");
  assert.deepEqual(card.rows.map((r) => [r.mark, r.name, r.right]), [["✗", "test", "failed · 4m"], ["●", "build", "running 5m"], ["○", "deploy", "queued 6m"], ["✓", "lint", "2m"]]);
  const many = extras.prCard({ state: "MERGED", checks: [{ name: "x", conclusion: "FAILURE" }, ...Array.from({ length: 10 }, (_, i) => ({ name: `ok${i}`, conclusion: "SUCCESS" }))] });
  assert.equal(many.rows.length, 8);
  assert.equal(many.more, 3);
  assert.equal(many.rows[0].name, "x");
}
assert.deepEqual(extras.ciStatus([{ name: "tests", status: "COMPLETED", conclusion: "FAILURE" }], 1), { tone: "error", text: "Failed: tests" });
const minute = 60000, now = Date.parse("2026-01-01T01:00:00Z");
const check = (status, time) => ({ name: "build", status, startedAt: time });
assert.equal(extras.ciStatus([check("IN_PROGRESS", "2026-01-01T00:00:00Z")], now), null);
assert.equal(extras.ciStatus([check("QUEUED", "2026-01-01T00:15:00Z")], now), null);
assert.deepEqual(extras.ciStatus([check("QUEUED", "2026-01-01T00:08:00Z")], now), { tone: "warning", text: "queued 52m" });
assert.deepEqual(extras.ciStatus([{ context: "lint", state: "ERROR" }, check("QUEUED", "2026-01-01T00:00:00Z")], now), { tone: "error", text: "Failed: lint" });
const queueJson = JSON.stringify([{ number: 42, headRefName: "work", state: "OPEN", statusCheckRollup: [{ name: "build", status: "QUEUED", startedAt: "0001-01-01T00:00:00Z", detailsUrl: "https://example.com/job/1" }] }]);
const firstQueue = prsByBranch(queueJson, new Map(), now);
assert.equal(extras.ciStatus(firstQueue.get("work").checks, now), null);
const stillQueued = prsByBranch(queueJson, firstQueue, now + 52 * minute);
assert.deepEqual(extras.ciStatus(stillQueued.get("work").checks, now + 52 * minute), { tone: "warning", text: "queued 52m" });
const changedRun = prsByBranch(queueJson.replace("job/1", "job/2"), stillQueued, now + 52 * minute);
assert.equal(extras.ciStatus(changedRun.get("work").checks, now + 52 * minute), null);
assert.equal(extras.ciStatus([{ status: "COMPLETED", conclusion: "SKIPPED" }, { status: "COMPLETED", conclusion: "SUCCESS" }], now), null);
assert.deepEqual(extras.ciStatus([{ name: "build", conclusion: "FAILURE" }, { context: "lint", state: "FAILURE" }], now), { tone: "error", text: "Failed: build, lint" });

// Disconnected state uses the first observed outage, and resets on reconnect.
assert.equal(typeof extras.offlineTimes, "function");
assert.deepEqual(extras.offlineTimes([{ name: "box", state: "unreachable" }], {}, now), { box: now });
assert.deepEqual(extras.offlineTimes([{ name: "box", state: "unreachable" }], { box: now }, now + minute), { box: now });
assert.deepEqual(extras.offlineTimes([{ name: "box", state: "connected" }], { box: now }, now + minute), {});
assert.deepEqual(extras.offlineTimes([], { box: now }, now + minute), {});

// Machine load.
const a = cpuTimes("cpu  100 0 100 700 100 0 0 0\n");
assert.equal(cpuPercent(a, cpuTimes("cpu  150 0 150 750 150 0 0 0\n")), 50);
assert.equal(cpuPercent(null, a), null);
assert.equal(memPercent("MemTotal: 1000 kB\nMemAvailable: 250 kB\n"), 75);
assert.equal(memPercent(null), null);
// macLoad: a made-up 8-core, 16 GiB Mac with 16 KiB pages.
const mac = "8\n17179869184\n200.5\nMach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:  1000.\nPages wired down:  65536.\nPages purgeable:  1024.\nAnonymous pages:  263168.\nPages occupied by compressor:  65536.\n";
assert.deepEqual(macLoad(mac), { cpu: 25, used: 16384 * (263168 - 1024 + 65536 + 65536), total: 17179869184 });
assert.equal(macLoad("8\n17179869184\n900\n" + mac.split("\n").slice(3).join("\n")).cpu, 100);
assert.equal(macLoad("garbage"), null);
assert.equal(macLoad(null), null);
// A space at home with a tab in a repo: the repo's server shows on it, once.
const homeSpace = spaceFolders("/home/alex", ["/home/alex", "/home/alex/acme/web", "/home/alex/acme/web"]);
assert.deepEqual(homeSpace, ["/home/alex", "/home/alex/acme/web"]);
// Keyed as main.js keeps it: [machine, folder].
const portMap = new Map([...assignPorts([
  { host: "localhost", port: 5173, pid: 1, name: "node", cwd: "/home/alex/acme/web" },
  { host: "localhost", port: 8000, pid: 2, name: "python3", cwd: "/home/alex/other" },
], homeSpace)].map(([f, list]) => [JSON.stringify([null, f]), list]));
assert.deepEqual(portsOf(portMap, null, homeSpace).map((p) => p.port), [5173]);
assert.deepEqual(portsOf(portMap, "devbox", homeSpace), []);
// Machine order: saved first, the rest after with this computer leading; a drag moves one.
assert.deepEqual(machineOrder(["", "devbox", "alpha"], null), ["", "alpha", "devbox"]);
assert.deepEqual(machineOrder(["", "devbox", "alpha"], ["devbox", "gone", ""]), ["devbox", "", "alpha"]);
assert.deepEqual(moveMachine(["", "alpha", "devbox"], "", "devbox"), ["alpha", "devbox", ""]);
assert.deepEqual(moveMachine(["", "alpha", "devbox"], "devbox", ""), ["devbox", "", "alpha"]);
assert.deepEqual(moveMachine(["", "alpha"], "alpha", "alpha"), ["", "alpha"]);

// Connection states on a machine's card.
{
  const now = 10_000_000, s = 1000, min = 60 * s;
  const { connection, nextLoginTry, SAFE_MACHINE } = extras;
  assert.equal(nextLoginTry(now - 20 * s, now), 100);
  assert.equal(nextLoginTry(now - 3 * min, now), 240);
  assert.equal(nextLoginTry(now - 10 * min, now), 420);
  assert.equal(nextLoginTry(now - 20 * min, now), 420);
  assert.equal(connection({ name: "box", state: "connected" }, null, null, "box", now), null);
  assert.equal(connection({ name: "box", state: "connected" }, null, { phase: "terminal" }, "box", now), null);
  assert.equal(connection({ name: "box", state: "connecting" }, now - 12 * s, null, "box", now).text, "reconnecting · 12 s");
  const blip = connection({ name: "box", state: "unreachable", why: "no answer within 20 s", since_ms: now - 30 * s }, null, null, "box", now);
  assert.deepEqual([blip.kind, blip.action], ["reconnecting", null]);
  const down = connection({ name: "box", state: "unreachable", why: "cannot reach box: ssh: connect to host box port 22: Operation timed out", since_ms: now - 4 * min }, null, null, "box", now);
  assert.deepEqual([down.kind, down.text, down.action], ["unreachable", "not reachable · 4m", "retry"]);
  assert.equal(connection({ name: "box", state: "unreachable", why: "Connection refused", since_ms: now - 4 * min }, null, null, "box", now).text, "connection refused · 4m");
  const login = connection({ name: "box", state: "needs_login", since_ms: now - 9 * min }, null, null, "box", now, now - 20 * s);
  assert.deepEqual([login.kind, login.text, login.action], ["login", "needs a login · next try 1:40", "login"]);
  assert.deepEqual(connection({ name: "box", state: "needs_login" }, now, { phase: "waiting" }, "box", now).action, "cancel");
  assert.deepEqual(connection({ name: "box", state: "needs_login" }, now, { phase: "typing" }, "box", now).action, "terminal");
  assert.equal(connection({ name: "box", state: "needs_update" }, now, null, "box", now).text, "needs update");
  assert.ok(SAFE_MACHINE.test("acme-gpu") && !SAFE_MACHINE.test("box; rm -rf ~"));
}

// What login.exp's exit code and output mean.
{
  const { loginOutcome, connection } = extras;
  assert.deepEqual(loginOutcome(0, "spawn hc machine login box\nlogged in to box: connected"), { kind: "ok" });
  assert.deepEqual(loginOutcome(0, "logged in to box: unreachable"), { kind: "ok" }); // logged in; the card reads the line's state itself
  assert.deepEqual(loginOutcome(90, "can't reach 100.64.0.9 port 22"), { kind: "network", why: "can't reach 100.64.0.9 port 22" });
  assert.deepEqual(loginOutcome(91, "anything"), { kind: "denied" });
  assert.deepEqual(loginOutcome(92, "anything"), { kind: "typing" });
  assert.deepEqual(loginOutcome(93, ""), { kind: "unanswered" });
  // 94: hc's own failure, read from its output.
  assert.deepEqual(loginOutcome(94, "spawn hc machine login box\nssh: Could not resolve hostname box: nodename nor servname provided, or not known\nerror: logging in to box failed\nhint: ssh said why, above"),
    { kind: "network", why: "Could not resolve hostname box: nodename nor servname provided, or not known" });
  assert.equal(loginOutcome(94, "alex@box's password: \nPermission denied (publickey,password).").kind, "typing");
  assert.deepEqual(loginOutcome(94, "# To authenticate, visit: https://login.tailscale.com/a/abc"), { kind: "tailscale", url: "https://login.tailscale.com/a/abc" });
  assert.deepEqual(loginOutcome(95, "spawn hc machine login box\n# Tailscale SSH requires an additional check.\n# To authenticate, visit: https://login.tailscale.com/a/abc\n\nhttps://login.tailscale.com/a/abc"), { kind: "tailscale", url: "https://login.tailscale.com/a/abc" });
  assert.deepEqual(loginOutcome(95, "nothing useful"), { kind: "typing" });
  assert.deepEqual(loginOutcome(96, "no SSH agent at /home/alex/.1password/agent.sock"), { kind: "agent", onePassword: true });
  assert.deepEqual(loginOutcome(96, "no SSH agent at /tmp/ssh-x/agent.1"), { kind: "agent", onePassword: false });
  const ts = connection({ name: "box", state: "unreachable" }, null, { phase: "tailscale", url: "https://login.tailscale.com/a/abc" }, "box");
  assert.equal(ts.text, "Tailscale needs login"); assert.equal(ts.action, "link");
  assert.equal(connection({ name: "box", state: "needs_login" }, null, { phase: "agent", onePassword: true }, "box").text, "1Password not running");
  assert.equal(connection({ name: "box", state: "needs_login" }, null, { phase: "agent", onePassword: false }, "box").action, "login");
  // A banner naming 1Password or a URL is not a prompt.
  assert.equal(loginOutcome(94, "Welcome! Keys live in 1Password, see https://wiki.example.com\nerror: logging in to box failed").kind, "network");
  // hc's own exit codes 3, 4 and 5 are failures, not the script's results.
  assert.equal(loginOutcome(5, "error: the core is unavailable").kind, "network");
  const failed = connection({ name: "box", state: "unreachable", since_ms: 10_000_000 - 3 * 60000 }, null, { phase: "failed", why: "can't reach box port 22" }, "box", 10_000_000);
  assert.deepEqual([failed.kind, failed.text, failed.action], ["unreachable", "still not reachable · 3m", "retry"]);
  const unanswered = connection({ name: "box", state: "needs_login" }, null, { phase: "unanswered" }, "box");
  assert.deepEqual([unanswered.text, unanswered.action], ["login not answered", "login"]);
  assert.equal(connection({ name: "box", state: "needs_login" }, null, { phase: "terminal" }, "box").action, "close");
  assert.ok(!extras.SAFE_MACHINE.test("-h") && !extras.SAFE_MACHINE.test("-oProxyCommand=x"));
}

// A machine that answered too slowly, often its SSH agent still asking.
{
  const now = 10_000_000;
  const slow = extras.connection({ name: "box", state: "unreachable", why: "cannot reach box: no answer within 20 s", since_ms: now - 3 * 60000 }, null, null, "box", now);
  assert.deepEqual([slow.text, slow.action], ["no answer · 3m", "retry"]);
  assert.match(slow.tooltip, /1Password/);
}

// A Deny in the SSH agent is a refusal, not something to type.
{
  const out = 'sign_and_send_pubkey: signing failed for RSA "/home/alex/.ssh/key" from agent: agent refused operation\nalex@10.0.0.2\'s password: ';
  assert.deepEqual(extras.loginOutcome(91, out), { kind: "denied" });
  assert.deepEqual(extras.loginOutcome(94, out), { kind: "denied" });
  const denied = extras.connection({ name: "box", state: "needs_login" }, null, { phase: "denied" }, "box");
  assert.deepEqual([denied.kind, denied.text, denied.action], ["login", "login refused", "login"]);
}

{
  const { localLink, sshHost } = extras;
  assert.deepEqual(localLink("http://localhost:5173/"), { port: 5173, url: "http://localhost:5173/" });
  assert.deepEqual(localLink("http://127.0.0.1:8000/docs?x=1", "100.64.0.9"), { port: 8000, url: "http://100.64.0.9:8000/docs?x=1" });
  assert.deepEqual(localLink("HTTP://0.0.0.0:3000", "acme-box"), { port: 3000, url: "http://acme-box:3000" });
  assert.deepEqual(localLink("http://[::1]:9000/", "fd7a::1"), { port: 9000, url: "http://[fd7a::1]:9000/" });
  assert.equal(localLink("http://localhost/"), null);
  assert.equal(localLink("http://localhost:99999/"), null);
  assert.equal(localLink("http://localhost:80@evil.example/"), null);
  assert.equal(localLink("https://example.com:443/"), null);
  assert.equal(sshHost("user alex\nhostname 100.64.0.9\nport 22"), "100.64.0.9");
  assert.equal(sshHost(""), null);
}
// Sleep and Wake.
{
  const S = await import("./sleep.mjs");
  const claudeTerm = { pid: 10, cwd: "/home/alex", status: { app: "claude-code", state: "idle" }, labels: {},
    foreground: { argv: ["claude"], cwd: "/home/alex/code/web", pid: 11 } };
  // Claude: the session from its own record when nothing else says it.
  assert.equal(S.claudeSession(`${JSON.stringify({ pid: 11, sessionId: "0b1c2d3e-aaaa" })}\n----\n${JSON.stringify({ pid: 12, sessionId: "ffff-1234" })}\n----\n`), "0b1c2d3e-aaaa");
  assert.equal(S.claudeSession(`${JSON.stringify({ pid: 11, sessionId: "x; rm" })}\n----\n${JSON.stringify({ pid: 12, sessionId: "ffff-1234" })}\n----\n`), "ffff-1234");
  assert.equal(S.claudeSession("not json"), null);
  assert.equal(S.claudeSession(""), null);
  // Herdr's wrapper around a started agent or command is looked through.
  const wrapped = ["/opt/homebrew/bin/fish", "-lic", "command $argv[2..]; exec $argv[1] -li", "/opt/homebrew/bin/fish", "claude", "say hi"];
  assert.deepEqual(S.unwrap(wrapped), ["claude", "say hi"]);
  assert.deepEqual(S.unwrap(["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", "btop"]), ["btop"]);
  assert.deepEqual(S.unwrap(["sh", "-c", 'echo hi', "sh", "x"]), ["sh", "-c", "echo hi", "sh", "x"]);
  const viaWrapper = { pid: 10, status: { app: "claude-code" }, labels: {}, foreground: { argv: wrapped, cwd: "/home/alex/code", pid: 10 } };
  assert.equal(S.leafOf({ terminal: "t1" }, viaWrapper, { claudeSession: "0b1c2d3e-aaaa" }).kind, "agent");
  assert.deepEqual(S.leafOf({ terminal: "t1" }, { pid: 10, foreground: { argv: ["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", "btop"], cwd: "/home/alex" } }), { kind: "command", argv: ["btop"], folder: "/home/alex" });
  assert.deepEqual(S.leafOf({ terminal: "t1" }, claudeTerm, { claudeSession: "0b1c2d3e-aaaa" }),
    { kind: "agent", app: "claude", session: "0b1c2d3e-aaaa", argv: ["claude", "--resume", "0b1c2d3e-aaaa"], folder: "/home/alex/code/web" });
  // The label wins, then the record, then the id it was started with.
  const labelled = { ...claudeTerm, labels: { "agent.app": "claude", "agent.session": "label-1234" } };
  assert.equal(S.leafOf({ terminal: "t1" }, labelled, { claudeSession: "file-1234" }).session, "label-1234");
  const resumed = { ...claudeTerm, foreground: { ...claudeTerm.foreground, argv: ["claude", "--resume", "argv-1234"] } };
  assert.equal(S.leafOf({ terminal: "t1" }, resumed).session, "argv-1234");
  // An agent without any id comes back as a shell in its folder, saying why.
  assert.deepEqual(S.leafOf({ terminal: "t1" }, claudeTerm), { kind: "shell", folder: "/home/alex/code/web", note: "Claude had no session id to resume" });
  // Codex from its argv; a label of another agent doesn't count.
  const codex = { pid: 1, status: { app: "codex" }, labels: { "agent.app": "pi", "agent.session": "pi-123456" }, foreground: { argv: ["codex", "resume", "cx-123456"], cwd: "/home/alex" } };
  assert.deepEqual(S.leafOf({ terminal: "t2" }, codex).argv, ["codex", "resume", "cx-123456"]);
  // A monitor runs again; a plain shell stays a shell; an agent that quit leaves a shell.
  const btop = { pid: 1, cwd: "/home/alex", foreground: { argv: ["watch", "-n", "1", "nvidia-smi"], cwd: "/home/alex/gpu" } };
  assert.deepEqual(S.leafOf({ terminal: "t3" }, btop), { kind: "command", argv: ["watch", "-n", "1", "nvidia-smi"], folder: "/home/alex/gpu" });
  assert.deepEqual(S.leafOf({ terminal: "t4" }, { pid: 1, cwd: "/home/alex", foreground: { argv: ["/usr/bin/fish", "-l"], cwd: "/home/alex/x" } }), { kind: "shell", folder: "/home/alex/x" });
  assert.equal(S.leafOf({ terminal: "t5" }, { ...claudeTerm, foreground: { argv: ["-zsh"], cwd: "/home/alex" } }).kind, "shell");
  // Herdr couldn't read the foreground: the script's answer fills in.
  assert.deepEqual(S.leafOf({ terminal: "t6" }, { pid: 1, cwd: "/home/alex" }, { fgArgv: S.parseForeground("top\n") }), { kind: "command", argv: ["top"], folder: "/home/alex" });
  assert.deepEqual(S.parseForeground("watch\n-n\n1\nnvidia-smi\n"), ["watch", "-n", "1", "nvidia-smi"]);
  assert.deepEqual(S.parseForeground("watch -n 1 nvidia-smi"), ["watch", "-n", "1", "nvidia-smi"]);
  assert.equal(S.parseForeground(""), null);
  assert.deepEqual(S.leafOf({ terminal: "t7" }, { pid: 1, cwd: "/home/alex" }, { fgArgv: S.parseForeground("/usr/bin/fish -l\n") }), { kind: "shell", folder: "/home/alex" });
  assert.deepEqual(S.leafOf({ mod: "git-graph", props: { folder: "/home/alex/code" } }, null), { kind: "mod", mod: "git-graph", props: { folder: "/home/alex/code" } });

  // A layout document's tab: A | (B over C over D) | E, sizes kept.
  const doc = { spaces: [
    { id: "sp-other", folder: "", name: "", tabs: [] },
    { id: "sp1", folder: "/home/alex/code", name: "web", tabs: [
      { id: "tb1", name: "work", root: { id: "tb1", type: "row", children: [
        { id: "pA", type: "block", content: { terminal: "t1" }, size: { weight: 0.5 } },
        { id: "s1", type: "column", size: { weight: 0.3 }, children: [
          { id: "pB", type: "block", content: { terminal: "t2" } },
          { id: "pC", type: "block", content: { mod: "git-graph", props: { folder: "/home/alex/code" } } },
          { id: "pD", type: "block", content: { terminal: "t3" } }] },
        { id: "pE", type: "block", content: { terminal: "t4" }, size: { weight: 0.2 } }] } },
      { id: "tb2", name: "", root: { id: "tb2", type: "row", children: [{ id: "pF", type: "block", content: { terminal: "t5" } }] } }] }] };
  const ds = S.docSpace(doc, "vps/sp1", "vps");
  assert.equal(ds.name, "web");
  assert.deepEqual(S.blockTerminals(ds.tabs[0].root), ["t1", "t2", "t3", "t4"]);
  const space = { id: "vps/sp1", index: 4, machine: "vps", name: "web", named: true, folder: "/home/alex/code",
    tabs: [{ id: "vps/tb1", name: "work", named: true, active: false }, { id: "vps/tb2", name: "2", named: false, active: true }] };
  const leafAt = (b) => (b.content.mod ? S.leafOf(b.content, null) : { kind: "shell", folder: `/home/alex/${b.content.terminal}` });
  const rec = S.sleepRecord(space, ds, leafAt, { pE: "logs" }, 1000);
  assert.equal(rec.id, "vps/sp1@1000");
  assert.deepEqual([rec.machine, rec.name, rec.named, rec.folder], ["vps", "web", true, "/home/alex/code"]);
  assert.deepEqual(rec.tabs.map((t) => [t.name, t.named, t.active]), [["work", true, false], ["", false, true]]);
  assert.equal(rec.index, 4);
  const tree = rec.tabs[0].tree;
  assert.deepEqual(S.leaves(tree).map(S.leafLabel), ["shell", "shell", "git-graph", "shell", "shell"]);
  assert.equal(S.leaves(tree)[4].name, "logs");
  assert.deepEqual([tree.split, tree.children[1].split, tree.children[1].weight, tree.children[2].weight], ["right", "down", 0.3, 0.2]);
  // Build order: A|B, B|E, then B over C, C over D.
  assert.deepEqual(S.splitSteps(tree), [
    { at: 0, dir: "right", leaf: 1 }, { at: 1, dir: "right", leaf: 4 },
    { at: 1, dir: "down", leaf: 2 }, { at: 2, dir: "down", leaf: 3 }]);
  assert.deepEqual(S.splitSteps(rec.tabs[1].tree), []);
  assert.equal(S.sleepSummary(rec), "2 tabs · shell, git-graph");

  // Wake: the new space's tabs get the saved sizes once they have the saved shape.
  const fresh = JSON.parse(JSON.stringify(doc));
  const woken = fresh.spaces[1];
  woken.id = "sp9";
  woken.tabs[0].id = "tb8";
  woken.tabs[1].id = "tb9";
  for (const n of [woken.tabs[0].root.children[0], woken.tabs[0].root.children[1], woken.tabs[0].root.children[2]]) n.size = { weight: 1 / 3 };
  const out = S.withWeights(fresh, "vps/sp9", "vps", rec, ["vps/tb8", "vps/tb9"]);
  const kids = out.value.spaces[1].tabs[0].root.children;
  assert.deepEqual(kids.map((k) => k.size.weight), [0.5, 0.3, 0.2]);
  assert.equal(out.value.spaces[0], fresh.spaces[0]);
  assert.deepEqual(S.withWeights(out.value, "vps/sp9", "vps", rec, ["vps/tb8", "vps/tb9"]), { skip: true });
  woken.tabs[0].root.children.pop();
  assert.deepEqual(S.withWeights(fresh, "vps/sp9", "vps", rec, ["vps/tb8", "vps/tb9"]), { wait: true });
  assert.deepEqual(S.withWeights(fresh, "vps/sp9", "vps", rec, ["vps/tb8", "vps/tb7"]), { wait: true });
  assert.deepEqual(S.withWeights(fresh, "sp-gone", null, rec, []), { skip: true });

  assert.deepEqual(S.busyAgents([{ space: "a", status: "working" }, { space: "a", status: "idle" }, { space: "b", status: "blocked" }, { space: "a", status: "blocked" }], "a").map((a) => a.status), ["working", "blocked"]);
  assert.deepEqual(S.sleepingList([rec, null, { id: 3 }, { id: "x", tabs: [] }]), [rec]);
  assert.equal(S.sleepingList("nope").length, 0);
  assert.equal(JSON.parse(S.docRequest("doc.get", {}, "vps")).params.on, "vps");
  assert.equal(JSON.parse(S.docRequest("doc.get", {}, null)).params.on, undefined);
  assert.deepEqual(S.docAnswer('{"id":1,"jsonrpc":"2.0","result":{"version":3}}\n'), { version: 3 });
  assert.throws(() => S.docAnswer('{"id":1,"error":{"code":-32000,"message":"conflict","data":{"kind":"conflict"}}}'), /conflict/);
  assert.equal(S.isShell("/opt/homebrew/bin/fish"), true);
  assert.equal(S.isShell("btop"), false);
  assert.equal(S.resumeArgv("__proto__", "abcd1234"), null);
}
console.log("ok");
