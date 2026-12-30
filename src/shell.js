// `htu` alone looks up the previous command; `htu some command` looks up that one.
const POSIX = `htu() {
  if [ "$#" -gt 0 ]; then howtoundo "$@"; else howtoundo "$(fc -ln -1 -1)"; fi
}`;

export const INIT = {
  bash: POSIX,
  zsh: POSIX,
  fish: `function htu
  if test (count $argv) -gt 0
    howtoundo $argv
  else
    howtoundo "$history[1]"
  end
end`,
  nu: `def --wrapped htu [...rest] {
  if ($rest | is-empty) {
    howtoundo (history | last | get command)
  } else {
    howtoundo ...$rest
  }
}`,
};
