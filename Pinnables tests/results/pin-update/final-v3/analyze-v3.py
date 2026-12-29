import json,math,random,statistics as st,os
from math import comb
# Final run of the third version on the 230 clean cases. Rules in PIN-UPDATE-PROTOCOL.md, "Final run of the third version".
D='/private/tmp/claude-501/s/322370021228/scratchpad/rb/data/'
L=lambda f: json.load(open(D+f)) if os.path.exists(D+f) else {}
sl=L('slices.json'); clean=sl['clean']; first=set(sl['final']); changed=set(L('changed-clean.json'))
newp={r['testId']:r for r in L('pins-filled.json')}
steps=lambda v: v['commands'] if 'commands' in v else len(v['tools'])
usd=lambda v: v['usd'] if 'usd' in v else v.get('cost',0)
t=lambda v: v['ms']/1000 if v['correct'] else 120
gm=lambda xs: math.exp(st.mean(map(math.log,xs)))
def mc(b,c):
    n=b+c; return min(1,2*sum(comb(n,i) for i in range(min(b,c)+1))/2**n) if n else 1
def arm(name,v):
    print('  %-9s right %d/%d (%.0f%%) | typical %.2fs | median raw %.2fs | steps %.2f | zero-step %d | usd/run %.4f | total $%.2f | errors %d'%(name,sum(x['correct'] for x in v),len(v),100*st.mean(x['correct'] for x in v),gm([t(x) for x in v]),st.median(x['ms']/1000 for x in v),st.mean(map(steps,v)),sum(steps(x)==0 for x in v),st.mean(map(usd,v)),sum(map(usd,v)),sum(bool(x.get('err')) for x in v)))
def cmp(label,A,B,cs,show=False):
    random.seed(7); lr=[math.log(t(A[c])/t(B[c])) for c in cs]
    bs=sorted(math.exp(sum(random.choice(lr) for _ in lr)/len(lr)) for _ in range(10000)); g=math.exp(st.mean(lr))
    g2=[c for c in cs if A[c]['correct'] and not B[c]['correct']]; l=[c for c in cs if B[c]['correct'] and not A[c]['correct']]
    print('  %s: ratio %.3f (%.3f-%.3f) = %.0f%% less (%.0f to %.0f) | faster on %d/%d | gained %d lost %d p=%.4f'%(label,g,bs[250],bs[9750],100*(1-g),100*(1-bs[9750]),100*(1-bs[250]),sum(x<0 for x in lr),len(lr),len(g2),len(l),mc(len(g2),len(l))))
    if show: print('    gained',g2,'\n    lost',l)
    return lr
def effect(label,lc,ls):
    # Time ratio on the changed pins divided by the ratio on the unchanged prompts (the day's drift).
    random.seed(11); bs=sorted(math.exp(st.mean(random.choices(lc,k=len(lc)))-st.mean(random.choices(ls,k=len(ls)))) for _ in range(10000)); g=math.exp(st.mean(lc)-st.mean(ls))
    print('  %s: %.3f (%.3f-%.3f) = %.0f%% less (%.0f to %.0f)'%(label,g,bs[250],bs[9750],100*(1-g),100*(1-bs[9750]),100*(1-bs[250])))
def table(title,arms,cs):
    print('==',title,'| cases',len(cs)); [arm(n,[a[c] for c in cs]) for n,a in arms.items() if all(c in a for c in cs)]
get=lambda d,s:{k.rsplit(':',1)[0]:v for k,v in d.items() if k.endswith(':'+s)}
def agent(name,A,O,V2,V3,raw):
    cs=[c for c in clean if c in V3 and c in V2 and c in A]
    if not cs: return
    print('\n########',name,'| cases with every arm:',len(cs),'of',len(clean),'| models',sorted({str(v.get('model')) for v in V3.values()}))
    table('all',{'alone':A,'v2':V2,'v3':V3},cs)
    al=cmp('v3 vs alone',V3,A,cs,True); cmp('v2 vs alone',V2,A,cs); cmp('v3 vs v2',V3,V2,cs,True)
    oc=[c for c in cs if c in O]
    if oc: table('cases that also have the old pin',{'old pin':O,'v2':V2,'v3':V3},oc); cmp('v3 vs old pin',V3,O,oc,True)
    same=[c for c in cs if c not in changed]; ch=[c for c in cs if c in changed]
    table('CONTROL: prompts identical in v2 and v3',{'alone':A,'v2':V2,'v3':V3},same); ls=cmp('v3 run vs v2 run, same text (drift and noise)',V3,V2,same,True)
    print('    same answer (right or wrong) in both runs on',sum(V3[c]['correct']==V2[c]['correct'] for c in same),'of',len(same))
    table('CHANGED pins',{'alone':A,'v2':V2,'v3':V3},ch); lc=cmp('v3 vs v2, changed pins',V3,V2,ch,True)
    if ch and same:
        effect('changed pins after dividing out the control',lc,ls)
        effect('v3 vs alone after dividing out the control',al,ls)
        rc=[math.log(V3[c]['ms']/V2[c]['ms']) for c in ch if V3[c]['correct'] and V2[c]['correct']]; rs=[math.log(V3[c]['ms']/V2[c]['ms']) for c in same if V3[c]['correct'] and V2[c]['correct']]
        if rc: print('  raw seconds only, cases right in both: changed n %d ratio %.3f | control n %d ratio %.3f'%(len(rc),math.exp(st.mean(rc)),len(rs),math.exp(st.mean(rs))))
        print('  changed pins, steps: v2 %.2f v3 %.2f | zero-step v2 %d v3 %d of %d'%(st.mean(steps(V2[c]) for c in ch),st.mean(steps(V3[c]) for c in ch),sum(steps(V2[c])==0 for c in ch),sum(steps(V3[c])==0 for c in ch),len(ch)))
    for c in cs:
        if not V3[c]['correct']: print('  v3 wrong:',c,'| want',V3[c]['expected'],'| got',V3[c]['filePath'],'| steps',steps(V3[c]),'| alone',A[c]['correct'],'v2',V2[c]['correct'],'| changed pin' if c in changed else '| same prompt as v2','|',V3[c].get('err'))
    if raw: print('  rate-limited',sum(bool(v.get('rateLimited')) for v in raw.values()),'| timeouts',sum(bool(v.get('timedOut')) for v in raw.values()),'| retried',sum(bool(v.get('retried')) for v in raw.values()),'| no file named',sum(not v['filePath'] for v in raw.values()))
o=L('full-opus55.json'); agent('CLAUDE CODE, Claude Opus 5.5',get(o,'no-tool'),get(o,'pinnables'),get(L('final-claude-opus-5-5.json'),'pinnables-new'),get(L(os.environ.get('V3_CLAUDE','v3-claude-opus-5-5.json')),'pinnables-new'),None)
r=L('full-codex-gpt-6.2-sol-high.json'); c1=L('codex-gpt-6.2-sol-high.json'); c3=L(os.environ.get('V3_CODEX','v3-codex-gpt-6.2-sol-high.json'))
agent('CODEX, gpt-6.2-sol high',{**get(c1,'no-tool'),**get(r,'no-tool')},get(c1,'pinnables'),{**get(L('final-codex-gpt-6.2-sol-high.json'),'pinnables-new'),**get(r,'pinnables-new')},get(c3,'pinnables-new'),c3)
