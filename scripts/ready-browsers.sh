#!/usr/bin/env bash
# Makes the browsers installed on this Mac ready for `npm run browsers`, which signs in, saves and
# publishes in each at a release (docs/agents/release.md, ADR 0014). It takes a person through what
# only they can do: installing Google Chrome, or Google Chrome for Testing in its place, and Firefox
# where there is none, and allowing Safari to be driven, which asks for the password of an
# administrator of the Mac.
#
#   bash scripts/ready-browsers.sh
#
# Each browser is looked at first, by `npm run browsers -- --ready`, and again once something is
# done, so that this can be run again at any time, and does only what is left. It ends with 0 where
# all are ready, with 2 where something is still to be done, and with 1 where it had to stop.
set -euo pipefail

main() {

local here; here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
local answer="" left=()

tell() { printf '%s\n' "$@"; }
heading() { printf '\n%s\n%s\n' "$1" "${1//?/-}"; }
stop() { tell "" "$@" "Nothing more is done."; exit 1; }
wait_for_enter() {
  printf '\n%s ' "$1"
  read -r _ || stop "" "Nobody is here to answer. Run this in a terminal."
  printf '\n'
}

# look NAME asks whether the browser NAME can be driven, by starting it and ending it, and leaves
# what was answered in `answer`: 0 where it is ready, 2 where it waits for a person. Anything else is
# nothing a person mends here, so it is shown whole, and this stops.
look() {
  tell "Looking whether it is ready. It is started for a moment, once no other test runs on this Mac."
  local status=0
  # Safari opens a window, for which the person here has given their leave by going on.
  local leave=""
  if [[ $1 == safari ]]; then leave=1; fi
  answer=$(KONZILO_MAY_OPEN_SAFARI=$leave node "$here/browsers.js" --ready "$1") || status=$?
  # What it says first is which Node it runs on.
  answer=$(grep -v '^node: ' <<< "$answer" || true)
  tell "" "$answer"
  [[ $status == 0 || ( $status == 2 && $answer == *": waits for "* ) ]] || stop "It could not be driven, and neither an installation nor a password mends that."
  return "$status"
}

# installed NAME "Its name" ADDRESS [LINE]… has a browser installed from its maker's page, where it is
# not. Each LINE is said after that, such as another way.
installed() {
  heading "$2"
  if look "$1"; then tell "Nothing to do."; return; fi
  [[ $answer == *"waits for it to be installed"* ]] || stop "That is not known here."
  tell "" "The page it is downloaded from is opened now: $3" \
    "1. Download $2 there, open the file, and drag $2 to the folder Applications." \
    "2. Start $2 once from there, answer Open where macOS asks, and quit it again."
  open "$3" || tell "It could not be opened, so open that address yourself."
  if [[ $# -gt 3 ]]; then tell "" "${@:4}"; fi
  wait_for_enter "Press Enter once that is done."
  look "$1" || left+=("$2: install it, start it once and quit it")
}

# look_at_safari looks at Safari once none of the person's own runs.
look_at_safari() {
  until look safari; do
    [[ $answer == *"own Safari, which runs, to be quit"* ]] || return 2
    tell "" "Safari is driven only while you do not use it yourself, so yours has to be quit." \
      "What is lost with it: private windows, and what is written on a page and not sent. Save that first." \
      "Other windows can be opened again under History. To leave Safari as it is, press Ctrl-C, and run this another time."
    wait_for_enter "Quit Safari, with ⌘Q, and press Enter."
  done
}

command -v node > /dev/null || stop "There is no \`node\` here. Install Node, and run this again."
[[ -d "$here/../node_modules/playwright-core" ]] || stop "The packages of this repository are not installed. Run \`npm ci\` in it, and run this again."

tell "The browsers a release is checked in: Google Chrome, or Google Chrome for Testing where that is not installed, Firefox and Safari." \
  "Menus and settings are named in English here. On a Mac in another language they are in that language."
wait_for_enter "Press Enter to start, or Ctrl-C at any time to stop."

installed chrome "Google Chrome" "https://www.google.com/chrome/" \
  "Or leave Google Chrome out, and have Google Chrome for Testing, Google's build of it for programs to drive, which never updates itself. This fetches the newest, in a terminal of its own:" \
  "  npx @puppeteer/browsers install chrome@stable --path ~/.cache/puppeteer" \
  "Chrome as people have it is then not proved, and each check says so."
installed firefox "Firefox" "https://www.firefox.com/"

heading "Safari"
tell "To look at it, Safari opens a window of its own for a moment, now and after each step here. Leave it alone until it has closed."
wait_for_enter "Press Enter to let it."
if look_at_safari; then
  tell "Its remote automation is allowed already. Nothing to do."
elif [[ $answer != *"waits for its remote automation"* ]]; then
  stop "That is not known here."
else
  tell "" "Safari lets a program drive it only once an administrator of the Mac has allowed it." \
    "It is then driven in a window of its own, which knows nothing of your history or your sign-ins." \
    "Type your password below. Nothing is shown as you type."
  sudo safaridriver --enable || tell "It did not say that it is allowed."
  if ! look_at_safari; then
    tell "" "It can be allowed in Safari itself:" \
      "1. Open Safari, and choose Safari > Settings… in the menu bar." \
      "2. Under Advanced, tick 'Show features for web developers'." \
      "3. A tab Developer is there from then on: under Developer, tick 'Allow remote automation', and confirm." \
      "4. Quit Safari, with ⌘Q."
    wait_for_enter "Press Enter once that is done."
    look_at_safari || left+=("Safari: allow its remote automation, under Developer in its settings")
  fi
fi

if [[ ${#left[@]} == 0 ]]; then
  tell "" "All three browsers are ready."
else
  tell "" "Still to be done:"
  printf -- '- %s\n' "${left[@]}"
  tell "Run this again then."
  exit 2
fi

}

# The whole of it is read before any of it is run, so that a change of the file meanwhile harms nothing.
main; exit
