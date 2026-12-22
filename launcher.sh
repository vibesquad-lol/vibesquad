#!/bin/sh
# Runs the vibesquad helper with a Node that is new enough. It remembers the one it found and looks again if that one is
# gone or no longer starts. Claude Code runs this for every hook, so a hook never says a word or fails when something
# here is missing.

needed=22
node=
too_old=
from_path=

# A project can set these. They make Node load other code, trust any server, or write down what it sends. What some
# workplaces need to reach the internet stays: NODE_EXTRA_CA_CERTS, NODE_USE_SYSTEM_CA and the proxy settings.
unset NODE_OPTIONS NODE_PATH NODE_TLS_REJECT_UNAUTHORIZED NODE_DEBUG NODE_DEBUG_NATIVE NODE_V8_COVERAGE NODE_COMPILE_CACHE \
  NODE_REDIRECT_WARNINGS OPENSSL_CONF OPENSSL_MODULES
# This script's own programs come from the system. The path it was given is only for finding Node and for the helper.
given_path=${PATH-}
PATH=/usr/bin:/bin:/usr/sbin:/sbin

# The braces below are for a program that crashes: on Linux the shell itself then says so, outside the $( ).

# Takes $1 if it is a new enough Node. A version manager's node can be a stand-in that picks another version in each
# folder, so this asks it for the real one.
try() {
  [ -x "$1" ] && [ ! -d "$1" ] || return 1
  { answer=$(PATH=$given_path "$1" -p 'process.versions.node + " " + process.execPath' </dev/null); } 2>/dev/null || return 1
  version=${answer%% *}
  path=${answer#* }
  # npx removes its own folder after a while.
  case $path in */node_modules/*) return 1 ;; esac
  [ "${version%%.*}" -ge "$needed" ] 2>/dev/null || {
    too_old="$too_old$version
"
    return 1
  }
  # Homebrew removes a version's own folder when it updates, and keeps a link to the newest.
  case $path in */Cellar/*/bin/node)
    formula=${path#*/Cellar/}
    lasting=${path%%/Cellar/*}/opt/${formula%%/*}/bin/node
    [ ! -x "$lasting" ] || path=$lasting ;;
  esac
  node=$path
}

# The newest version in a folder of versions named v22.1.0. $2 is where node is inside each.
try_versions() {
  for name in $(ls "$1" 2>/dev/null | grep '^v[0-9]' | sed 's/^v//' | sort -t. -k1,1nr -k2,2nr -k3,3nr); do
    if [ "${name%%.*}" -ge "$needed" ] 2>/dev/null; then
      try "$1/v$name/$2" && return 0
    else
      too_old="$too_old$name
"
    fi
  done
  return 1
}

# Leaves out a project's own programs, and folders that depend on where this was started.
try_path() {
  set -f
  old_ifs=$IFS
  IFS=:
  for folder in $given_path; do
    IFS=$old_ifs
    case $folder/ in
      */node_modules/.bin/*) ;;
      /*) try "$folder/node" && from_path=yes && break ;;
    esac
  done
  IFS=$old_ifs
  set +f
  [ -n "$from_path" ]
}

try_usual_places() {
  for place in /opt/homebrew /usr/local /home/linuxbrew/.linuxbrew /usr; do
    for found in "$place/bin/node" "$place"/opt/node/bin/node "$place"/opt/node@*/bin/node; do
      try "$found" && return 0
    done
  done
  try_versions "${NVM_DIR:-${HOME-}/.nvm}/versions/node" bin/node && return 0
  for place in "${FNM_DIR:-${XDG_DATA_HOME:-${HOME-}/.local/share}/fnm}" "${HOME-}/Library/Application Support/fnm" "${HOME-}/.fnm"; do
    try_versions "$place/node-versions" installation/bin/node && return 0
  done
  return 1
}

# True when $1 starts and is new enough.
starts() {
  [ -x "$1" ] || return 1
  { version=$("$1" --version </dev/null); } 2>/dev/null || return 1
  version=${version#v}
  [ "${version%%.*}" -ge "$needed" ] 2>/dev/null
}

# For setup: prints the Node to use, or the versions that are too old. $2 is the Node that setup itself runs on.
if [ "${1-}" = find-node ]; then
  if try "${2-}" || try_path || try_usual_places; then
    printf '%s\n' "$node"
    exit 0
  fi
  printf '%s' "$too_old" | sort -u
  exit 1
fi

# Someone can have made a link to this, to have it on their path.
self=$0
case $self in */*) ;; *) self=./$self ;; esac
while [ -L "$self" ]; do
  target=$(readlink "$self")
  case $target in /*) self=$target ;; *) self=${self%/*}/$target ;; esac
done
home=$(CDPATH= cd -- "${self%/*}/.." 2>/dev/null && pwd)
# An empty or a wrong name here would make the paths below someone else's.
case $home in
  /*/.vibesquad) ;;
  *)
    [ "${1-}" != hook ] || exit 0
    echo "This has to be in a folder named .vibesquad. To put vibesquad back, run: npx vibesquad.lol" >&2
    exit 1 ;;
esac
export VIBESQUAD_HOME="$home"
marker=$home/.made-by-vibesquad

# While a version is being replaced by a new build of the same version, it is under .old for a moment. An uninstall that
# was stopped can go on with any version that is left.
app=
for folder in "$home/current" "$home"/versions/*.old "$home"/versions/*; do
  case $folder in
    */current) ;;
    # What a link goes to is someone else's.
    *) [ ! -L "$home/versions" ] && [ ! -L "$folder" ] || continue ;;
  esac
  case $folder in *.old | */current) ;; *) [ "${1-}" = uninstall ] || continue ;; esac
  [ -f "$folder/cli.mjs" ] && app=$folder && break
done

remember() {
  [ -f "$marker" ] || return 0
  [ -L "$home/node" ] || [ ! -e "$home/node" ] || return 0
  # With a link to a folder, `mv` would put the new link in that folder.
  [ ! -d "$home/node" ] || return 0
  ln -s "$node" "$home/node.$$" 2>/dev/null && mv -f "$home/node.$$" "$home/node" 2>/dev/null ||
    rm -f "${home:?}/node.$$" 2>/dev/null
}

run_hook() {
  { answer=$(PATH=$given_path "$node" "$app/hook.mjs" "$@"); } 2>/dev/null || return 1
  [ -z "$answer" ] || printf '%s\n' "$answer"
}

if [ "${1-}" = hook ]; then
  [ -n "$app" ] || exit 0
  node=$home/node
  if [ -x "$node" ]; then
    run_hook "$@" && exit 0
    starts "$node" && exit 0
  fi
  # A hook runs with the path of whatever project the agent is in, so a Node from there is used but not remembered.
  node=
  try_usual_places || try_path || exit 0
  [ -n "$from_path" ] || remember
  run_hook "$@"
  exit 0
fi

# Runs an agent's command, not from a project, and without a project's own programs, as in run.ts.
agent() (
  cd "${HOME:-/}" 2>/dev/null || cd /
  trusted=
  set -f
  IFS=:
  for folder in $given_path; do
    case $folder/ in */node_modules/.bin/*) ;; /*) trusted=$trusted$folder: ;; esac
  done
  PATH=$trusted/usr/bin:/bin
  export PATH
  "$@" </dev/null 2>/dev/null
)

# True when an agent's command answers --version with a version, as in claude.ts and antigravity.ts.
is_there() {
  { version=$(agent "$1" --version); } 2>/dev/null || return 1
  case $version in *[0-9].[0-9]*) ;; *) return 1 ;; esac
}

# What is still in the agents. An uninstall goes on without an agent that refuses, so this can't be taken for granted. As in
# uninstall.ts, an agent that isn't there has nothing in it, unless Claude Code keeps a copy of ours in its folder.
left_in_agents() {
  claude_copy=${CLAUDE_CONFIG_DIR:-${HOME-}/.claude}/plugins/cache/vibesquad
  if plugins=$(agent claude plugin list --json) && marketplaces=$(agent claude plugin marketplace list --json); then
    case $plugins in */.vibesquad/current/plugin/*)
      echo "The plugin in Claude Code. To remove it, run: claude plugin uninstall vibesquad@vibesquad" ;;
    esac
    case $marketplaces in */.vibesquad/current/plugin\"*)
      echo "Its entry in Claude Code's plugin marketplaces. To remove it, run: claude plugin marketplace remove vibesquad" ;;
    esac
  elif is_there claude || [ -e "$claude_copy" ] || [ -L "$claude_copy" ]; then
    echo "The plugin in Claude Code, because Claude Code didn't answer. To remove it, run: claude plugin marketplace remove vibesquad"
  fi
  is_there agy || return 0
  if ! in_agy=$(agent agy plugin list --json); then
    echo "The plugin in Antigravity. To remove it, run: agy plugin uninstall vibesquad"
    return 0
  fi
  case $in_agy in *'"name": "vibesquad"'*)
    echo "The plugin in Antigravity. To remove it, run: agy plugin uninstall vibesquad" ;;
  esac
}

# An uninstall that was stopped near its end has only these left. Folders are removed only when they are empty, and nothing
# is deleted through a link.
finish_uninstall() {
  owner=$(readlink "$home/setup.lock" 2>/dev/null)
  if [ -n "$owner" ] && kill -0 "$owner" 2>/dev/null; then
    echo "vibesquad is being set up or removed in another window. When that is done, run this again." >&2
    exit 1
  fi
  in_agents=$(left_in_agents)
  [ -L "$home/versions" ] || rmdir "${home:?}"/versions/[0-9]*.[0-9]*.[0-9]* "${home:?}/versions" 2>/dev/null
  for name in current node setup.lock; do
    [ ! -L "$home/$name" ] || rm -f "${home:?}/$name"
  done
  if [ ! -L "$home/bin" ]; then
    [ ! -f "$home/bin/vibesquad" ] || rm -f "${home:?}/bin/vibesquad"
    rmdir "${home:?}/bin" 2>/dev/null
  fi
  rm -f "${marker:?}"
  [ -L "$home" ] || rmdir "${home:?}" 2>/dev/null
  left=$(ls -A "$home" 2>/dev/null)
  if [ -n "$in_agents$left" ]; then
    echo "Most of vibesquad is gone. This is left:"
    [ -z "$in_agents" ] || printf '\n%s\n' "$in_agents"
    [ -z "$left" ] || printf '\nIn %s, because vibesquad did not put it there:\n%s\n' "$home" "$left"
    exit 1
  fi
  echo "vibesquad is off this computer."
  if is_there claude; then echo "If Claude Code is open, type /reload-plugins in it."; fi
  if is_there agy; then echo "If Antigravity is open, quit it and start it again."; fi
  exit 0
}

# True when nothing of ours has this name. A link isn't ours.
is_gone() { [ -L "$home/$1" ] || [ ! -e "$home/$1" ]; }

if [ -z "$app" ]; then
  if [ "${1-}" = uninstall ] && [ -f "$marker" ] && [ ! -L "$marker" ] && is_gone projects && is_gone keys && is_gone log; then
    finish_uninstall
  fi
  echo "Part of vibesquad is missing. To put it back, run: npx vibesquad.lol" >&2
  exit 1
fi
if starts "$home/node"; then
  node=$home/node
elif try_path || try_usual_places; then
  remember
else
  echo "vibesquad needs Node $needed or newer, and couldn't find it. Get it from https://nodejs.org, then try again." >&2
  exit 1
fi
PATH=$given_path
export PATH
# With a proxy, Node 22 says after every command that its own support for one is new.
exec "$node" --disable-warning=UNDICI-EHPA "$app/cli.mjs" "$@"
