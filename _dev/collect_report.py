import json, sys
B='/root/.claude/projects/-home-user/2e57b0b1-6af1-5cc0-9fcc-33f788d18a0c/subagents/agent-%s.jsonl'
aid=sys.argv[1]
cands=[]
for l in open(B%aid, errors='ignore'):
    try: d=json.loads(l)
    except Exception: continue
    m=d.get('message')
    if d.get('type')=='assistant' and isinstance(m,dict) and isinstance(m.get('content'),list):
        for b in m['content']:
            if not isinstance(b,dict): continue
            if b.get('type')=='tool_use' and b.get('name')=='SubagentHandback':
                cands.append(str((b.get('input') or {}).get('message','')))
            elif b.get('type')=='text' and b.get('text','').strip():
                cands.append(b['text'])
rep=None
for t in reversed(cands):
    i,j=t.find('{'),t.rfind('}')
    if i<0: continue
    try:
        r=json.loads(t[i:j+1])
        if 'area' in r: rep=r; break
    except Exception: pass
reps=json.load(open('reports.json'))
reps[rep['area'].split()[0].lower()]=rep
json.dump(reps,open('reports.json','w'),ensure_ascii=False,indent=1)
print('saved',rep['area'].split()[0],'->',sorted(reps))
