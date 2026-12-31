import json,sys,math,random,statistics as s
d=sys.argv[1]+'/';random.seed(1)
R=lambda b:[json.loads(x) for x in open(d+b+'.jsonl') if x.strip()][3:]
p95=lambda v:sorted(v)[math.ceil(.95*len(v))-1]
G={'A':['A1','A2','A3','A4'],'B':['B1','B2','B3','B4'],'C':['C1','C2'],'D':['D1','D2']}
F={b:[x['form'] for x in R(b)] for g in G.values() for b in g}
for b,v in F.items(): print(b,R(b)[0]['build'],'n',len(v),'median %.1f p95 %.1f'%(s.median(v),p95(v)))
def ci(f,g,h=None,n=5000):
    o=[]
    for _ in range(n):
        x=[[random.choice(F[b]) for _ in F[b]] for b in random.choices(G[g],k=len(G[g]))];x=sum(x,[])
        if h: y=[[random.choice(F[b]) for _ in F[b]] for b in random.choices(G[h],k=len(G[h]))];o.append(f(sum(y,[]))/f(x))
        else:o.append(f(x))
    o.sort();return o[int(.025*n)],o[int(.975*n)]
al=lambda g:sum((F[b] for b in G[g]),[])
for g in G: print(g,'n',len(al(g)),'median %.1f [%.1f-%.1f]'%(s.median(al(g)),*ci(s.median,g)),'p95 %.1f [%.1f-%.1f]'%(p95(al(g)),*ci(p95,g)))
for x,y in ('AB','CD'):
  for n,f in(('median',s.median),('p95',p95)): print(y+'/'+x,n,'%.2f [%.2f-%.2f]'%(f(al(y))/f(al(x)),*ci(f,x,y)))
print('AB halves median', *['%.2f'%(s.median(F[b1]+F[b2])/s.median(F[a1]+F[a2])) for a1,a2,b1,b2 in(('A1','A2','B1','B2'),('A3','A4','B3','B4'))], 'p95', *['%.2f'%(p95(F[b1]+F[b2])/p95(F[a1]+F[a2])) for a1,a2,b1,b2 in(('A1','A2','B1','B2'),('A3','A4','B3','B4'))])
F={b:[x['match']-x['form'] for x in R(b) if 'match' in x] for b in G['B']};F2=al('B')
print('B match-form n',len(F2),'median %.1f [%.1f-%.1f]'%(s.median(F2),*ci(s.median,'B')),'p95 %.1f [%.1f-%.1f]'%(p95(F2),*ci(p95,'B')),{b:round(s.median(v)) for b,v in F.items() if v})
