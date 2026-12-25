import subprocess,time,sys
from playwright.sync_api import sync_playwright
p=subprocess.Popen([sys.executable,'-m','http.server','8123','-d','dist'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
try:
    with sync_playwright() as w:
        b=w.chromium.launch(args=['--use-gl=swiftshader','--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']); pg=b.new_page(viewport={'width':1280,'height':760}); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        pg.goto('http://127.0.0.1:8123/'); time.sleep(3); pg.screenshot(path='/tmp/j0.png')
        pg.evaluate("__j.city.calm=true"); pg.click('#go'); time.sleep(4)
        def step(n):
            for i in range(n):
                if pg.evaluate("!!__j.card||__j.over"): return
                pg.evaluate("()=>{if(!__j.busy)__j.tick()}"); time.sleep(.15)
                for _ in range(80):
                    if not pg.evaluate("__j.busy"): break
                    time.sleep(.1)
        step(60); time.sleep(4); pg.screenshot(path='/tmp/j2.png'); print('SAID',pg.inner_text('#said'))
        pg.fill('#q','why?'); pg.press('#q','Enter'); time.sleep(1); print('WHY',pg.inner_text('#said')); 
        pg.fill('#q','what if we block the login server'); pg.press('#q','Enter'); time.sleep(6); print('IF',pg.inner_text('#said'))
        pg.click('#yes') if pg.query_selector('#yes') else None; time.sleep(3); pg.screenshot(path='/tmp/j3.png'); print('YES',pg.inner_text('#said'))
        for k in range(8):
            step(60)
            if pg.evaluate("__j.over"): break
            pg.click('#yes'); print('  again:',pg.inner_text('#said'))
        time.sleep(3); print('END',pg.inner_text('#said')); pg.screenshot(path='/tmp/j4.png')
        # attack mode
        pg.click('#mAttack'); time.sleep(1); step(4); time.sleep(1)
        for k in range(8):
            for _ in range(40):
                if pg.query_selector('.moves button:not([disabled])'): break
                pg.evaluate("__j.tick()"); time.sleep(.08)
            if pg.evaluate("__j.over"): break
            av=[x.get_attribute('data-move') for x in pg.query_selector_all('[data-move]')]; a=next(x for x in ['steal','collect','move','look','password','breakin','scan'] if x in av and not(x=='move' and k%3==1 and 'password' in av))
            pg.click(f'[data-move={a}]'); time.sleep(.1); h=pg.query_selector_all('[data-hit]')[-1]; print(a,h.inner_text(),end=' -> '); h.click(); time.sleep(.2); print(pg.inner_text('#said'))
        time.sleep(3); pg.screenshot(path='/tmp/j5.png')
        # drawing
        pg.click('#bDraw'); pg.click('#kSample'); pg.click('#kRead'); time.sleep(.5); print(pg.inner_text('#kSay')); pg.screenshot(path='/tmp/j6.png'); pg.click('#kGo'); time.sleep(3); print(pg.inner_text('#said')); step(40); time.sleep(3); pg.screenshot(path='/tmp/j7.png'); print(pg.inner_text('#said'))
        pg.click('#bScore'); time.sleep(.5); pg.screenshot(path='/tmp/j8.png'); pg.keyboard.press('Escape')
        pg.set_viewport_size({'width':390,'height':800}); time.sleep(3); pg.screenshot(path='/tmp/j9.png'); print('errors',errs[:6]); b.close()
finally: p.terminate()
