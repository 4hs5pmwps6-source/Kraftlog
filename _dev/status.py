#!/usr/bin/env python3
"""Berechnet den aktuellen Bau-Status für die Fortschrittsseite (Dokument build/status).

Aufruf:  python3 status.py            -> gibt das komplette Dokument als JSON aus (für db_write merge)
         python3 status.py --set K=V  -> setzt Einstellungen im Zustand (z. B. parallel=4, force.12=active)
Zustand: status-state.json (Vorherige Schrittzustände, Verlauf, Overrides).
"""
import json, glob, os, sys, time, datetime, re

BASE = '/root/.claude/projects/-home-user/2e57b0b1-6af1-5cc0-9fcc-33f788d18a0c'
STATE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'status-state.json')
BUILD_RUN = 'wf_7321e38e-bb7'

STEPS = [
    ('Grundgerüst & Design-System', 10, None, 0),
    ('Training & Pausentimer', 7, 'build:training', 30),
    ('Pläne & Plan-Assistent', 7, 'build:plans', 30),
    ('Claude-Trainer', 7, 'build:coach', 30),
    ('Ernährung & Kalorien', 7, 'build:nutrition', 30),
    ('Statistik & Diagramme', 7, 'build:stats', 30),
    ('Profil & Einrichtung', 7, 'build:profile', 30),
    ('Gesamttest auf simuliertem iPhone', 10, 'phase:Integrate', 30),
    ('Fehlerprüfung', 8, 'phase:Correctness', 30),
    ('Sicherheitsprüfung', 10, 'phase:Security', 45),
    ('Design-Feinschliff (hell & dunkel)', 10, 'phase:Design', 35),
    ('Schlussprüfung inkl. Offline-Betrieb', 6, 'phase:Verify', 25),
    ('Veröffentlichen auf GitHub Pages', 4, 'manual', 5),
]
SHORT = {
    'build:training': 'Training', 'build:plans': 'Pläne', 'build:coach': 'Claude-Trainer',
    'build:nutrition': 'Ernährung', 'build:stats': 'Statistik', 'build:profile': 'Profil',
    'phase:Integrate': 'Gesamttest', 'phase:Correctness': 'Fehlerprüfung', 'phase:Security': 'Sicherheitsprüfung',
    'phase:Design': 'Design', 'phase:Verify': 'Schlussprüfung', 'manual': 'Veröffentlichen',
}


def load_state():
    try:
        return json.load(open(STATE_FILE))
    except Exception:
        return {'prev': {}, 'log': [], 'force': {}, 'notes': {}, 'parallel': 2, 'dead': []}


def save_state(st):
    json.dump(st, open(STATE_FILE, 'w'), ensure_ascii=False, indent=1)


def ts(s):
    try:
        return datetime.datetime.fromisoformat(s.replace('Z', '+00:00')).timestamp()
    except Exception:
        return None


def read_lines(path):
    out = []
    try:
        with open(path, errors='ignore') as f:
            for line in f:
                try:
                    out.append(json.loads(line))
                except Exception:
                    pass
    except Exception:
        pass
    return out


def tail_records(path, n=60):
    """Liest die letzten n JSON-Zeilen effizient (Dateien können groß sein)."""
    try:
        size = os.path.getsize(path)
        with open(path, 'rb') as f:
            chunk = min(size, 600_000)
            f.seek(size - chunk)
            data = f.read().decode('utf-8', 'ignore').splitlines()
        recs = []
        for line in data[-n:]:
            try:
                recs.append(json.loads(line))
            except Exception:
                pass
        return recs
    except Exception:
        return []


def first_ts(path):
    try:
        with open(path, errors='ignore') as f:
            for line in f:
                try:
                    d = json.loads(line)
                except Exception:
                    continue
                t = ts(d.get('timestamp', '') or '')
                if t:
                    return t
    except Exception:
        pass
    return os.path.getmtime(path)


def phrase(tool, inp):
    inp = inp or {}
    fp = os.path.basename(str(inp.get('file_path') or inp.get('path') or ''))
    if tool == 'Bash':
        c = str(inp.get('command', ''))
        if 'e2e' in c: return 'führt den Gesamttest aus'
        if 'shot.mjs' in c or 'playwright' in c.lower(): return 'prüft Bildschirme auf simuliertem iPhone'
        if 'node --check' in c: return 'prüft den Code auf Fehler'
        if re.search(r'\b(grep|rg|find)\b', c): return 'durchsucht den Code'
        if 'git ' in c: return 'sichert den Stand'
        return 'führt Prüfbefehle aus'
    if tool == 'Write': return f'schreibt {fp}' if fp else 'schreibt Code'
    if tool == 'Edit': return f'überarbeitet {fp}' if fp else 'überarbeitet Code'
    if tool == 'Read':
        if fp.endswith('.png'): return 'begutachtet einen Screenshot'
        return f'liest {fp}' if fp else 'liest Code'
    if tool in ('Grep', 'Glob'): return 'durchsucht den Code'
    if tool == 'StructuredOutput': return 'schreibt den Abschlussbericht'
    return 'arbeitet'


def agent_info(meta_path, journals, dead):
    meta = json.load(open(meta_path))
    aid = os.path.basename(meta_path)[len('agent-'):-len('.meta.json')]
    jsonl = meta_path[:-len('.meta.json')] + '.jsonl'
    run = os.path.basename(os.path.dirname(meta_path))
    label = meta.get('description', '') or ''
    ph = meta.get('workflowPhase')
    key = None
    if label.startswith('build:'):
        key = label
    elif ph and run != BUILD_RUN and run.startswith('wf_'):
        key = 'phase:' + ph
    if not key or not os.path.exists(jsonl):
        return None
    recs = tail_records(jsonl)
    started = first_ts(jsonl)
    last_t = os.path.getmtime(jsonl)
    finished = aid in journals
    if not finished and not run.startswith('wf_'):
        # Hintergrund-Agent: fertig, wenn die letzte Assistenz-Nachricht ohne Werkzeugaufruf endet
        for d in reversed(recs):
            m = d.get('message')
            if d.get('type') == 'assistant' and isinstance(m, dict):
                c = m.get('content') if isinstance(m.get('content'), list) else []
                finished = m.get('stop_reason') == 'end_turn' or any(
                    isinstance(b, dict) and b.get('type') == 'tool_use' and b.get('name') == 'SubagentHandback' for b in c)
                break
    act = None
    for d in reversed(recs):
        m = d.get('message')
        if d.get('type') == 'assistant' and isinstance(m, dict) and isinstance(m.get('content'), list):
            tus = [b for b in m['content'] if isinstance(b, dict) and b.get('type') == 'tool_use']
            if tus:
                act = phrase(tus[-1].get('name'), tus[-1].get('input'))
                break
    return {'id': aid, 'key': key, 'started': started, 'last': last_t, 'finished': finished,
            'dead': aid in dead, 'activity': act or 'arbeitet'}


def collect(st):
    journals = set()
    for j in glob.glob(BASE + '/subagents/**/journal.jsonl', recursive=True):
        for d in read_lines(j):
            if d.get('type') == 'result' and d.get('agentId'):
                journals.add(d['agentId'])
    agents = []
    for mp in glob.glob(BASE + '/subagents/**/agent-*.meta.json', recursive=True):
        try:
            a = agent_info(mp, journals, set(st.get('dead', [])))
        except Exception:
            a = None
        if a:
            agents.append(a)
    return agents


def usage_total():
    files = glob.glob(BASE + '.jsonl') + glob.glob(BASE + '/**/*.jsonl', recursive=True)
    best = {}
    for f in files:
        for d in read_lines(f):
            m = d.get('message')
            if not isinstance(m, dict) or not m.get('usage'):
                continue
            key = (m.get('id') or id(d), f)
            u = m['usage']
            prev = best.get(key)
            if prev is None or u.get('output_tokens', 0) >= prev.get('output_tokens', 0):
                best[key] = u
    return sum(u.get('output_tokens', 0) for u in best.values())


def berlin(t):
    # Dezember: MEZ = UTC+1
    return datetime.datetime.fromtimestamp(t, datetime.timezone(datetime.timedelta(hours=1)))


def round15(dt):
    m = (dt.minute + 7) // 15 * 15
    return dt.replace(minute=0, second=0, microsecond=0) + datetime.timedelta(minutes=m)


def main():
    st = load_state()
    for arg in sys.argv[1:]:
        if arg.startswith('--set'):
            continue
        if '=' in arg:
            k, v = arg.split('=', 1)
            if k.startswith('force.'):
                if v == 'auto': st['force'].pop(k[6:], None)
                else: st['force'][k[6:]] = v
            elif k.startswith('note.'):
                if v: st['notes'][k[5:]] = v
                else: st['notes'].pop(k[5:], None)
            elif k == 'dead':
                st.setdefault('dead', []).append(v)
            elif k == 'log':
                st['log'].append({'t': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z'), 'text': v})
            elif k == 'parallel':
                st['parallel'] = int(v)
            elif k == 'eta':
                st['eta'] = v
    now = time.time()
    agents = [a for a in collect(st) if not a['dead']]
    by = {}
    for a in agents:
        by.setdefault(a['key'], []).append(a)

    keys = [s[2] for s in STEPS]
    states, notes, elapsed = [], [], []
    phase_keys = [k for k in keys if k and k.startswith('phase:')]
    for i, (name, w, key, exp) in enumerate(STEPS):
        state, note, el = 'todo', '', 0
        if key is None:
            state = 'done'
        elif key in by:
            ags = by[key]
            running = [a for a in ags if not a['finished'] and now - a['last'] < 20 * 60]
            if key.startswith('build:'):
                if any(a['finished'] for a in ags) and not running:
                    state = 'done'
                elif running:
                    state = 'active'
            else:
                later = phase_keys[phase_keys.index(key) + 1:]
                if running:
                    state = 'active'
                elif any(k in by for k in later) or st['force'].get(str(i)) == 'done':
                    state = 'done'
                else:
                    state = 'active'  # zwischen zwei Agenten derselben Phase
            if state == 'active':
                el = (now - min(a['started'] for a in ags)) / 60
                cur = max(running or ags, key=lambda a: a['last'])
                note = cur['activity'][0].upper() + cur['activity'][1:]
        f = st['force'].get(str(i))
        if f in ('done', 'active', 'todo'):
            state = f
            if f == 'active' and str(i) in st.get('started', {}):
                el = (now - st['started'][str(i)]) / 60
        if st['notes'].get(str(i)):
            note = st['notes'][str(i)]
        states.append(state); notes.append(note); elapsed.append(el)

    # Verlauf: Übergänge protokollieren
    prev = st.get('prev', {})
    stamp = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')
    for i, (name, *_r) in enumerate(STEPS):
        p, s = prev.get(str(i)), states[i]
        if p is not None and p != s:
            if s == 'done': st['log'].append({'t': stamp, 'text': f'{name}: fertig'})
            elif s == 'active': st['log'].append({'t': stamp, 'text': f'{name}: gestartet'})
        if s == 'active' and p != 'active':
            st.setdefault('started', {})[str(i)] = now
    st['prev'] = {str(i): s for i, s in enumerate(states)}
    st['log'] = st['log'][-40:]

    # Prozent
    pct = 0.0
    for i, (name, w, key, exp) in enumerate(STEPS):
        if states[i] == 'done': pct += w
        elif states[i] == 'active' and exp: pct += w * min(0.85, elapsed[i] / exp)
    pct = round(pct)

    # Restzeit (Minuten)
    P = max(1, int(st.get('parallel', 2)))
    build_rem = 0.0
    for i in range(1, 7):
        if states[i] == 'active': build_rem += max(5, STEPS[i][3] - elapsed[i])
        elif states[i] == 'todo': build_rem += STEPS[i][3]
    rem = build_rem / P
    # Längster laufender Bau begrenzt nach unten
    act_b = [max(5, STEPS[i][3] - elapsed[i]) for i in range(1, 7) if states[i] == 'active']
    if act_b: rem = max(rem, max(act_b))
    for i in range(7, len(STEPS)):
        if states[i] == 'active': rem += max(5, STEPS[i][3] - elapsed[i])
        elif states[i] == 'todo': rem += STEPS[i][3]
    if all(s == 'done' for s in states):
        eta = 'Fertig! 🎉'
        pct = 100
    elif st.get('eta'):
        eta = st['eta']
    else:
        lo, hi = round15(berlin(now + rem * 60 * 0.9)), round15(berlin(now + rem * 60 * 1.25))
        if hi <= lo: hi = lo + datetime.timedelta(minutes=15)
        eta = f'Voraussichtlich fertig gegen {lo:%H:%M}–{hi:%H:%M} Uhr'

    active_names = [SHORT.get(STEPS[i][2], STEPS[i][0]) for i, s in enumerate(states) if s == 'active']
    if not active_names:
        current = 'Fertig – die App ist online.' if pct >= 100 else 'Kurze Pause zwischen zwei Schritten'
    elif len(active_names) == 1:
        i = states.index('active')
        current = f'{STEPS[i][0]} – {notes[i]}' if notes[i] else STEPS[i][0]
    else:
        current = 'Parallel in Arbeit: ' + ', '.join(active_names)

    out_tokens = usage_total()
    doc = {
        'percent': pct,
        'eta': eta,
        'current': current,
        'updatedAt': stamp,
        'steps': [{'name': STEPS[i][0], 'state': states[i], 'note': notes[i]} for i in range(len(STEPS))],
        'log': st['log'][-12:],
        'usage': {
            'outputTokens': out_tokens,
            'estimateLow': 2500000,
            'estimateHigh': 4000000,
            'note': st.get('usageNote', 'Mit dem Max-Abo reicht Ihr Kontingent dafür sehr wahrscheinlich aus. Falls doch ein Limit erreicht wird, pausiert der Bau nur und läuft nach dem Zurücksetzen des Limits weiter – es geht nichts verloren.'),
        },
    }
    save_state(st)
    print(json.dumps(doc, ensure_ascii=False))


if __name__ == '__main__':
    main()
