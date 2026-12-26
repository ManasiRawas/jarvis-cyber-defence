"""Opens the built app in a browser, lets it run on its own, and takes pictures. Usage: python tests/look.py [recording] [approve|refuse]"""
import subprocess,time,sys
from playwright.sync_api import sync_playwright
rec=sys.argv[1] if len(sys.argv)>1 else 'day1'; how=sys.argv[2] if len(sys.argv)>2 else 'approve'
p=subprocess.Popen([sys.executable,'-m','http.server','8123','-d','dist'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
try:
    with sync_playwright() as w:
        b=w.chromium.launch(args=['--use-gl=swiftshader','--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']); pg=b.new_page(viewport={'width':1440,'height':860}); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        pg.goto('http://127.0.0.1:8123/'); time.sleep(7); pg.screenshot(path='/tmp/c0.png'); pg.evaluate("__c.city.calm=true"); pg.click('#go'); pg.evaluate("__c.run=false")
        if rec!='day1': pg.evaluate(f"__c.open('{rec}')"); time.sleep(2); pg.evaluate("__c.run=false")
        time.sleep(4); pg.screenshot(path='/tmp/c1.png'); shots=2
        for _ in range(130):
            if pg.evaluate("__c.over"): break
            if pg.evaluate("!!__c.card"):
                time.sleep(3); pg.screenshot(path=f'/tmp/c{shots}.png'); shots+=1; print('CARD',pg.inner_text('#card h2'),'| SAID',pg.inner_text('#said')); pg.click('#yes' if how=='approve' else '#no'); pg.evaluate("__c.run=false"); print('  ',pg.inner_text('#said'))
            pg.evaluate("()=>{if(!__c.busy&&!__c.card&&!__c.over)__c.tick()}"); time.sleep(.05)
            for _ in range(200):
                if not pg.evaluate("__c.busy"): break
                time.sleep(.1)
        time.sleep(3); pg.screenshot(path='/tmp/c8.png'); print('END',pg.inner_text('#head'),'|',pg.inner_text('#said')); print(pg.inner_text('#card')); print('CALLS',pg.evaluate("__c.calls.map(c=>[c.step.min,c.step.a,c.rank,c.lead,c.step.stopped])"),'warned',pg.evaluate("__c.warnedAt"))
        pg.set_viewport_size({'width':390,'height':800}); time.sleep(2); pg.screenshot(path='/tmp/c9.png'); print('errors',errs[:5]); b.close()
finally: p.terminate()
