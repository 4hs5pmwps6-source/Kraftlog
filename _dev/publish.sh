#!/bin/bash
# Veröffentlicht /home/user/kraftlog (ohne Dev-Dateien) auf main von 4hs5pmwps6-source/Kraftlog.
set -euo pipefail
REPO=/home/user/kraftlog-repo
APP=/home/user/kraftlog
cd "$REPO"
git fetch -q origin main || true
git checkout -q main
git reset -q --hard origin/main 2>/dev/null || true
# Alles außer .git und README.md entfernen, dann App hineinkopieren
find . -mindepth 1 -maxdepth 1 ! -name .git ! -name README.md -exec rm -rf {} +
(cd "$APP" && tar --exclude=.git --exclude='*.map' --exclude=node_modules -cf - .) | tar -xf -
touch .nojekyll
cp /tmp/claude-0/s/388964420771/scratchpad/README.md README.md
git add -A
if git diff --cached --quiet; then echo "nichts zu veröffentlichen"; exit 0; fi
git commit -q -m "KraftLog 1.0 veröffentlichen

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01VpipdwK3tY358CwvZb6PDD"
for i in 1 2 3 4; do git -c push.negotiate=true push -q origin main && break || sleep $((2**i)); done
git log --oneline -1
git checkout -q entwicklung
