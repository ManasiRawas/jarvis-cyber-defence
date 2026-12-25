import subprocess,time,sys
from playwright.sync_api import sync_playwright
p=subprocess.Popen([sys.executable,'-m','http.server','8124','-d','dist'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
try:
    with sync_playwright() as w:
        b=w.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']); pg=b.new_context(viewport={'width':1280,'height':760},permissions=['camera']).new_page(); log=[]; bad=[]
        pg.on('console',lambda m:log.append(m.text[:160])); pg.on('pageerror',lambda e:log.append('ERR '+str(e)[:200])); pg.on('response',lambda r:bad.append(r.url) if r.status>=400 else None)
        pg.goto('http://127.0.0.1:8124/'); time.sleep(3); pg.evaluate("__j.city.calm=true"); pg.click('#go'); time.sleep(2); pg.click('#bHand'); time.sleep(25); print(pg.inner_text('#bHand'),'|',pg.inner_text('#camSay') if pg.is_visible('#cam') else pg.inner_text('#said')); print(log[-8:],bad)
        pg.click('#bHand'); time.sleep(1); print(pg.inner_text('#bHand')); b.close()
finally: p.terminate()
