// The hub's own work, run by its workflows (.github/workflows):
//
//   node tools/hub.js rules <base> <head>            what is wrong with a change: the exit code tells whether anything is
//   node tools/hub.js merge <base> <head> <user id>  whether it may go in without being looked at: 0 when it may
//   node tools/hub.js owner <name> <user id>         whose the project is from now on, into owners.json
//   node tools/hub.js list                           list.json, which LfsUI Studio, LfsUI Runner and the site read
//
// LFS is the folder of a clone of iznoguuud/lfs with its history (the environment variable of that name): the checks of a
// project are LfsUI's (Source/LfsUILint.js), and the examples that come with it are listed from there.
// A project handed in is only read here, never run.

const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { existsSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const HUB = join(__dirname, "..");
const LFS = process.env.LFS ?? join(HUB, "..", "lfs");
const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const FILE_TYPES = ["lfsproj", "md"];
const MAX_SIZE = 1 << 20; // bytes of a file
const SHORT_HASH = 16; // digits, of an earlier version (ShortHash of LfsUIHub.pas)

const lintSource = readFileSync(join(LFS, "Source/LfsUILint.js"), "utf8");
const { lintProject, parseXml, functionCalled, ABOUT_FACTS } = new Function(
  `${lintSource}\nreturn { lintProject, parseXml, functionCalled, ABOUT_FACTS };`,
)();
const EVENTS = [
  ...readFileSync(join(LFS, "Source/LfsUIScript.pas"), "latin1").matchAll(/\(Name: '(on\w+)'/g),
].map((match) => match[1]);
if (!EVENTS.length) throw new Error("Source/LfsUIScript.pas has no events of scripts any more: where are they?");

// ---- Git

const git = (folder, ...args) =>
  execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });

// The texts of files at commits, each named "<commit>:<path>", null for one there is not; all by one git
function filesAt(folder, names) {
  if (!names.length) return [];
  const out = execFileSync("git", ["-C", folder, "cat-file", "--batch"], { input: `${names.join("\n")}\n`, maxBuffer: 1 << 30 });
  let at = 0;
  return names.map(() => {
    const end = out.indexOf("\n", at);
    const [, type, size] = out.toString("utf8", at, end).split(" ");
    at = end + 1;
    if (type !== "blob") return null;
    const text = out.toString("utf8", at, at + Number(size));
    at += Number(size) + 1;
    return text;
  });
}
const fileAt = (folder, commit, path) => filesAt(folder, [`${commit}:${path}`])[0];

// ---- A project

const pathOf = (name, type) => `projects/${name}/${name}.${type}`;

// What a project says of itself, and the hosts on the web its script asks for; null for a text that is no project
function factsOf(source) {
  if (source === null) return null;
  try {
    const root = parseXml(source);
    const script = root.children.find((node) => node.name === "script")?.text ?? "";
    return {
      ...root.children.find((node) => node.name === "about")?.attrs,
      web: [...script.matchAll(/^const \w+ = .*; \/\/ web: *(\S+)/gm)].map((match) => match[1].toLowerCase()),
      tested: root.children.some((node) => node.name === "test" && functionCalled(node.text, "check")),
    };
  } catch {
    return null;
  }
}

function newer(a = "", b = "") {
  const [one, two] = [a, b].map((version) => version.split(".").map(Number));
  for (let i = 0; i < Math.max(one.length, two.length); i++) {
    if ((one[i] ?? 0) !== (two[i] ?? 0)) return (one[i] ?? 0) > (two[i] ?? 0);
  }
  return false;
}

// ---- A change handed in

// The project it is of, and what is wrong with it
function rules(base, head) {
  const wrong = [];
  const from = git(HUB, "merge-base", base, head).trim();
  const changed = git(HUB, "diff", "--no-renames", "--name-status", "-z", from, head).split("\0").filter(Boolean);
  const files = [];
  for (let i = 0; i < changed.length; i += 2) files.push({ kind: changed[i], path: changed[i + 1] });
  const name = files[0]?.path.split("/")[1] ?? "";
  if (!NAME.test(name)) return { name: "", wrong: ["The change is not of a project: projects/<name>/<name>.lfsproj"] };

  const own = FILE_TYPES.map((type) => pathOf(name, type));
  for (const { kind, path } of files) {
    if (!own.includes(path)) wrong.push(`${path}: only ${own.join(" and ")} can change together`);
    else if (!["A", "M"].includes(kind)) wrong.push(`${path} cannot be taken away so: open an issue to withdraw a project`);
  }
  if (existsSync(join(LFS, "Demos/LfsUIStudio/.projects", `${name}.lfsproj`))) {
    wrong.push(`${name} is the name of an example of LfsUI: choose another`);
  }
  const [source, readme] = own.map((path) => fileAt(HUB, head, path));
  if (!readme?.trim()) wrong.push(`${own[1]} is missing: it tells how to use the project`);
  for (const [i, text] of [source, readme].entries()) {
    if (Buffer.byteLength(text ?? "") > MAX_SIZE) wrong.push(`${own[i]} is larger than 1 MB`);
  }
  if (source === null) return { name, wrong: [...wrong, `${own[0]} is missing`] };

  for (const { level, where, text, line } of lintProject(source, EVENTS)) {
    if (level === "error") wrong.push(`${own[0]}, line ${line}: ${where}: ${text}`);
  }
  const facts = factsOf(source);
  const before = factsOf(fileAt(HUB, from, own[0]));
  if (facts) {
    if (!facts.version) wrong.push("The project does not say what it is: Project > Edit information in LfsUI Studio");
    if (!facts.tested) wrong.push("The project has no test with a check");
    if (before && !newer(facts.version, before.version)) {
      wrong.push(`The version is ${facts.version}, the hub has ${before.version}: raise it`);
    }
  }
  return { name, wrong, facts, before };
}

// Why somebody has to look at a change that keeps the rules; none for one that may go in by itself
function toLookAt({ name, facts, before }, userId) {
  if (!before) return ["it is a new project"];
  const reasons = [];
  if (String(owners()[name]) !== String(userId)) reasons.push("it comes from another account");
  for (const fact of ["author", "licence"]) if (facts[fact] !== before[fact]) reasons.push(`its ${fact} changed`);
  for (const right of ["commands", "packets"]) {
    if (facts[right] === "true" && before[right] !== "true") reasons.push(`it asks for ${right}`);
  }
  for (const host of facts.web) if (!before.web.includes(host)) reasons.push(`it asks for ${host} on the web`);
  return reasons;
}

const ownersFile = join(HUB, "owners.json");
const owners = () => JSON.parse(readFileSync(ownersFile, "utf8"));

// ---- The list

// Git gives LF, the studio writes CRLF: the same text has one hash (TextHash of LfsUIHub.pas)
const hashOf = (text) => createHash("sha256").update(text.replaceAll("\r", "")).digest("hex");

// The files of each project of a repository. The project is taken where its version, or the LfsUI it needs, changed
// last: what changed after that waits for the next version
function entriesOf(folder, repository, names, path) {
  const dates = new Map(); // of the commits, as 2026-12-31
  const commits = names.map((name) =>
    FILE_TYPES.map((type) => {
      const lines = git(folder, "log", "--format=%H %cs", "--", path(name, type)).split("\n").filter(Boolean);
      return lines.map((line) => {
        const [commit, date] = line.split(" ");
        dates.set(commit, date);
        return commit;
      });
    }),
  );
  const wanted = names.flatMap((name, n) =>
    FILE_TYPES.flatMap((type, t) => commits[n][t].map((commit) => `${commit}:${path(name, type)}`)),
  );
  const texts = new Map(filesAt(folder, wanted).map((text, i) => [wanted[i], text]));
  return names.flatMap((name, n) => {
    const versions = FILE_TYPES.map((type, t) =>
      commits[n][t]
        .map((commit) => ({ commit, text: texts.get(`${commit}:${path(name, type)}`) }))
        .filter(({ text }) => text !== null),
    );
    const { version, needs } = factsOf(versions[0][0]?.text ?? null) ?? {};
    if (!version) return []; // it does not say what it is
    let raised = 0;
    const same = (facts) => facts?.version === version && facts.needs === needs;
    while (raised + 1 < versions[0].length && same(factsOf(versions[0][raised + 1].text))) raised++;
    const { tested, web, ...facts } = factsOf(versions[0][raised].text);
    const files = versions.map((all, t) => {
      if (!all.length) return null;
      const { commit, text } = all[t ? 0 : raised];
      const sha256 = hashOf(text);
      const was = [...new Set(all.map((other) => hashOf(other.text)))].filter((hash) => hash !== sha256);
      return {
        url: `https://raw.githubusercontent.com/${repository}/${commit}/${path(name, FILE_TYPES[t])}`,
        sha256,
        was: was.map((hash) => hash.slice(0, SHORT_HASH)).join(" "),
      };
    });
    const page = `https://github.com/${repository}/blob/main/${path(name, "md")}`;
    // The days the project came and this version went in
    const [created, updated] = [versions[0].at(-1), versions[0][raised]].map(({ commit }) => dates.get(commit));
    return [{ name, ...facts, created, updated, web, page, files: files.filter(Boolean) }];
  });
}

function makeList() {
  const names = (folder, pattern) =>
    git(folder, "ls-files", "--", pattern)
      .split("\n")
      .filter((file) => file.endsWith(".lfsproj"))
      .map((file) => /([^/]+)\.lfsproj$/.exec(file)[1]);
  const examples = "Demos/LfsUIStudio/.projects";
  const projects = [
    ...entriesOf(LFS, "iznoguuud/lfs", names(LFS, examples), (name, type) => `${examples}/${name}.${type}`).map(
      (entry) => ({ ...entry, example: true }),
    ),
    ...entriesOf(HUB, "iznoguuud/lfsui-hub", names(HUB, "projects"), pathOf),
  ];
  projects.sort((a, b) => a.name.localeCompare(b.name));
  const groups = ABOUT_FACTS.get("group").choices;
  writeFileSync(join(HUB, "list.json"), `${JSON.stringify({ format: 1, groups, projects }, null, 1)}\n`);
  console.log(`${projects.length} projects`);
}

// ---- The command line

const [command, ...args] = process.argv.slice(2);
if (command === "rules" || command === "merge") {
  const change = rules(args[0], args[1]);
  const problems = change.wrong.length || command === "rules" ? change.wrong : toLookAt(change, args[2]);
  if (change.name) console.log(`project=${change.name}`);
  for (const problem of problems) console.error(`- ${problem}`);
  process.exitCode = problems.length ? 1 : 0;
} else if (command === "owner") {
  writeFileSync(ownersFile, `${JSON.stringify({ ...owners(), [args[0]]: Number(args[1]) }, null, 2)}\n`);
} else if (command === "list") {
  makeList();
} else {
  console.error("rules, merge, owner or list");
  process.exitCode = 2;
}
