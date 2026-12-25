import torch,json,base64,sys; sys.path.insert(0,'brain')
sd=torch.load('brain/brain.pt'); json.dump({k:{'shape':list(v.shape),'data':base64.b64encode(v.float().numpy().tobytes()).decode()} for k,v in sd.items()},open('data/brain.json','w'))
