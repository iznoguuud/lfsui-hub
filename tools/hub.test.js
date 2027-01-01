// The test of hub.js: changes handed in, on a copy of the hub in a temporary folder.
// Run it: node --test tools/hub.test.js   (LFS as in hub.js)

const { test, before, after } = require("node:test");
const assert = require("node:assert");
const { execFileSync, spawnSync } = require("node:child_process");
const { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { dirname, join, resolve } = require("node:path");

const LFS = resolve(process.env.LFS ?? join(__dirname, "..", "..", "lfs"));
const OWNER = "7";
let hub;

const git = (...args) =>
  execFileSync(
    "git",
    ["-C", hub, "-c", "user.name=test", "-c", "user.email=test@localhost", "-c", "core.autocrlf=false", ...args],
    { encoding: "utf8" },
  );
const run = (...args) => {
  const { status, stdout, stderr } = spawnSync("node", [join(hub, "tools/hub.js"), ...args], {
    encoding: "utf8",
    env: { ...process.env, LFS },
  });
  return { status, stdout, stderr };
};

function write(path, text) {
  mkdirSync(dirname(join(hub, path)), { recursive: true });
  writeFileSync(join(hub, path), text);
}

function project({ version = "1.0", author = "Ann", licence = "MIT", more = "", script = "", check = true } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<project>
  <about description="Counts laps" group="Tools" author="${author}" version="${version}" licence="${licence}"${more}/>
  <script><![CDATA[
function onLap(plid) {}
${script}
]]></script>
  <test><![CDATA[
startLfs();
${check ? 'check("it runs", 1, 1);' : ""}
]]></test>
</project>
`;
}

// A branch from main with files changed (null: deleted); its commit. Then main again: a change is judged by the hub.js
// that is there, never by one it brings
function change(files) {
  git("checkout", "--quiet", "-B", "change", "main");
  for (const [path, text] of Object.entries(files)) {
    if (text === null) git("rm", "--quiet", path);
    else write(path, text);
  }
  git("add", "--all");
  git("commit", "--quiet", "--allow-empty", "-m", "change");
  const commit = git("rev-parse", "HEAD").trim();
  git("checkout", "--quiet", "main");
  return commit;
}
const FILE = "projects/counter/counter.lfsproj";
const README = "projects/counter/counter.md";
const refused = (files, pattern) => {
  const { status, stderr } = run("rules", "main", change(files));
  assert.equal(status, 1);
  assert.match(stderr, pattern);
};
const waits = (files, pattern, user = OWNER) => {
  const { status, stderr } = run("merge", "main", change(files), user);
  assert.equal(status, 1);
  assert.match(stderr, pattern);
};

before(() => {
  hub = mkdtempSync(join(tmpdir(), "hub-"));
  cpSync(__dirname, join(hub, "tools"), { recursive: true });
  execFileSync("git", ["init", "--quiet", "-b", "main", hub]);
  write("owners.json", `{ "counter": ${OWNER} }\n`);
  write(FILE, project());
  write(README, "# counter\n");
  git("add", "--all");
  process.env.GIT_COMMITTER_DATE = "2026-01-02T12:00:00Z";
  git("commit", "--quiet", "-m", "first");
  delete process.env.GIT_COMMITTER_DATE;
});
after(() => rmSync(hub, { recursive: true, force: true }));

test("a new project keeps the rules, and waits to be looked at", () => {
  const files = { "projects/other/other.lfsproj": project(), "projects/other/other.md": "# other\n" };
  const { status, stdout } = run("rules", "main", change(files));
  assert.equal(status, 0);
  assert.equal(stdout, "project=other\n");
  waits(files, /new project/);
});

test("a newer version from its owner may go in", () => {
  assert.equal(run("merge", "main", change({ [FILE]: project({ version: "1.1" }) }), OWNER).status, 0);
  const files = { [FILE]: project({ version: "1.10", script: "// more" }), [README]: "# counter\n\nMore\n" };
  assert.equal(run("merge", "main", change(files), OWNER).status, 0);
});

test("what else changes makes it wait", () => {
  waits({ [FILE]: project({ version: "1.1" }) }, /another account/, "8");
  waits({ [FILE]: project({ version: "1.1", author: "Bob" }) }, /author changed/);
  waits({ [FILE]: project({ version: "1.1", licence: "CC0-1.0" }) }, /licence changed/);
  waits({ [FILE]: project({ version: "1.1", more: ' commands="true"' }) }, /asks for commands/);
  waits({ [FILE]: project({ version: "1.1", more: ' packets="true"' }) }, /asks for packets/);
  const web = 'const WEB = false; // web: example.com\nfunction ask() {\n  if (WEB) webRequest("a", "https://example.com/");\n}';
  waits({ [FILE]: project({ version: "1.1", script: web }) }, /example\.com on the web/);
});

test("a change that breaks the rules does not go in, whoever hands it in", () => {
  const next = project({ version: "1.1" });
  refused({ [FILE]: next, "tools/hub.js": "// nothing" }, /tools\/hub\.js: only/);
  refused({ [FILE]: next, ".github/workflows/check.yml": "name: check" }, /check\.yml: only|not of a project/);
  refused({ [FILE]: next, "owners.json": "{}" }, /owners\.json: only|not of a project/);
  refused({ "owners.json": '{ "counter": 8 }' }, /not of a project/);
  refused({ [FILE]: next, "projects/counter/run.exe": "MZ" }, /run\.exe: only/);
  refused({ [FILE]: next, "projects/other/other.md": "# other" }, /other\.md: only|counter\.lfsproj: only/);
  refused({ [README]: null }, /cannot be taken away/);
  refused({ [FILE]: null, [README]: null }, /cannot be taken away/);
  waits({ [FILE]: next, "tools/hub.js": "// nothing" }, /tools\/hub\.js: only/);
});

test("a project has to be whole", () => {
  refused({ [FILE]: project({ version: "1.0", script: "// more" }) }, /the hub has 1\.0: raise it/);
  refused({ [FILE]: project({ version: "0.9" }) }, /raise it/);
  refused({ [FILE]: project({ version: "1.1", check: false }) }, /no test/);
  refused({ [FILE]: project({ version: "1.1", script: 'function a() {\n  sendCommand("/end");\n}' }) }, /needs commands="true"/);
  refused({ [FILE]: project({ version: "1.1", script: "function (" }) }, /line \d+: script/);
  refused({ [FILE]: project({ version: "1.1", script: "const onSplit = (plid) => {};" }) }, /onSplit/);
  refused({ [FILE]: "no project" }, /counter\.lfsproj/);
  refused({ [FILE]: project({ version: "1.1" }).replace(/ {2}<about.*\n/, "") }, /does not say what it is/);
  refused({ "projects/other/other.lfsproj": project() }, /other\.md is missing/);
  refused({ "projects/sample/sample.lfsproj": project(), "projects/sample/sample.md": "# s" }, /name of an example/);
  refused({ "projects/Bad Name/Bad Name.lfsproj": project() }, /not of a project/);
});

test("the list has a project where its version was raised, and knows the others", () => {
  const raised = change({ [FILE]: project({ version: "2.0" }) });
  git("checkout", "--quiet", "change");
  write(FILE, project({ version: "2.0", script: "// after it" }));
  git("commit", "--quiet", "--all", "-m", "after");
  assert.equal(run("list").status, 0);
  const { format, projects } = JSON.parse(readFileSync(join(hub, "list.json"), "utf8"));
  assert.equal(format, 1);
  const counter = projects.find(({ name }) => name === "counter");
  assert.equal(counter.version, "2.0");
  assert.equal(counter.created, "2026-01-02");
  assert.equal(counter.updated, git("log", "-1", "--format=%cs", raised).trim());
  assert.ok(counter.files[0].url.includes(raised));
  assert.equal(counter.files[0].was.split(" ").length, 2);
  assert.ok(projects.some(({ name, example }) => name === "sample" && example));
  // The same version for another LfsUI is taken too
  write(FILE, project({ version: "2.0", script: "// after it" }).replace("<about ", '<about needs="1.0.0.0" '));
  git("commit", "--quiet", "--all", "-m", "needs");
  assert.equal(run("list").status, 0);
  const again = JSON.parse(readFileSync(join(hub, "list.json"), "utf8")).projects.find(({ name }) => name === "counter");
  assert.equal(again.needs, "1.0.0.0");
  assert.ok(again.files[0].url.includes(git("rev-parse", "HEAD").trim()));
});
