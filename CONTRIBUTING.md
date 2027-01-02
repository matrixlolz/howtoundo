# Contributing

There are two ways to help: add a recipe, which is one YAML file that says how to undo one command, or [change the code](#change-the-code) of the command-line tool and the website. The [good first issues](https://github.com/matrixlolz/howtoundo/labels/good%20first%20issue) hold both kinds.

## How it goes

1. Comment on the issue and start. You do not have to ask first or wait to be assigned.
2. If somebody else has already commented, take another one. When nothing has come of a comment after a week, the issue is free again.
3. Open the pull request as soon as it works. A draft is fine if you want to ask something.
4. On your first pull request, GitHub holds the checks until a maintainer starts them. That happens to everyone and says nothing about your change.
5. We read it, run the checks and merge it, or say what is missing.

## Add a recipe

1. Pick a command from [WANTED.md](WANTED.md), or any other command you know well. The good first issues are for people who are new here, so please take one of those and leave the rest for others.
2. Create `recipes/<tool>/<name>.yaml`. You can do this on the GitHub website.
3. Try the undo yourself.
4. Open a pull request. The checks tell you if something is missing.

To run the checks on your computer, use Node.js 20 or newer. On Windows, run them in Git Bash:

```sh
npm install
npm test
node bin/howtoundo.js <your command>
```

`npm test` runs the proof scripts in `recipes/`. They work in temporary folders, but they are shell scripts, so read them before you run someone else's branch.

## Fields

| Field | Required | Meaning |
| --- | --- | --- |
| `command` | yes | The tool and its subcommands, such as `git stash drop` |
| `what` | yes | One sentence on what the command did |
| `undo` | yes | `full`, `partial` or `none` |
| `steps` | yes | A list of `run` (a command) and `why` (what it is for) |
| `source` | yes | A link to official documentation |
| `examples` | yes | Command lines that must match this recipe. These are tests |
| `caveat` | unless `full` | What is lost, or when the steps do not apply |
| `next_time` | no | A safer habit |
| `args` | no | Names for the arguments, such as `[remote, branch]`. Add `...` to a name that takes several |
| `proof` | no | A script that proves the undo works |

In a step, `{branch}` is replaced by what the user typed. Write `<sha>` for something they have to find out themselves.

### When a command has several forms

`git push` and `git push --force` need different answers, so they are two recipes. Most recipes need none of these fields:

| Field | Meaning |
| --- | --- |
| `flags` | Flags that must be present. `-f\|--force` means either one |
| `not_flags` | Flags that must be absent |
| `not_args` | Words that must not come next. `git stash` uses this to skip `git stash list` |
| `min_args` | How many arguments there must be. `git config --global <key>` only reads a setting, so its recipe needs 2 |
| `value_flags` | Flags followed by a value, such as `-m` in `git commit -m "text"` |
| `not_examples` | Command lines that must not match |
| `refspec` | For `git push`: the argument in which `+main`, `:main` and `HEAD:main` all mean `main` |

In `args`, a name that ends in `/` must be a folder, as in `mv a.txt docs/`. The steps can then use `{file}` for the name of the moved file and `{old_place}` for where it was. If several recipes match, the one with more subcommands wins, then the one with more flags.

### Settings for a whole tool

`recipes/<tool>/_tool.yaml` can hold these. See `recipes/docker/_tool.yaml` for an example.

| Field | Meaning |
| --- | --- |
| `aliases` | Other ways to write a command, such as `npm i: npm install` |
| `where` | Flags that say where a command runs, such as `--context`. The undo steps repeat them, so that they do not hit another cluster or folder |
| `value_flags` | Flags that take a value, `before` the subcommand or `anywhere` |
| `harmless` | Subcommands that only print information |

## Proofs

A proof is a small test that runs the command and its undo for real. Please add one whenever it is possible:

```yaml
examples:
  - git mv old.txt new.txt
proof:
  setup: git init -q; echo a > old.txt; git add .; git commit -qm first
  check: test -e old.txt
```

The test runs `setup`, then the first example, then the steps, then `check`. The check has to fail before the undo and pass after it.

A proof can also have these fields:

| Field | Meaning |
| --- | --- |
| `steps` | Which steps to run, such as `[2]`, if they do not all apply |
| `run` | The command to run, if the first example does not suit a test |
| `fill` | For each `<placeholder>` in the steps, a command that prints its value |
| `kube_editor` | For the kubectl edit proof only: the KUBE_EDITOR fixture used solely during the original edit command, never during setup or undo |
| `input` | What to answer when a command asks a question. The default is `y` |
| `windows` | Set it to `false` if the proof cannot work in Git Bash on Windows, for example because of file permissions |
| `needs` | `network`, `sudo`, `systemd`, `docker`, `kubectl`, `terraform` or `brew` |

Proofs with `needs` are skipped by `npm test`, because they change the machine or use the network. Our checks on GitHub run them. To run them yourself, use a throwaway machine: `npm run prove -- --with docker`.

## What makes a good recipe

- **Do no more damage.** The reader has just made a mistake. Prefer steps that refuse to overwrite things, such as `git reset --keep`, and put the safest step first.
- **Be honest.** If data is gone, use `none` and say so. A wrong "yes" is worse than no recipe.
- **Use plain words.** Write short sentences that a beginner can follow.

AI tools are fine to use, but run the undo yourself before you open the pull request, and say in it how you tested.

Please contribute as yourself, from one account. We merge work that a person stands behind, and we close pull requests that are sent in bulk, repeat another one or change nothing that matters.

## Change the code

| Where | What |
| --- | --- |
| `bin/howtoundo.js` | The command-line tool |
| `src/engine.js` | Finds the recipe for a command. The website runs the same file, so it cannot use Node.js modules |
| `src/render.js` | Writes the answer in the terminal |
| `src/shell.js` | The `htu` function for each shell |
| `site/` | The home page of the website |
| `scripts/` | Builds the website, checks the recipes and runs the proofs |
| `test/engine.test.js` | All tests of the code |

For a quick check while you work, `npm run build` and `node --test` take a few seconds. To see the website, run `npm run build` and open `dist/site` with any local web server, for example `npx serve dist/site`.

Please add a test for what you change, and open an issue before a large change.
