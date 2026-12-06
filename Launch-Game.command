#!/bin/zsh
set -e
cd "$(dirname "$0")"
if ! command -v python3 >/dev/null 2>&1; then
  echo "Python 3 is required to serve the included build. Install Python 3 or use npm run dev with Node installed."
  read -r "reply?Press Enter to close."
  exit 1
fi
if [[ ! -f out/index.html ]]; then
  echo "Compiled build missing. Run npm ci and npm run build first."
  read -r "reply?Press Enter to close."
  exit 1
fi
echo "Battle for the Shattered Teeth: http://127.0.0.1:3013"
echo "Keep this terminal open. Press Control-C to stop."
python3 -m http.server 3013 --bind 127.0.0.1 --directory out &
game_server_pid=$!
trap 'kill "$game_server_pid" 2>/dev/null || true' EXIT INT TERM
python3 - <<'READY'
import time, urllib.request
for _ in range(50):
    try:
        urllib.request.urlopen('http://127.0.0.1:3013', timeout=1)
        break
    except OSError:
        time.sleep(0.1)
else:
    raise SystemExit('Server could not start. Check whether port 3013 is in use.')
READY
kill -0 "$game_server_pid"
open "http://127.0.0.1:3013"
wait "$game_server_pid"
