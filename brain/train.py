import sys,time,torch,torch.nn.functional as Fn
from data import *; from model import Brain
torch.manual_seed(1); torch.set_num_threads(2)
graph='--nograph' not in sys.argv; name='brain' if graph else 'nograph'; EP=int(sys.argv[1]); 
tr=load('data/train'); va=load('data/val'); net=Brain(graph); n=len(tr['meta']); bs=32
opt=torch.optim.AdamW(net.parameters(),3e-3,weight_decay=1e-4); sch=torch.optim.lr_scheduler.OneCycleLR(opt,4e-3,total_steps=EP*(n//bs)+5,pct_start=.15)
def run(b,imag=True):
    B=len(b['x']); st=net.start(B,N); mk=b['mask']; Ls=dict.fromkeys(('comp','on','next','where','ok','lost','dyn','belief','dream'),0.); keep=[]
    pw=torch.tensor(3.)
    for t in range(T):
        stat=torch.cat([b['s'],b['flag'][:,t].float()],-1); st=net.watch(st,b['x'][:,t],stat,b['reach'],b['adm'][:,t],mk); q=net.beliefs(st); keep.append(st)
        m=mk/mk.sum()
        Ls['comp']+=(Fn.binary_cross_entropy_with_logits(q['comp'],b['comp'][:,t].float(),pos_weight=pw,reduction='none')*m).sum()
        Ls['on']+=Fn.binary_cross_entropy_with_logits(q['on'],b['on'][:,t].float()); Ls['lost']+=Fn.binary_cross_entropy_with_logits(q['lost'],b['lost'][:,t])
        Ls['belief']+=(Fn.binary_cross_entropy_with_logits(q['holds'],b['holds'][:,t].float(),pos_weight=pw,reduction='none')*m).sum()+.3*Fn.binary_cross_entropy_with_logits(q['creds'],b['creds'][:,t].float())
        if t<T-1: Ls['dyn']+=((q['dyn']-b['x'][:,t+1])**2*m.unsqueeze(-1)).sum()/F
        k=(b['na'][:,t,0]>=0)&b['on'][:,t]
        if k.any(): Ls['next']+=Fn.cross_entropy(net.action(st[1])[k],b['na'][k,t,0]); Ls['where']+=Fn.cross_entropy(net.target(st,b['na'][:,t,0].clamp(min=0),stat,mk)[k],b['nt'][k,t,0])
    # dream forward from three moments where a move had just ended
    if imag:
        for _ in range(3):
            w=(b['na'][:,:,0]>=0).float()*(1+4*b['last'].float()); ok=w.sum(1)>0; t=torch.multinomial(w+1e-9,1)[:,0]; ix=torch.arange(B)
            h=torch.stack([keep[t[i]][0][i] for i in range(B)]); g=torch.stack([keep[t[i]][1][i] for i in range(B)]); s2=(h,g); stat=torch.cat([b['s'],b['flag'][ix,t].float()],-1)
            for q in range(4):
                a,tg=b['na'][ix,t,q],b['nt'][ix,t,q]; k=(a>=0)&ok
                if not k.any(): break
                if q: Ls['dream']+=Fn.cross_entropy(net.action(s2[1])[k],a[k])+Fn.cross_entropy(net.target(s2,a.clamp(min=0),stat,mk)[k],tg[k])
                Ls['ok']+=Fn.binary_cross_entropy_with_logits(net.success(s2,a.clamp(min=0),tg)[k],b['nok'][ix,t,q][k])
                s2=net.imagine(s2,a.clamp(min=0),tg,b['reach'],mk)
    W=dict(comp=3,on=1,next=1,where=1,ok=.1*T/4,lost=1,dyn=.15,belief=2,dream=.12*T/4)
    return sum(W[k]*v for k,v in Ls.items())/T,{k:float(v)/T for k,v in Ls.items()}
def score(d):
    net.eval(); hit=[0]*5
    with torch.no_grad():
        for i in range(0,len(d['meta']),64):
            b=batch(d,torch.arange(i,min(i+64,len(d['meta'])))); st=net.start(len(b['x']),N)
            for t in range(T):
                stat=torch.cat([b['s'],b['flag'][:,t].float()],-1); st=net.watch(st,b['x'][:,t],stat,b['reach'],b['adm'][:,t],b['mask']); k=b['last'][:,t]&(b['na'][:,t,0]>=0)
                if k.any():
                    a=net.action(st[1])[k]; y=b['na'][k,t,0]; w=net.target(st,b['na'][:,t,0].clamp(min=0),stat,b['mask'])[k]; z=b['nt'][k,t,0]
                    hit[0]+=len(y); hit[1]+=int((a.argmax(1)==y).sum()); hit[2]+=int((a.topk(3,1)[1]==y[:,None]).sum()); hit[3]+=int((w.argmax(1)==z).sum()); hit[4]+=int((w.topk(3,1)[1]==z[:,None]).sum())
    net.train(); return [round(x/hit[0],3) for x in hit[1:]]
best=0; t0=time.time()
for ep in range(EP):
    p=torch.randperm(n); tot={}
    for i in range(0,n-bs+1,bs):
        L,l=run(batch(tr,p[i:i+bs])); opt.zero_grad(); L.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(),1.); opt.step(); sch.step()
        for k,v in l.items(): tot[k]=tot.get(k,0)+v
    sc=score(va); print(ep,int(time.time()-t0),'s',{k:round(v/(n//bs),3) for k,v in tot.items()},'move@1,@3 place@1,@3',sc,flush=True)
    if sum(sc)>best: best=sum(sc); torch.save(net.state_dict(),f'brain/{name}.pt')
