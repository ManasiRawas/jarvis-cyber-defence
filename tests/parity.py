"""The browser brain and the Python brain must give the same answers."""
import sys,json,subprocess,torch; sys.path.insert(0,'brain')
from data import *; from model import Brain
d=load('data/val'); net=Brain(); net.load_state_dict(torch.load('brain/brain.pt')); net.eval(); i=next(k for k,m in enumerate(d['meta']) if len(m['ev'])>8); b=batch(d,torch.tensor([i])); st=net.start(1,N); n=d['meta'][i]['n']
js=json.loads(subprocess.check_output(['node','tests/parity.ts',str(i)]))
with torch.no_grad():
    for t in range(T):
        stat=torch.cat([b['s'],b['flag'][:,t].float()],-1); st=net.watch(st,b['x'][:,t],stat,b['reach'],b['adm'][:,t],b['mask'])
    q=net.beliefs(st); a=net.action(st[1]).softmax(1)[0]; pl=net.target(st,torch.tensor([4]),stat,b['mask']).softmax(1)[0,:n]; s2=net.imagine(st,torch.tensor([4]),torch.tensor([2]),b['reach'],b['mask'])
    for name,x,y in [('owned',q['comp'].sigmoid()[0,:n],js['owned']),('moves',a,js['moves']),('places',pl,js['places']),('dream',net.action(s2[1]).softmax(1)[0],js['dream']),('ok',net.success(st,torch.tensor([4]),torch.tensor([2])).sigmoid(),[js['ok']])]:
        e=(x-torch.tensor(y)).abs().max().item(); print(name,'largest difference',round(e,5)); assert e<2e-3
