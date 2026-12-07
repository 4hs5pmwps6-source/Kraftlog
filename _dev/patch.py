#!/usr/bin/env python3
"""status.py ausführen und nur geänderte Felder (gegenüber last_written.json) als Merge-Patch ausgeben.
Danach wird last_written.json aktualisiert (bei fehlgeschlagenem Schreiben: --full nutzen)."""
import json, subprocess, sys, os
here = os.path.dirname(os.path.abspath(__file__))
args = [a for a in sys.argv[1:] if a != '--full']
doc = json.loads(subprocess.check_output([sys.executable, os.path.join(here, 'status.py'), *args]))
try:
    prev = {} if '--full' in sys.argv else json.load(open(os.path.join(here, 'last_written.json')))
except Exception:
    prev = {}
patch = {k: v for k, v in doc.items() if prev.get(k) != v}
json.dump(doc, open(os.path.join(here, 'last_written.json'), 'w'), ensure_ascii=False)
print(json.dumps(patch, ensure_ascii=False))
