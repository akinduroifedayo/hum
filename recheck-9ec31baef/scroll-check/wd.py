import json,sys,time,re,base64,urllib.request
eng,which,theme,port=sys.argv[1:5];S='/tmp/claude-0/s/961664500098/scratchpad'
web={'head':'http://127.0.0.1:5871','base':'http://127.0.0.1:5872'}[which]
pw=re.search(r'const password = "([^"]+)"',open(S+'/head/scripts/dev-fixture.mjs').read()).group(1)
D=f'http://127.0.0.1:{port}'
op=urllib.request.build_opener(urllib.request.ProxyHandler({}))
def rq(m,p,b=None):
    r=urllib.request.Request(D+p,method=m,data=None if b is None else json.dumps(b).encode(),headers={'content-type':'application/json'})
    try: return json.load(op.open(r,timeout=60))['value']
    except urllib.error.HTTPError as e: raise Exception(p.split('/')[-1]+' '+e.read().decode()[:300])
if eng=='firefox': caps={'browserName':'firefox','moz:firefoxOptions':{'args':['-headless','--width=1440','--height=1000'],'prefs':{'layout.css.devPixelsPerPx':'2','ui.systemUsesDarkTheme':1 if theme=='dark' else 0,'network.proxy.type':0}}}
else: caps={'webkitgtk:browserOptions':{'binary':'/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser','args':['--automation','--geometry=720x450']}}
s=rq('POST','/session',{'capabilities':{'alwaysMatch':caps}});sid='/session/'+s['sessionId']
R={'engine':eng,'version':s['capabilities'].get('browserVersion'),'which':which,'theme':theme,'entries':{}}
js=lambda c,*a:rq('POST',sid+'/execute/sync',{'script':c,'args':list(a)})
def keys(*k): rq('POST',sid+'/actions',{'actions':[{'type':'key','id':'k','actions':[x for c in k for x in ({'type':'keyDown','value':c},{'type':'keyUp','value':c})]}]})
def wait(c,*a,t=20):
    for _ in range(t*5):
        v=js(c,*a)
        if v: return v
        time.sleep(.2)
    raise Exception('timeout '+c[:90]+' url '+js('return document.body.innerText.slice(0,200)'))
def typ(css,t):
    e=wait('return document.querySelector(arguments[0])',css);rq('POST',sid+'/element/'+list(e.values())[0]+'/value',{'text':t})
clk='const m=arguments[0],x=[...document.querySelectorAll("button,[role=menuitem],a")].find(e=>e.checkVisibility()&&new RegExp(m).test((e.getAttribute("aria-label")||e.innerText).trim()));if(x){x.click();return true}return false'
try:
    w,h=(1440,1000) if eng=='firefox' else (720,450)
    rq('POST',sid+'/url',{'url':web})
    for _ in range(3):
        iw,ih=js('return [innerWidth,innerHeight]')
        rq('POST',sid+'/window/rect',{'width':w,'height':h});time.sleep(.4)
        iw,ih=js('return [innerWidth,innerHeight]')
        k=1
        w+=(720-iw)*k;h+=(450-ih)*k
        if (iw,ih)==(720,450):break
    typ('input[type=email],input[name=email]','ada.admin@example.test');typ('input[type=password]',pw);js(clk,'^Sign in$')
    wait('return !document.querySelector("input[type=password]")');time.sleep(2.5)
    wait(clk,'^More$');time.sleep(.7);wait(clk,'^Manage$');time.sleep(1.2);wait(clk,'^Open settings');time.sleep(.6);wait(clk,'^Audit trail$');time.sleep(2)
    R['env']=js('return {w:innerWidth,h:innerHeight,dpr:devicePixelRatio,dark:matchMedia("(prefers-color-scheme: dark)").matches}')
    vis='''const b=document.querySelector('.audit-rail-body'),r=b.getBoundingClientRect();const seen=e=>{if(!e)return null;const q=e.getBoundingClientRect();return q.top>=0&&q.bottom<=innerHeight&&(!b.contains(e)||(q.top>=r.top-1&&q.bottom<=r.bottom+1))};const v=[...b.querySelectorAll('.audit-value')].pop();const f=[...b.closest('[aria-label=Entry]').querySelectorAll('*')].filter(e=>/^Entries can.t be edited/.test(e.textContent.trim())).pop();return {scrollHeight:b.scrollHeight,clientHeight:b.clientHeight,scrollTop:b.scrollTop,last:v&&v.textContent.slice(0,45),lastVisible:seen(v),footerVisible:seen(f)}'''
    foc='const e=document.activeElement;return e.getAttribute("aria-label")||e.className||e.tagName'
    for t in ['Work order linked to finding','Finding needs no action','Checklist result recorded']:
        wait('const e=[...document.querySelectorAll("button")].find(e=>new RegExp("^"+arguments[0]+".*WO-0001").test(e.getAttribute("aria-label")||e.innerText));if(!e)return false;e.scrollIntoView({block:"center"});e.focus();return true',t)
        keys('\ue007');wait('return !!document.querySelector(".audit-rail-body")');time.sleep(.6)
        o={'openFocus':js(foc),'before':js(vis),'tabs':[]}
        for _ in range(4):
            keys('\ue004');time.sleep(.15);f=js(foc);o['tabs'].append(f)
            if 'rail-body' in f or o['before']['scrollHeight']<=o['before']['clientHeight']:break
            for _ in range(3): keys('\ue015')
            time.sleep(.3);o.setdefault('scrollTopPerTab',[]).append(js('return document.querySelector(".audit-rail-body")?.scrollTop'))
        for _ in range(12): keys('\ue015')
        time.sleep(.6);o['after']=js(vis)
        open(f'{S}/ev3/shots/scroll-{eng}-{which}-{theme}-{t.split()[0].lower()}-after-keys.png','wb').write(base64.b64decode(rq('GET',sid+'/screenshot')))
        if eng!='firefox':
            js('document.querySelector("[aria-label=\\"Close entry\\"]").focus()')
            for n,kk in (('PageDown','\ue00f'),('End','\ue010'),('Space','')):
                if kk: keys(kk);time.sleep(.4);o['key'+n]=js('return document.querySelector(".audit-rail-body")?.scrollTop')
            js('const b=document.querySelector(".audit-rail-body");b.tabIndex=0;b.focus()')
            for _ in range(20): keys('\ue015');time.sleep(.06)
            time.sleep(.6);o['controlWithTabindex0']=js(vis);js('document.querySelector(".audit-rail-body").removeAttribute("tabindex")')
        R['entries'][t]=o;js(clk,'^Close entry$');time.sleep(.4)
    wait(clk,'^Work orders$');time.sleep(2)
    wait('const e=[...document.querySelectorAll("button,a")].find(e=>e.checkVisibility()&&/Replace bearing on M-304/.test(e.getAttribute("aria-label")||e.innerText));if(!e)return false;e.click();return true');time.sleep(2)
    look='const l=[...document.querySelectorAll("[aria-label^=\\"Activity on\\"]")].find(e=>e.checkVisibility());if(!l)return null;const w=[...l.querySelectorAll("*")].filter(e=>/WO-0002/.test(e.textContent)&&e.getBoundingClientRect().width>5).pop();if(!w)return "no text";const q=w.getBoundingClientRect(),h=document.elementFromPoint(q.left+q.width/2,q.top+q.height/2);return {text:w.textContent.slice(0,90),top:Math.round(q.top),visible:q.top>=0&&q.bottom<=innerHeight&&!!h&&(w.contains(h)||h.contains(w))}'
    R['activityStart']=js(look);tr=[]
    js('document.querySelector("main").querySelector("button,a").focus()')
    for i in range(60):
        keys('\ue004');v=js(look);f=js(foc);tr.append(f[:40])
        if f.startswith('hum-btn') or True:
            x=js('return document.activeElement.innerText||""')
            if x.strip()=='All activity':break
    R['activityByTab']={'stops':len(tr),'lastFocus':x.strip()[:40],'decision':js(look)}
    if x.strip()=='All activity':
        keys('\ue007');time.sleep(1);best=js(look)
        for i in range(40):
            if isinstance(best,dict) and best['visible']:break
            keys('\ue015' if i<25 else '\ue004');time.sleep(.12);best=js(look)
        R['allActivityByKeys']=best
        open(f'{S}/ev3/shots/scroll-{eng}-{which}-{theme}-all-activity-after-keys.png','wb').write(base64.b64decode(rq('GET',sid+'/screenshot')))
except Exception as e: R['FAILED']=str(e)[:500]
finally:
    try: rq('DELETE',sid)
    except Exception: pass
json.dump(R,open(f'{S}/ev3/scroll-{eng}-{which}-{theme}.json','w'),indent=1);print(json.dumps(R))
