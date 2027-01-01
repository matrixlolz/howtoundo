// `htu` alone looks up the previous command; `htu some command` looks up that one.
const POSIX = `htu() {
  if [ "$#" -gt 0 ]; then howtoundo "$@"; else howtoundo "$(fc -ln -1 -1)"; fi
}`;

export const INIT = {
  bash: `${POSIX}

_howtoundo() {
  local words='--list --search --json --init --help -h --version'
  if [[ \${COMP_WORDS[COMP_CWORD-1]} == --list ]]; then
    # Piped --list prints the verdict first, then the command. Skip operators like >.
    words=$(howtoundo --list | awk '$2 ~ /^[[:alnum:]][[:alnum:]_.+-]*$/ && !seen[$2]++ {print $2}')
  fi
  COMPREPLY=( $(compgen -W "$words" -- "\${COMP_WORDS[COMP_CWORD]}" || true) )
}
complete -F _howtoundo howtoundo`,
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
    howtoundo (history | where command != "htu" | last | get command)
  } else {
    howtoundo ...$rest
  }
}`,
  powershell: String.raw`function htu {
  if ($args.Count -gt 0) {
    howtoundo --powershell @args
  } else {
    $last = (Get-History -Count 1).CommandLine
    if ($last) {
      if ($PSVersionTable.PSVersion -lt [version]'7.3' -or $PSNativeCommandArgumentPassing -eq 'Legacy') {
        $last = $last -replace '(\\*)"', '$1$1\"'
      }
      howtoundo --powershell $last
    }
  }
}`,
};
