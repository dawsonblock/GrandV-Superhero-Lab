#!/bin/zsh
set -eu
cd "${0:A:h}"
game_folder="../GrandV-assets"
host_app='../GrandV-Launcher-apple-silicon/$GrandV back-end host.app/Contents/MacOS/$GrandV back-end host'
host_pid=''
arena_pid=''
model_pid=''

finish() {
  if [[ -n "$arena_pid" ]]; then kill "$arena_pid" 2>/dev/null || true; fi
  if [[ -n "$model_pid" ]]; then kill "$model_pid" 2>/dev/null || true; fi
  if [[ -n "$host_pid" ]]; then kill "$host_pid" 2>/dev/null || true; fi
}
trap finish EXIT
trap 'exit 0' INT TERM HUP

ready() { curl -fsS --max-time 2 "$1" -o /dev/null 2>/dev/null; }
wait_for_service() {
  local url="$1" child="$2"
  for attempt in {1..100}; do
    if ready "$url"; then return 0; fi
    if ! kill -0 "$child" 2>/dev/null; then print -u2 "Could not start '$url'."; return 1; fi
    sleep 0.3
  done
  print -u2 "Timed out waiting for '$url'."
  return 1
}

ollama_bin="$(command -v ollama || true)"
if [[ -z "$ollama_bin" && -x /opt/homebrew/bin/ollama ]]; then ollama_bin=/opt/homebrew/bin/ollama; fi
if [[ -n "$ollama_bin" ]] && ! ready http://127.0.0.1:11434/api/tags; then
  OLLAMA_HOST=127.0.0.1:11434 "$ollama_bin" serve >/dev/null 2>&1 &
  model_pid=$!
fi

if ! ready http://localhost:8001/game.html; then
  "$host_app" --headless --folder "$game_folder" --port 8001 --no-open &
  host_pid=$!
  wait_for_service http://localhost:8001/game.html "$host_pid"
fi
if ! ready http://localhost:8003/arena-files/roster.json; then
  python3 -u lab_proxy.py &
  arena_pid=$!
  wait_for_service http://localhost:8003/arena-files/roster.json "$arena_pid"
fi
open -a 'Google Chrome' 'http://localhost:8003/arena'
if [[ -n "$arena_pid" || -n "$host_pid" || -n "$model_pid" ]]; then
  print 'Keep this Terminal window open while playing. Press Control-C to stop.'
  wait
fi
