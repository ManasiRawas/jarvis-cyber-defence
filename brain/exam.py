"""The exam. Every test company is new to the brain; two of the three sets also use real incidents it never trained on."""
import sys,json; sys.path.insert(0,'brain')
import numpy as np; from data import *; from model import Brain
from sklearn.linear_model import LogisticRegression; from sklearn.metrics import roc_auc_score
net=Brain(); net.load_state_dict(torch.load('brain/brain.pt')); net.eval()
def rows(d,lim=None):
    b_,t_=torch.nonzero(d['last']&(d['na'][:,:,0]>=0),as_tuple=True); return b_[:lim],t_[:lim]
def flat(d,b,t):
    x=d['x'][b,t].float()/1000; p=d['x'][b,(t-1).clamp(min=0)].float()/1000; m=d['mask'][b].unsqueeze(-1); s=torch.cat([d['s'][b],d['flag'][b,t].float()],-1)
    return x,p,m,s
def lrfit(d):
    b,t=rows(d,9000); x,p,m,s=flat(d,b,t); G=torch.cat([(x*m).max(1)[0],(x*m).sum(1)/m.sum(1),(p*m).max(1)[0]],-1).numpy()
    A=LogisticRegression(max_iter=600,C=.3).fit(G,d['na'][b,t,0].numpy())
    y=torch.zeros(len(b),N); y[torch.arange(len(b)),d['nt'][b,t,0]]=1; k=(m.squeeze(-1)>0); k&=(torch.rand(len(b),N)<.25)|(y>0)
    z=torch.cat([x,p,s],-1); W=LogisticRegression(max_iter=400,C=.3).fit(z[k].numpy(),y[k].numpy()); return A,W
tr=load('data/train'); A,W=lrfit(tr)
cnt=np.ones((9,9)); 
for m in tr['meta']:
    for e,f in zip(m['ev'],m['ev'][1:]): cnt[e[2],f[2]]+=1
usual=cnt/cnt.sum(1,keepdims=True)
def top(P,y,k): return float((np.argsort(-P,1)[:,:k]==y[:,None]).any(1).mean())
def joint(PA,PW,ya,yw,k):      # PA: B,9  PW: B,9,N (place given move)
    J=(PA[:,:,None]*PW).reshape(len(ya),-1); return top(J,ya*N+yw,k)
R={}
for name in ('new_companies','unseen_incidents','aurelia'):
    d=load('data/'+name); b,t=rows(d); ya=d['na'][b,t,0].numpy(); yw=d['nt'][b,t,0].numpy(); P=[];Q=[];on=[];own=[];y_on=[];y_own=[]; warn=[]
    with torch.no_grad():
        for i in range(0,len(d['meta']),64):
            ix=torch.arange(i,min(i+64,len(d['meta']))); q=batch(d,ix); st=net.start(len(ix),N); O=[]
            for u in range(T):
                stat=torch.cat([q['s'],q['flag'][:,u].float()],-1); st=net.watch(st,q['x'][:,u],stat,q['reach'],q['adm'][:,u],q['mask']); be=net.beliefs(st); O.append(be['on'].sigmoid()); own.append(be['comp'].sigmoid()[q['mask']>0]); y_own.append(q['comp'][:,u][q['mask']>0]); k=(q['last'][:,u]&(q['na'][:,u,0]>=0)).nonzero()[:,0]
                if len(k):
                    a=net.action(st[1])[k].softmax(1); w=torch.stack([net.target((st[0][k],st[1][k]),torch.full((len(k),),c),stat[k],q['mask'][k]).softmax(1) for c in range(9)],1)
                    for z in range(len(k)): P.append((int(ix[k[z]]),u,a[z].numpy(),w[z].numpy()))
            warn.append(torch.stack(O,1))
    P.sort(key=lambda r:r[:2]); assert [(p[0],p[1]) for p in P]==list(zip(b.tolist(),t.tolist())); PA=np.stack([p[2] for p in P]); PW=np.stack([p[3] for p in P])
    x,p,m,s=flat(d,b,t); G=torch.cat([(x*m).max(1)[0],(x*m).sum(1)/m.sum(1),(p*m).max(1)[0]],-1).numpy(); LA=np.zeros((len(ya),9)); LA[:,A.classes_]=A.predict_proba(G)
    LW=W.decision_function(torch.cat([x,p,s],-1).reshape(-1,44).numpy()).reshape(-1,N); LW[m.squeeze(-1).numpy()==0]=-1e9; LW9=np.repeat(np.exp(LW-LW.max(1,keepdims=True))[:,None],9,1); LW9/=LW9.sum(2,keepdims=True)
    truecur=np.array([[e for e in d['meta'][i]['ev'] if e[0]<=u][-1][2] for i,u in zip(b.tolist(),t.tolist())]); UA=usual[truecur]
    warn=torch.cat(warn).numpy(); att=np.array([len(z['ev'])>0 for z in d['meta']]); first=np.array([z['ev'][0][0] if z['ev'] else 99 for z in d['meta']]); hot=(warn[:,1:]>.8)&(warn[:,:-1]>.8)
    fa=[bool(h[:max(0,f-1)].any()) for h,f in zip(hot,first)]; delay=[int(np.argmax(h[max(0,f-1):])+max(0,f-1)+1-f) if h[max(0,f-1):].any() else None for h,f in zip(hot[att],first[att])]
    own=torch.cat(own).numpy(); y_own=torch.cat(y_own).numpy()
    R[name]=dict(attacks=int(att.sum()),predictions=len(ya),
      jarvis=dict(move1=top(PA,ya,1),move3=top(PA,ya,3),place1=float((np.argmax((PA[:,:,None]*PW).sum(1),1)==yw).mean()),place3=top((PA[:,:,None]*PW).sum(1),yw,3),both1=joint(PA,PW,ya,yw,1),both3=joint(PA,PW,ya,yw,3)),
      simple=dict(move1=top(LA,ya,1),move3=top(LA,ya,3),place1=top(LW,yw,1),place3=top(LW,yw,3),both1=joint(LA,LW9,ya,yw,1),both3=joint(LA,LW9,ya,yw,3)),
      habit_told_the_truth=dict(move1=top(UA,ya,1),move3=top(UA,ya,3)),
      warn=dict(caught=float(np.mean([v is not None for v in delay])),median_minutes=float(np.median([v for v in delay if v is not None])),false_alarm_48min=float(np.mean(hot[~att].any(1))) if (~att).any() else None),
      owned=dict(auc=float(roc_auc_score(y_own,own)),precision=float(y_own[own>.5].mean()),recall=float((own[y_own>0]>.5).mean())))
    print(name,json.dumps(R[name],indent=0),flush=True)
json.dump(R,open('data/exam.json','w'),indent=1)
