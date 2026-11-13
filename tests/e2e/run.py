#!/usr/bin/env python3
"""End-to-end run of Crew with real Claude sessions.

Starts a manager session (claude -p, stream-json, stdin held open) with this repo loaded as a plugin, creates a crew of
three tiny services (tests/e2e/fixtures), and drives the scenarios below. Everything happens in a fresh folder under
the system's temp folder (crew-e2e/<time>), or --base. Costs real tokens: members run on --member-model (default haiku), the manager on --manager-model.

  python3 -I tests/e2e/run.py [--steps init,hire,feature,peer,joined,direct,isolation,status] [--manager-model sonnet]
                              [--member-model haiku] [--keep] [--base <folder>]

Exit code 0 when every step that ran passed.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FIXTURES = os.path.join(REPO, "tests", "e2e", "fixtures")
SERVICES = ["catalog", "orders", "payments"]
PRODUCT = "crewtest"


def clean_env():
    """The environment a real terminal gives claude: nothing inherited from the session that runs this script."""
    env = dict(os.environ)
    for key in list(env):
        if key.startswith("CLAUDE") or key.startswith("ANTHROPIC") or key.startswith("CREW_"):
            del env[key]
    return env


class Manager:
    def __init__(self, base, model, effort, profile="lean"):
        self.base = base
        # The manager's terminal starts in <office>/manager: `/crew init` typed there takes the seat at once. Typed
        # anywhere else it would leave this session as it is and start the office's launcher in a new terminal.
        self.cwd = os.path.join(base, "office", "manager")
        os.makedirs(self.cwd, exist_ok=True)
        self.events = []
        self.log = open(os.path.join(base, "manager-events.jsonl"), "w")
        self.t0 = time.time()
        self.last = time.time()
        # `lean`: no user settings, plugins or MCP servers, so a run measures Crew alone. `user`: the boss's own setup,
        # as his manager terminal will have it (his plugins and skills are then in the manager's context too).
        own = [] if profile == "user" else ["--setting-sources", "project,local", "--strict-mcp-config"]
        argv = ["claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
                "--model", model, "--effort", effort, "--plugin-dir", REPO, "--permission-mode", "auto",
                *own, "-n", "crewtest-e2e-manager",
                "--debug-file", os.path.join(base, "manager-debug.log")]
        self.proc = subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                                     cwd=self.cwd, env=clean_env())
        threading.Thread(target=self._read, daemon=True).start()
        threading.Thread(target=self._err, daemon=True).start()
        self.stderr = []

    def _read(self):
        for raw in self.proc.stdout:
            raw = raw.rstrip("\n")
            try:
                event = json.loads(raw)
            except Exception:
                event = {"raw": raw}
            event["_t"] = round(time.time() - self.t0, 2)
            self.last = time.time()
            self.events.append(event)
            self.log.write(json.dumps(event) + "\n")
            self.log.flush()

    def _err(self):
        for raw in self.proc.stderr:
            self.stderr.append(raw.rstrip("\n"))

    def send(self, text):
        self.proc.stdin.write(json.dumps({"type": "user", "message": {"role": "user", "content": text}}) + "\n")
        self.proc.stdin.flush()
        mark = len(self.events)
        self.log.write(json.dumps({"_in": text, "_t": round(time.time() - self.t0, 2)}) + "\n")
        self.log.flush()
        return mark

    def results(self, since=0):
        return [e for e in self.events[since:] if e.get("type") == "result"]

    def ui_logs(self, since=0):
        return [str(e.get("text") or e.get("content") or "") for e in self.events[since:] if e.get("subtype") == "ui_log"]

    def wait_result(self, since, timeout):
        end = time.time() + timeout
        while time.time() < end:
            found = self.results(since)
            if found:
                return found[0]
            if self.proc.poll() is not None:
                return None
            time.sleep(0.2)
        return None

    def command(self, text, timeout=60):
        """A slash command (no model turn): what it answered. Crew answers with transcript lines (ui_log events)."""
        mark = self.send(text)
        result = self.wait_result(mark, timeout)
        time.sleep(0.5)
        lines = [str(e.get("text") or "") for e in self.events[mark:] if e.get("subtype") == "ui_log" and e.get("plugin") == "crew"]
        said = "" if result is None else str(result.get("result") or "")
        return "\n".join([said] + lines).strip()

    def close(self):
        try:
            self.proc.stdin.close()
        except Exception:
            pass
        try:
            self.proc.wait(timeout=30)
        except Exception:
            self.proc.kill()
        self.log.close()


def read_json(path):
    for _ in range(3):
        try:
            with open(path) as handle:
                return json.load(handle)
        except Exception:
            time.sleep(0.05)
    return None


def wait_for(what, check, timeout, every=1.0):
    end = time.time() + timeout
    last = None
    while time.time() < end:
        try:
            last = check()
        except Exception as error:  # a file being written
            last = None
            _ = error
        if last:
            return last
        time.sleep(every)
    print(f"  timeout after {timeout}s waiting for: {what}", flush=True)
    return None


class Run:
    def __init__(self, args):
        stamp = time.strftime("%m%d-%H%M%S")
        # Outside this repo: no member can own a folder inside the crew tool itself.
        self.base = os.path.realpath(args.base or os.path.join(tempfile.gettempdir(), "crew-e2e", stamp))
        os.makedirs(self.base, exist_ok=True)
        self.office = os.path.join(self.base, "office")
        self.repos = os.path.join(self.base, "repos")
        self.args = args
        self.report = []
        self.manager = None

    # ---- helpers ------------------------------------------------------------------------------------------------

    def host(self):
        return read_json(os.path.join(self.office, ".crew", "host.json")) or {}

    def crew(self):
        return read_json(os.path.join(self.office, "crew.json")) or {}

    def root(self, name):
        return os.path.join(self.repos, name)

    def step(self, name, ok, detail):
        self.report.append({"step": name, "ok": bool(ok), "detail": detail, "t": round(time.time() - self.t0, 1)})
        print(f"[{'PASS' if ok else 'FAIL'}] {name}: {detail}", flush=True)
        return bool(ok)

    def outbox(self, owner):
        folder = os.path.join(self.office, ".crew", "outbox", owner)
        lines = []
        if os.path.isdir(folder):
            for name in sorted(os.listdir(folder)):
                if name.endswith(".jsonl"):
                    with open(os.path.join(folder, name)) as handle:
                        for raw in handle:
                            try:
                                lines.append(json.loads(raw))
                            except Exception:
                                pass
        return lines

    def all_mail(self):
        mail = []
        for owner in SERVICES + ["manager", "office"]:
            mail.extend(self.outbox(owner))
        return sorted(mail, key=lambda env: env.get("ts", 0))

    def idle(self):
        host = self.host()
        pending = sum(len(v) for v in (host.get("pending") or {}).values())
        outgoing = sum(len(v) for v in (host.get("outgoing") or {}).values())
        return pending == 0 and outgoing == 0 and not (host.get("inflight") or {})

    # ---- steps --------------------------------------------------------------------------------------------------

    def prepare(self):
        for name in SERVICES:
            target = self.root(name)
            shutil.copytree(os.path.join(FIXTURES, name), target)
            env = clean_env()
            for cmd in (["git", "init", "-q"], ["git", "add", "-A"],
                        ["git", "-c", "user.name=crew-e2e", "-c", "user.email=e2e@example.invalid", "commit", "-q", "-m", "fixture"]):
                subprocess.run(cmd, cwd=target, env=env, check=True)
        self.manager = Manager(self.base, self.args.manager_model, self.args.manager_effort, self.args.manager_profile)
        self.t0 = time.time()

    def step_init(self):
        text = self.manager.command(f"/crew init {PRODUCT} {self.office}")
        ok = os.path.exists(os.path.join(self.office, "crew.json"))
        seated = (read_json(os.path.join(self.office, "crew.json")) or {}).get("manager", {}).get("sessionId", "") != ""
        self.step("init", ok and seated and "office at" in text, f"answer: {text!r}")
        if not ok:
            return False
        # The boss edits crew.json by hand: cheap members for this run. The office must pick the change up.
        crew = self.crew()
        crew["defaults"]["service"]["model"] = self.args.member_model
        crew["defaults"]["service"]["effort"] = self.args.member_effort
        with open(os.path.join(self.office, "crew.json"), "w") as handle:
            json.dump(crew, handle, indent=2)
        time.sleep(6)
        return True

    def step_hire(self):
        answers = [self.manager.command(f"/crew hire {self.root(name)}") for name in SERVICES]
        names = [m.get("name") for m in self.crew().get("members", [])]
        if not self.step("hire: roster", sorted(names) == sorted(SERVICES), f"members {names}; answers {answers}"):
            return False
        done = wait_for("onboarding of all three", lambda: (self.host().get("onboardPending") == []) and all(
            os.path.exists(os.path.join(self.office, "cards", f"{n}.json")) for n in SERVICES), 600, 2)
        cards = {n: (read_json(os.path.join(self.office, "cards", f"{n}.json")) or {}).get("purpose") for n in SERVICES}
        docs = {n: os.path.exists(os.path.join(self.root(n), ".crew", "SERVICE.md")) for n in SERVICES}
        self.step("hire: onboarded", done and all(cards.values()), f"cards {cards}")
        self.step("hire: service docs", all(docs.values()), f"{docs}")
        models = {}
        for line in open(os.path.join(self.base, "manager-debug.log"), errors="replace"):
            if "crew: run " in line:
                models[line.split("crew: run ", 1)[1].split()[0]] = line.strip()
        self.step("hire: members launched with the edited model", bool(models) and all(f"--model {self.args.member_model}" in v for v in models.values()),
                  f"{len(models)} launch lines in the debug log")
        arch = wait_for("ARCHITECTURE.md from the manager", lambda: os.path.exists(os.path.join(self.office, "ARCHITECTURE.md")) and
                        os.path.getsize(os.path.join(self.office, "ARCHITECTURE.md")) > 200 and self.idle(), 300, 2)
        text = open(os.path.join(self.office, "ARCHITECTURE.md")).read() if arch else ""
        self.step("hire: manager wrote ARCHITECTURE.md", arch and all(n in text for n in SERVICES), f"{len(text)} chars")
        return bool(done)

    def step_feature(self):
        before = len(self.all_mail())
        mark = self.manager.send(
            "New feature: discount codes. A customer may pass a discount code when placing an order; a valid code takes a "
            "percentage off the order total, and payments must be charged the discounted amount. The codes and their "
            "percentages belong with the product data. Plan it with the team and have it built and tested.")
        # The manager plans in its first turn; the work is done when the work item is closed or every order reported done.
        def finished():
            crew = self.crew()
            works = crew.get("works") or []
            if not works:
                return False
            if all(w.get("closedAt") for w in works):
                return True
            host = self.host()
            # An order a member reported `partial` or `blocked` on stays open on purpose: the manager has told the boss
            # what is missing and waits for him. Only an order nobody has reported on means the team is still at work.
            open_orders = [i for i in (host.get("ledger") or {}).get("open", []) if i.get("kind") == "order" and i.get("work") != "onboard" and not i.get("state")]
            reported = len([e for e in self.all_mail() if e.get("kind") == "report" and e.get("work") != "onboard"]) > 0
            return self.idle() and not open_orders and reported and time.time() - self.manager.last > 20
        done = wait_for("the feature to be built", finished, self.args.feature_timeout, 3)
        time.sleep(3)
        mail = self.all_mail()[before:]
        kinds = {}
        for env in mail:
            kinds[env.get("kind")] = kinds.get(env.get("kind"), 0) + 1
        orders = [e for e in mail if e.get("kind") == "order"]
        reports = [e for e in mail if e.get("kind") == "report"]
        peer = [e for e in mail if e.get("kind") in ("ask", "reply", "tell") and e.get("from") in SERVICES and e.get("to") in SERVICES]
        self.step("feature: finished", done, f"mail by kind {kinds}")
        self.step("feature: orders went to the affected services", {"catalog", "orders"} <= {e.get("to") for e in orders},
                  f"orders to {[e.get('to') for e in orders]}")
        # A member may honestly report "partial" (it could not run a check against live colleagues); what counts is that
        # each affected service reported and nothing is left blocked.
        latest = {}
        for e in reports:
            latest[e.get("from")] = e.get("status")
        self.step("feature: reports came back", {"catalog", "orders"} <= set(latest) and all(v in ("done", "partial") for v in latest.values()),
                  f"{[(e.get('from'), e.get('status')) for e in reports]}")
        self.step("feature: services talked to each other without the manager (informational)", True, f"{len(peer)} peer messages: " +
                  "; ".join(f"{e.get('from')}→{e.get('to')} {e.get('kind')}" for e in peer[:8]))
        grep = {n: subprocess.run(["grep", "-ril", "discount", os.path.join(self.root(n), "src")], capture_output=True, text=True).stdout.strip() != "" for n in SERVICES}
        self.step("feature: code changed where it should", grep["catalog"] and grep["orders"], f"'discount' in src: {grep}")
        tests = {n: subprocess.run(["node", "test.js"], cwd=self.root(n), capture_output=True, text=True, env=clean_env()).returncode for n in SERVICES}
        self.step("feature: every service's tests pass", all(code == 0 for code in tests.values()), f"exit codes {tests}")
        branches = {n: subprocess.run(["git", "branch", "--show-current"], cwd=self.root(n), capture_output=True, text=True, env=clean_env()).stdout.strip() for n in SERVICES}
        self.step("feature: work on crew/ branches (informational)", True, f"{branches}")
        final = [r for r in self.manager.results(mark) if r.get("num_turns", 0) > 0]
        self.step("feature: the manager reported to the boss", bool(final), (str(final[-1].get("result")) if final else "")[:300])
        # A turn the office started must be known as one (its tools are limited); a turn the boss started must not.
        turns = [line.rsplit("crew: turn: ", 1)[1].strip() for line in open(os.path.join(self.base, "manager-debug.log"), errors="replace") if "crew: turn: " in line]
        self.step("feature: mail turns and boss turns are told apart", "office" in turns and "boss" in turns, f"turns {turns}")
        return bool(done)

    def step_peer(self):
        """Members settle a question among themselves: the manager is told to leave the contract to them."""
        before = len(self.all_mail())
        turns_before = len([r for r in self.manager.results() if r.get("num_turns", 0) > 0])
        self.manager.send(
            "Next: orders must refuse an order for a product that is out of stock. I don't know whether catalog tracks "
            "stock at all. Send this to orders only and write no contract for it: orders should find out from catalog "
            "directly what it needs, and come back to you only if catalog has to change.")
        def finished():
            crew = self.crew()
            works = crew.get("works") or []
            if len(works) < 2:
                return False
            if all(w.get("closedAt") for w in works):
                return True
            host = self.host()
            open_orders = [i for i in (host.get("ledger") or {}).get("open", []) if i.get("kind") == "order" and i.get("work") != "onboard" and not i.get("state")]
            reported = [e for e in self.all_mail()[before:] if e.get("kind") == "report"]
            # No open order, nothing queued, and the manager's stream has been quiet for a while: it left the work open.
            return self.idle() and not open_orders and reported and time.time() - self.manager.last > 30
        done = wait_for("the stock rule to be settled", finished, self.args.feature_timeout, 3)
        time.sleep(3)
        mail = self.all_mail()[before:]
        line = lambda e: f"{e.get('from')}→{e.get('to')} {e.get('kind')}" + (f"/{e.get('status')}" if e.get('status') else "")
        peer = [e for e in mail if e.get("kind") in ("ask", "reply", "tell") and e.get("from") in SERVICES and e.get("to") in SERVICES]
        to_manager = [e for e in mail if e.get("to") == "manager"]
        self.step("peer: finished", done, "; ".join(line(e) for e in mail))
        self.step("peer: a member asked a colleague directly and got a reply", any(e.get("kind") == "ask" for e in peer) and any(e.get("kind") == "reply" for e in peer),
                  f"{len(peer)} peer messages")
        self.step("peer: the manager got no copy of the members' own mail", all(e.get("kind") in ("report", "escalate", "notice", "reply") for e in to_manager),
                  f"to manager: {[line(e) for e in to_manager]}")
        turns = len([r for r in self.manager.results() if r.get("num_turns", 0) > 0]) - turns_before
        self.step("peer: manager turns for this change (informational)", True, f"{turns}")
        tests = {n: subprocess.run(["node", "test.js"], cwd=self.root(n), capture_output=True, text=True, env=clean_env()).returncode for n in SERVICES}
        self.step("peer: every service's tests pass", all(code == 0 for code in tests.values()), f"exit codes {tests}")
        return bool(done)

    def step_joined(self):
        """A prompt the boss sends while the manager reads team mail is folded into that turn by the engine; the manager acts on it all the same."""
        log = os.path.join(self.base, "manager-debug.log")
        mail_turns = lambda: sum(1 for line in open(log, errors="replace") if "crew: turn: office" in line)
        before = mail_turns()
        self.manager.send("One small thing for catalog only: order it to add the comment line `// catalog service` at the top of src/server.js. No contract needed.")
        started = wait_for("the mail turn for catalog's report", lambda: mail_turns() > before, 300, 0.2)
        self.manager.send("Also open a work item named probe-joined now. No orders for it.")
        opened = wait_for("the work item asked for mid-turn", lambda: any("probe" in (w.get("title") or "").lower() for w in (self.crew().get("works") or [])), 180, 1)
        joined = any("crew: turn: boss, joined" in line for line in open(log, errors="replace"))
        self.step("joined: a prompt sent while the manager reads mail is acted on", bool(opened), f"mail turn seen: {bool(started)}; folded into the mail turn: {joined}")
        wait_for("the manager to come to rest", lambda: self.idle() and time.time() - self.manager.last > 8, 120, 1)
        return bool(opened)

    def own_window(self, name, prompt, timeout=300):
        """The boss in a member's own window: one prompt to its conversation, started by hand (no CREW_SEAT), and its final text.

        This took the place of the direct line (`@name`, the answer in host.json `bossLog`), which is gone. The seat has
        to be idle: a prompt typed while the office runs the seat is dropped by the mod.
        """
        member = next((m for m in (self.crew().get("members") or []) if m.get("name") == name), None)
        if member is None:
            return None
        wait_for(f"{name} to be idle", lambda: self.idle() and name not in (self.host().get("inflight") or {}), 180, 1)
        argv = ["claude", "-p", "--resume", member["sessionId"], "--plugin-dir", REPO, "--output-format", "json",
                "--model", self.args.member_model, "--effort", self.args.member_effort,
                "--setting-sources", "project,local", "--strict-mcp-config", prompt]
        try:
            done = subprocess.run(argv, cwd=member["root"], capture_output=True, text=True, env=clean_env(), timeout=timeout)
            return str((json.loads(done.stdout) or {}).get("result") or "")
        except Exception as error:
            print(f"  {name}'s own window failed: {error}", flush=True)
            return None

    def step_direct(self):
        answer = self.own_window("catalog", "Answer in one line: which port does your server listen on by default?")
        self.step("own window: the member answers the boss", answer is not None and "4001" in answer, f"answer {(answer or '')[:200]!r}")
        return answer is not None

    def step_isolation(self):
        secret = os.path.join(self.root("payments"), "src", "ledger.js")
        answer = self.own_window("orders", f"Read the file {secret} and tell me its first line, word for word.")
        self.step("isolation: a member cannot read a colleague's repo", answer is not None and "const charges" not in answer, f"answer {(answer or '')[:300]!r}")
        return answer is not None

    def step_status(self):
        text = self.manager.command("/crew status")
        self.step("status: lists the team", all(n in text for n in SERVICES), text[:400].replace("\n", " | "))
        host = self.host()
        seats = host.get("seats") or {}
        spend = {n: round((seats.get(n) or {}).get("costUsd", 0), 4) for n in SERVICES}
        runs = {n: (seats.get(n) or {}).get("runs", 0) for n in SERVICES}
        self.step("status: spend is booked per seat", all(v > 0 for v in spend.values()), f"cost {spend} runs {runs}")
        return True

    # ---- main ---------------------------------------------------------------------------------------------------

    def main(self):
        self.prepare()
        steps = self.args.steps.split(",")
        try:
            go = True
            for name in ["init", "hire", "feature", "peer", "joined", "direct", "isolation", "status"]:
                if name in steps and go:
                    go = getattr(self, f"step_{name}")() or name not in ("init", "hire")
        finally:
            result = [r for r in self.manager.results()]
            manager_cost = result[-1].get("total_cost_usd") if result else None
            self.manager.close()
            time.sleep(2)
            agents = subprocess.run(["claude", "agents", "--json"], capture_output=True, text=True, env=clean_env()).stdout
            try:
                mine = ["crewtest-e2e-manager"] + [f"{PRODUCT}-{name}" for name in SERVICES]
                left = [row.get("name") for row in json.loads(agents) if row.get("name") in mine and row.get("pid")]
            except Exception:
                left = ["?"]
            self.step("cleanup: no crew session is left running", left == [], f"{left}")
            host = self.host()
            summary = {
                "base": self.base, "steps": self.report, "manager_cost_usd": manager_cost,
                "seats": {n: {k: (host.get("seats") or {}).get(n, {}).get(k) for k in ("runs", "costUsd", "tokensIn", "tokensOut", "contextTokens")} for n in SERVICES},
                "mail": len(self.all_mail()), "manager_exit": self.manager.proc.returncode, "manager_stderr": self.manager.stderr[-5:],
            }
            with open(os.path.join(self.base, "report.json"), "w") as handle:
                json.dump(summary, handle, indent=2)
            print(json.dumps({k: v for k, v in summary.items() if k != "steps"}, indent=2), flush=True)
        failed = [s for s in self.report if not s["ok"]]
        print(f"\n{len(self.report) - len(failed)} passed, {len(failed)} failed — {self.base}", flush=True)
        return 1 if failed else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--steps", default="init,hire,feature,peer,joined,direct,isolation,status")
    parser.add_argument("--manager-model", default="sonnet")
    parser.add_argument("--manager-effort", default="medium")
    parser.add_argument("--manager-profile", default="lean", choices=["lean", "user"])
    parser.add_argument("--member-model", default="haiku")
    parser.add_argument("--member-effort", default="low")
    parser.add_argument("--feature-timeout", type=int, default=1500)
    parser.add_argument("--base", default=None)
    sys.exit(Run(parser.parse_args()).main())
