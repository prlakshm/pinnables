import json,math,random,statistics as st,os,sys
from math import comb
# All 230 clean cases. Rules in PIN-UPDATE-PROTOCOL.md.
D='/private/tmp/claude-501/s/322370021228/scratchpad/rb/data/'
L=lambda f: json.load(open(D+f)) if os.path.exists(D+f) else {}
sl=L('slices.json'); clean=sl['clean']; first=set(sl['final'])
newp={r['testId']:r for r in L('pins-filled.json')}
steps=lambda v: v['commands'] if 'commands' in v else len(v['tools'])
usd=lambda v: v['usd'] if 'usd' in v else v.get('cost',0)
t=lambda v: v['ms']/1000 if v['correct'] else 120
gm=lambda xs: math.exp(st.mean(map(math.log,xs)))
def mc(b,c):
    n=b+c; return min(1,2*sum(comb(n,i) for i in range(min(b,c)+1))/2**n) if n else 1
def arm(name,v):
    print('  %-8s right %d/%d (%.0f%%) | typical %.2fs | median raw %.2fs | steps %.2f | zero-step %d | usd/run %.4f | total $%.2f | errors %d'%(name,sum(x['correct'] for x in v),len(v),100*st.mean(x['correct'] for x in v),gm([t(x) for x in v]),st.median(x['ms']/1000 for x in v),st.mean(map(steps,v)),sum(steps(x)==0 for x in v),st.mean(map(usd,v)),sum(map(usd,v)),sum(bool(x.get('err')) for x in v)))
def cmp(label,A,B,cs,show=False):
    random.seed(7); lr=[math.log(t(A[c])/t(B[c])) for c in cs]
    bs=sorted(math.exp(sum(random.choice(lr) for _ in lr)/len(lr)) for _ in range(10000)); g=math.exp(st.mean(lr))
    g2=[c for c in cs if A[c]['correct'] and not B[c]['correct']]; l=[c for c in cs if B[c]['correct'] and not A[c]['correct']]
    print('  %s: ratio %.3f (%.3f-%.3f) = %.0f%% less (%.0f to %.0f) | faster on %d/%d | gained %d lost %d p=%.4f'%(label,g,bs[250],bs[9750],100*(1-g),100*(1-bs[9750]),100*(1-bs[250]),sum(x<0 for x in lr),len(lr),len(g2),len(l),mc(len(g2),len(l))))
    if show: print('    gained',g2,'\n    lost',l)
    return g,bs[250],bs[9750]
def table(title,arms,cs):
    print('==',title,'| cases',len(cs)); [arm(n,[a[c] for c in cs]) for n,a in arms.items()]
get=lambda d,s:{k.rsplit(':',1)[0]:v for k,v in d.items() if k.endswith(':'+s)}
o=L('full-opus55.json'); A,O=get(o,'no-tool'),get(o,'pinnables'); N=get(L('final-claude-opus-5-5.json'),'pinnables-new'); Dr=get(L('drift-claude-opus-5-5.json'),'no-tool')
cs=[c for c in clean if c in N]; table('CLAUDE opus-5-5, all',{'alone':A,'old pin':O,'new pin':N},cs)
g=cmp('new vs alone',N,A,cs,True); cmp('new vs old',N,O,cs,True); cmp('old vs alone',O,A,cs)
rest=[c for c in cs if c not in first]; print(' the 170 not run before today:'); cmp('new vs alone',N,A,rest); cmp('new vs old',N,O,rest)
dc=[c for c in clean if c in Dr]; table('SPEED CHECK alone today vs Dec 24',{'today':Dr,'Dec 24':A},dc); d=cmp('today vs Dec 24',Dr,A,dc,True); cmp('new vs alone, both today',N,Dr,dc)
print('  new vs alone after dividing out the check: %.0f%% less'%(100*(1-g[0]/d[0])))
for c in cs:
    if not N[c]['correct']: print('  new pin wrong:',c,'| want',N[c]['expected'],'| got',N[c]['filePath'],'| alone',A[c]['correct'],'old',O[c]['correct'],'| pin src',(newp[c].get('pin') or {}).get('sourceFile'),'| filled',(newp[c].get('pin') or {}).get('filledFrom'))
f=[c for c in cs if (newp[c].get('pin') or {}).get('filledFrom')]; print('  filled from on',len(f),'cases: right alone',sum(A[c]['correct'] for c in f),'old',sum(O[c]['correct'] for c in f),'new',sum(N[c]['correct'] for c in f))
# Codex
r=L('full-codex-gpt-6.2-sol-high.json'); CA={**get(L('codex-gpt-6.2-sol-high.json'),'no-tool'),**get(r,'no-tool')}; CN={**get(L('final-codex-gpt-6.2-sol-high.json'),'pinnables-new'),**get(r,'pinnables-new')}
for title,cs in (('CODEX sol high, unseen, one session',[c for c in clean if c in CA and c in CN and c not in first]),('CODEX sol high, all',[c for c in clean if c in CA and c in CN])):
    if cs:
        table(title,{'alone':CA,'new pin':CN},cs); cmp('new vs alone',CN,CA,cs,True)
if r:
    print('  rate-limited',sum(bool(v.get('rateLimited')) for v in r.values()),'| timeouts',sum(v['timedOut'] for v in r.values()),'| retried',sum(v['retried'] for v in r.values()),'| no file named',sum(not v['filePath'] for v in r.values()))
    for c in clean:
        for n,a in (('alone',CA),('new pin',CN)):
            if c in a and not a[c]['correct']: print('  wrong',n,c,'| want',a[c]['expected'],'| got',a[c]['filePath'],'| pin src',(newp[c].get('pin') or {}).get('sourceFile'),'|',a[c].get('err'))
