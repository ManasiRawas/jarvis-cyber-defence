import json,numpy as np,torch
T,N,F,A=48,28,15,9
def load(path):
    X=torch.from_numpy(np.fromfile(path+'.x.bin',dtype=np.int16).reshape(-1,T,N,F).copy())
    M=[json.loads(l) for l in open(path+'.meta.ndjson')]; B=len(M)
    d=dict(x=X,mask=torch.zeros(B,N),s=torch.zeros(B,N,12),reach=torch.zeros(B,N,N,dtype=torch.bool),flag=torch.zeros(B,T,N,2,dtype=torch.bool),
      comp=torch.zeros(B,T,N,dtype=torch.bool),holds=torch.zeros(B,T,N,dtype=torch.bool),creds=torch.zeros(B,T,dtype=torch.bool),on=torch.zeros(B,T,dtype=torch.bool),
      na=torch.full((B,T,4),-1),nt=torch.zeros(B,T,4,dtype=torch.long),nok=torch.zeros(B,T,4),cur=torch.full((B,T),-1),lost=torch.zeros(B,T,3),last=torch.zeros(B,T,dtype=torch.bool))
    ad=[]
    for b,m in enumerate(M):
        n=m['n']; d['mask'][b,:n]=1
        for i,(ty,fa,v,w) in enumerate(m['h']): d['s'][b,i,ty]=1; d['s'][b,i,9:]=torch.tensor([fa,v,w])
        r=torch.tensor(m['reach']); d['reach'][b].view(-1)[r]=True
        for t,i,k in m['flags']: d['flag'][b,t:,i,k]=True      # the defender knows what was blocked
        for t,c in enumerate(m['comp']): d['comp'][b,t,c]=True
        ev=m['ev']
        for t0,t1,a,tg,fr,ok in ev:
            d['cur'][b,t0:t1+1]=a
            if ok and a==6: d['holds'][b,t1:,tg]=True
            if ok and a==2: d['creds'][b,t1:]=True
        for k,e in enumerate(ev):
            lo=ev[k-1][0] if k else max(0,e[0]-3)
            for q in range(4):
                if k+q<len(ev): d['na'][b,lo:e[0],q]=ev[k+q][2]; d['nt'][b,lo:e[0],q]=ev[k+q][3]; d['nok'][b,lo:e[0],q]=ev[k+q][5]
            if k: d['last'][b,min(ev[k-1][1],T-1)]=ev[k-1][1]<e[0]   # the previous move has just finished
        if ev: d['on'][b,ev[0][0]:]=True
        if m['lost']>=0:
            for q,hz in enumerate((5,10,20)): d['lost'][b,max(0,m['lost']-hz):m['lost']+1,q]=1
            d['on'][b,m['lost']+1:]=True
        ad+= [(b,*e) for e in m['admin']]
    ad=torch.tensor(ad); d['ad']=ad; o=torch.searchsorted(ad[:,0].contiguous(),torch.arange(B+1)); d['ado']=o
    d['meta']=M; return d
def batch(d,ix):
    b={k:v[ix] for k,v in d.items() if k not in('ad','ado','meta')}
    A_=torch.zeros(len(ix),T,N,N)
    for q,i in enumerate(ix.tolist()):
        e=d['ad'][d['ado'][i]:d['ado'][i+1]]; A_[q,e[:,1],e[:,2],e[:,3]]=torch.log1p(e[:,4].float())
    b['adm']=A_; b['x']=b['x'].float()/1000; return b
