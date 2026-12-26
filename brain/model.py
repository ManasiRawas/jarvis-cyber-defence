"""Countermove's brain: a small world model of a network under attack.
watch()   reads each minute of traffic and keeps a belief about every computer.
imagine() steps that belief forward to a move that has not happened yet."""
import torch,torch.nn as nn
H,G,E,A,F,S=40,40,12,9,15,14
class Brain(nn.Module):
    def __init__(s,graph=True):
        super().__init__(); s.graph=graph
        s.enc=nn.Linear(F+S,H); s.msg=nn.Linear(4*H,H); s.cell=nn.GRUCell(2*H,H); s.pool=nn.Linear(2*H,G); s.gcell=nn.GRUCell(G,G)
        s.emb=nn.Embedding(A,E); s.icell=nn.GRUCell(E+1+G+H,H); s.igcell=nn.GRUCell(E+H,G)
        s.comp=nn.Linear(H+G,1); s.holds=nn.Linear(H+G,1); s.creds=nn.Linear(G,1); s.on=nn.Linear(G,1); s.lost=nn.Linear(G,3); s.dyn=nn.Linear(H+G,F)
        s.act1=nn.Linear(G,H); s.act2=nn.Linear(H,A); s.tar1=nn.Linear(H+G+E+S,H); s.tar2=nn.Linear(H,1); s.ok1=nn.Linear(H+G+E,H); s.ok2=nn.Linear(H,1)
    def start(s,B,N): return torch.zeros(B,N,H),torch.zeros(B,G)
    def neigh(s,h,reach,adm):
        R=reach.float(); i=R.sum(1).clamp(min=1).unsqueeze(-1); o=R.sum(2).clamp(min=1).unsqueeze(-1)
        m=torch.cat([R.transpose(1,2)@h/i,R@h/o,adm.transpose(1,2)@h,adm@h],-1)
        return torch.tanh(s.msg(m if s.graph else m*0))
    def summary(s,h,mask):
        k=mask.unsqueeze(-1); return torch.tanh(s.pool(torch.cat([(h*k).sum(1)/k.sum(1),(h-9*(1-k)).max(1)[0]],-1)))
    def watch(s,st,x,stat,reach,adm,mask):
        h,g=st; B,N,_=h.shape; e=torch.tanh(s.enc(torch.cat([x,stat],-1))); m=s.neigh(h,reach,adm)
        h=s.cell(torch.cat([e,m],-1).view(B*N,-1),h.reshape(B*N,-1)).view(B,N,-1)*mask.unsqueeze(-1)
        return h,s.gcell(s.summary(h,mask),g)
    def imagine(s,st,a,t,reach,mask):
        h,g=st; B,N,_=h.shape; e=s.emb(a); one=torch.zeros(B,N,1); one[torch.arange(B),t]=1; ht=h[torch.arange(B),t]
        R=reach.float()[torch.arange(B),t].unsqueeze(-1)*ht.unsqueeze(1)      # tell the neighbours of the target
        h2=s.icell(torch.cat([e.unsqueeze(1).expand(B,N,-1),one,g.unsqueeze(1).expand(B,N,-1),R],-1).view(B*N,-1),h.reshape(B*N,-1)).view(B,N,-1)*mask.unsqueeze(-1)
        return h2,s.igcell(torch.cat([e,ht],-1),g)
    def action(s,g): return s.act2(torch.tanh(s.act1(g)))
    def target(s,st,a,stat,mask):
        h,g=st; B,N,_=h.shape; z=torch.cat([h,g.unsqueeze(1).expand(B,N,-1),s.emb(a).unsqueeze(1).expand(B,N,-1),stat],-1)
        return s.tar2(torch.tanh(s.tar1(z))).squeeze(-1).masked_fill(mask==0,-1e4)
    def success(s,st,a,t): h,g=st; return s.ok2(torch.tanh(s.ok1(torch.cat([h[torch.arange(len(t)),t],g,s.emb(a)],-1)))).squeeze(-1)
    def beliefs(s,st):
        h,g=st; z=torch.cat([h,g.unsqueeze(1).expand(-1,h.shape[1],-1)],-1)
        return dict(comp=s.comp(z).squeeze(-1),holds=s.holds(z).squeeze(-1),creds=s.creds(g).squeeze(-1),on=s.on(g).squeeze(-1),lost=s.lost(g),dyn=s.dyn(z))
