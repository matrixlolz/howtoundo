# howtoundo

**Type the command you regret. Get the way back.**

[Try it in your browser](https://matrixlolz.github.io/howtoundo/)

```console
$ howtoundo git reset --hard HEAD~1

$ git reset --hard HEAD~1
  You can undo part of this. Read the caveat first.
  It moved your branch to another commit and overwrote your files to match it.

  # Bring back the commits you moved away from. Git stops if this would overwrite newer edits
  git reset --keep ORIG_HEAD

  # Find file contents you had staged but not committed (look in .git/lost-found/other)
  git fsck --lost-found

  Caveat: Edits you never staged or committed are gone from Git. Your editor's local history may still have them.
  Next time: Use `git reset --keep`, which refuses to run if it would overwrite local changes.
  Source: https://git-scm.com/docs/git-reset
```

It covers git, docker, kubectl, helm, npm, yarn, pip, apt, brew, systemctl, terraform, user accounts and everyday file commands, and database migrations in Rails, Django, Laravel, Alembic and Entity Framework.

- **It is honest.** Every answer is marked as undoable, partly undoable or not undoable, and says what you lose.
- **It never runs anything.** It prints advice and works offline.
- **Its answers are tested.** Most recipes include a proof. Our tests run the command, run the undo, and check that everything came back.

## Try it

You need Node.js 20 or newer.

```sh
npx github:matrixlolz/howtoundo git commit --amend
```

To keep it:

```sh
npm install -g github:matrixlolz/howtoundo
```

Put quotes around anything that contains `&&`, `;`, `|` or `>`:

```sh
howtoundo "git add . && git commit -m wip && git push"
```

The last command comes first in the answer, because that is the order to undo them in.

### Look up the command you just ran

Add one line to your shell's startup file. Then type `htu` right after a mistake.

| Shell | File | Line |
| --- | --- | --- |
| bash | `~/.bashrc` | `eval "$(howtoundo --init bash)"` |
| zsh | `~/.zshrc` | `eval "$(howtoundo --init zsh)"` |
| fish | `~/.config/fish/config.fish` | `howtoundo --init fish \| source` |
| nu | `~/.config/nushell/config.nu` | `source ~/.config/nushell/htu.nu` |
| PowerShell (paused) | `$PROFILE` | `howtoundo --init powershell \| Out-String \| Invoke-Expression` |

PowerShell recovery advice is temporarily unavailable. Some path, quote and dynamic-value handling has improved, but not all escapes, aliases, already expanded arguments or recovery-command syntax are supported. The generated PowerShell `htu` function and the explicit `--powershell` CLI mode refuse recovery advice until native PowerShell support is verified. If you previously loaded the helper, regenerate and reload it before using `htu`; do not pass PowerShell commands directly to `howtoundo` or the website as a workaround.

Nushell loads its setup from a file. Save the function first:

```sh
howtoundo --init nu > ~/.config/nushell/htu.nu
```

Then add the `source` line to `config.nu`.

### Use it from scripts and AI agents

`howtoundo --list docker` lists the commands it knows for one tool, and `howtoundo --search volume` lists every command whose name or description contains that word, whatever tool it belongs to. When nothing matches, both say so and name the tools it knows.

`howtoundo --json "<command>"` prints the same answer as JSON. It also works with `--list` and `--search`. The `undo` field is `full`, `partial` or `none`. Treat it as information and not as a safety barrier, because it only knows the commands listed in this repository.

## Add a command

Each command is one small YAML file, and you do not need to write any JavaScript. This is all of `docker pause`:

```yaml
command: docker pause
args: [containers...]
what: It froze every process in the container.
undo: full
steps:
  - run: docker unpause {containers}
    why: Let it continue where it stopped
source: https://docs.docker.com/reference/cli/docker/container/unpause/
examples:
  - docker pause web
```

If you would rather write code, there are issues for that too, for the command-line tool, the website and the shells.

[CONTRIBUTING.md](CONTRIBUTING.md) explains the format, and the [good first issues](https://github.com/matrixlolz/howtoundo/labels/good%20first%20issue) walk you through one step by step. [WANTED.md](WANTED.md) lists more commands.

Thank you to [everyone who has added one](https://github.com/matrixlolz/howtoundo/graphs/contributors).

## Related tools

[undo](https://github.com/edaywalid/undo) records file changes on Linux as they happen and can roll them back. It has to be set up before the mistake. howtoundo helps afterwards, and also covers things that are not files, such as a pushed branch or a stopped service.

## How answers are checked

Each recipe links to official documentation, and most are run for real in our tests. If you find a wrong answer, please [report it](https://github.com/matrixlolz/howtoundo/issues/new/choose).

## License

[MIT](LICENSE)
