import json,glob
R=sum((json.load(open(f)) for f in glob.glob('data/duel_*.json')),[]); W=['nobody','simple alarm','countermove','countermove, 3 min late']; out={'attacks':sum(r['bad'] for r in R if r['who']=='nobody'),'quiet_days':sum(not r['bad'] for r in R if r['who']=='nobody'),'lost':{},'wrong':{},'quiet':{},'people_minutes':{},'blocks':{}}
for w in W:
    A=[r for r in R if r['who']==w and r['bad']]; Q=[r for r in R if r['who']==w and not r['bad']]; b=sum(r['blocks'] for r in A)
    out['lost'][w]=sum(r['lost'] for r in A)/len(A); out['wrong'][w]=sum(r['wrong'] for r in A)/b if b else 0; out['quiet'][w]=sum(r['blocks']>0 for r in Q)/len(Q); out['people_minutes'][w]=sum(r['work'] for r in A)/len(A); out['blocks'][w]=b/len(A)
json.dump(out,open('data/duel.json','w'),indent=1); print(json.dumps(out,indent=1))
