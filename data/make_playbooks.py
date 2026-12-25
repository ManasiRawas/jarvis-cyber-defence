"""Turn MITRE's public Attack Flow incidents into ordered steps a network can see.
Source: center-for-threat-informed-defense/attack-flow (Apache-2.0)."""
import json,random,collections,re,sys
MAP={'TA0043':'scan','TA0001':'breakin','TA0006':'password','TA0007':'look','TA0008':'move','TA0011':'callhome','TA0009':'collect','TA0010':'steal','TA0040':'damage'}
D=json.load(open(sys.argv[1]))
skip=lambda k:k.startswith(('Example','OpenClaw','Mac Malware','SearchAwesome','MITRE NERVE'))
votes=collections.defaultdict(collections.Counter)
for v in D.values():
    for t,q,n in v['nodes'].values():
        if q and t: votes[q.split('.')[0]][t]+=1
def act(n):
    t,q,_=n
    if not t and q and votes[q.split('.')[0]]: t=votes[q.split('.')[0]].most_common(1)[0][0]
    return MAP.get(t)
def order(v,rng):
    ind=collections.Counter(); G=collections.defaultdict(list)
    for a,b in v['edges']: G[a].append(b); ind[b]+=1
    ready=[n for n in v['nodes'] if not ind[n]]; out=[]; seen=set(); 
    while ready or len(seen)<len(v['nodes']):
        if not ready: ready=[next(n for n in v['nodes'] if n not in seen)]   # break a loop
        n=ready.pop(); 
        if n in seen: continue
        seen.add(n); out.append(n); ch=G[n][:]; rng.shuffle(ch)
        for c in ch:
            ind[c]-=1
            if ind[c]<=0 and c not in seen: ready.append(c)
    s=[]
    for n in out:
        a=act(v['nodes'][n])
        if a and not(s and s[-1]==a and a not in('move',)): s.append(a)
    return s
fam=lambda k:re.split(r'[ (-]',k.replace('CISA AA22','AA22'))[0]
fams=sorted({fam(k) for k in D if not skip(k)}); random.Random(7).shuffle(fams)
test=set(fams[:9]); P=[]
for k,v in D.items():
    if skip(k): continue
    seqs=[]
    for s in range(6):
        q=order(v,random.Random(s))
        if len(q)>=4 and q not in seqs: seqs.append(q)
    if seqs: P.append({'name':k,'split':'test' if fam(k) in test else 'train','seqs':seqs})
json.dump(P,open('data/playbooks.json','w'),indent=0)
print(len(P),'incidents;',[p['name'] for p in P if p['split']=='test'])
for p in P[:4]: print(p['name'],p['seqs'][0])
