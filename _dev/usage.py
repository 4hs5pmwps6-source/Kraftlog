# Summiert die Token-Nutzung dieser Sitzung inkl. aller Workflow-/Agenten-Protokolle.
import json, glob
base = '/root/.claude/projects/-home-user/2e57b0b1-6af1-5cc0-9fcc-33f788d18a0c'
files = glob.glob(base + '.jsonl') + glob.glob(base + '/**/*.jsonl', recursive=True)
best = {}
for f in files:
    for line in open(f, errors='ignore'):
        try: d = json.loads(line)
        except Exception: continue
        m = d.get('message')
        if not isinstance(m, dict) or not m.get('usage'): continue
        key = (m.get('id') or id(d), f)
        u = m['usage']
        prev = best.get(key)
        if prev is None or u.get('output_tokens', 0) >= prev.get('output_tokens', 0): best[key] = u
tot = {'out': 0, 'in': 0, 'cache_read': 0, 'cache_write': 0}
for u in best.values():
    tot['out'] += u.get('output_tokens', 0); tot['in'] += u.get('input_tokens', 0)
    tot['cache_read'] += u.get('cache_read_input_tokens', 0); tot['cache_write'] += u.get('cache_creation_input_tokens', 0)
print(json.dumps(tot))
