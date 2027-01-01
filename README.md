# LfsUI Hub

Menus, HUDs and race rules for [Live for Speed](https://www.lfs.net), made with [LfsUI](https://github.com/iznoguuud/lfs) and shared by their authors. Each project is one file with its screens, its script and its test.

## Installing a project
In LfsUI Studio choose **File > LfsUI Hub**; LfsUI Runner has the hub on its tool bar. Both show what a project does, who made it and what it may do, install it, and tell when there is a newer version. Your settings and data stay when a project is updated. One that you changed yourself is kept as `<name> (changed)`.

A project can need a newer LfsUI than you have: the window says so, and installs it once you have updated LfsUI.

By hand: take the `.lfsproj` and the `.md` of a folder in [projects](projects), or of an [example of LfsUI](https://github.com/iznoguuud/lfs/tree/main/Demos/LfsUIStudio/.projects), and put both into one folder of yours.

**What a project can do.** A script has its own data folder and nothing else of your computer. Before you install a project you are told, and asked, when it can do one of these. The first two matter on a server:

- **commands**: it gives LFS commands, so where you are the host or an admin it can kick, ban and change the race.
- **packets**: it sends LFS packets of its own, which can do the same.
- **the web**: it asks for the addresses named there, and reaches them only once you allow it in the project's settings.

LfsUI holds a project to what it says there.

## Sharing a project
You need a GitHub account.

1. **Say what it is**: *Project > Edit information* in LfsUI Studio has its description, group, author, version and licence, and whether it gives commands or sends packets. Give the version of LfsUI it needs too, the one you made it with when you are not sure: nobody can install it with an older one. The author is the name others see, not your GitHub account.
2. **Write its readme**, `<name>.md` beside `<name>.lfsproj`: what it does, its commands and its settings.
3. **Give it a test** with at least one `check`. It is run here for every version, with the latest release of LfsUI: a project that needs a newer one has to wait for it.
4. **Choose *File > Share in LfsUI Hub***. It looks for errors, then opens the project's folder and the page to upload to. Drag both files onto the page and propose the change. By hand it is a pull request with `projects/<name>/<name>.lfsproj` and `projects/<name>/<name>.md`.

The name is of small letters, digits and `-`, at most 40, and not that of an example of LfsUI. Only these two files are taken, at most 1 MB each.

**What happens then.** The project is checked and its test run, some minutes. A new project is looked at before it goes in. **A newer version** goes in by itself when it comes from the same GitHub account, has a higher version, and asks for nothing new: no commands, packets or web address it did not have, the same author and licence. Else it is looked at too. Once it is in, the programs show it some minutes later.

**Only what is yours.** Share what you wrote, or what its licence lets you share, and say in the readme what it is made from. A script converted from one of LFSLapper's is under the GNU GPL, version 3.

## Taking one back, or telling of a bad one
[Open an issue](https://github.com/iznoguuud/lfsui-hub/issues/new/choose). A project that harms, or that its author withdraws, is taken off the list; it stays where it was installed.

## How it is kept
| File | What it is |
|---|---|
| `projects/` | A folder for each project |
| `list.json` | What the programs and the site read, made by `tools/hub.js` of what each project says of itself, with the days it came and its version went in, as git has them. The examples that come with LfsUI are in it, from [their own place](https://github.com/iznoguuud/lfs/tree/main/Demos/LfsUIStudio/.projects) |
| `owners.json` | The number of the GitHub account each project came from |
| `tools/hub.js` | The rules and the list; its test: `node --test tools/hub.test.js`, with `LFS` the folder of a clone of iznoguuud/lfs |
| `.github/workflows/` | `check` looks at what is handed in and runs its test, without any rights here. `merge` takes it in, or says why it waits. `list` makes the list: after each project taken in, and once a day for the examples, which are listed as they were when their version, or the LfsUI they need, changed last |

Each project is under the licence it names. What is in `tools/` and `.github/` is under the [MIT License](LICENSE.txt).
