import json,sys,math,statistics as s
d=sys.argv[1]
L=lambda f:[json.loads(x) for x in open(d+'/'+f) if x.strip()]
def p95(v): v=sorted(v); return v[math.ceil(.95*len(v))-1]
def r(n,v): print(f"{n}: n={len(v)} median {s.median(v):.1f} p95 {p95(v):.1f} max {max(v):.1f}"); return p95(v)
b=r('base form',[x['form'] for x in L('base.jsonl')]);a=L('after.jsonl')
f=r('after form',[x['form'] for x in a]); m=r('after match',[x['match'] for x in a if 'match' in x]); r('lookup',[x['ms'] for x in L('lookups.jsonl')])
print(f"form {f/b:.2f}x match {m/b:.2f}x")
