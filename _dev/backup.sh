#!/bin/bash
# Sichert den aktuellen Stand von /home/user/kraftlog (+ Dev-Tools) in den Branch 'entwicklung'.
set -e
cd /home/user/kraftlog-repo
git checkout -q entwicklung
find . -mindepth 1 -maxdepth 1 ! -name .git ! -name README.md -exec rm -rf {} +
(cd /home/user/kraftlog && tar --exclude=.git -cf - .) | tar -xf -
mkdir -p _dev && (cd /home/user/kraftlog-dev && tar -cf - .) | tar -C _dev -xf -
git add -A
if git diff --cached --quiet; then echo "keine Änderungen"; exit 0; fi
git commit -qm "Zwischenstand (in Arbeit)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01VpipdwK3tY358CwvZb6PDD"
git -c push.negotiate=true push -q origin entwicklung 2>&1 | grep -v -i negotiation || true
git log --oneline -1
