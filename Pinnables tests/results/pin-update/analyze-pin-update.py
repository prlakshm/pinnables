import json,math,random,statistics as st
from math import comb
# New pin against results on file, same 60 cases. Rules in PIN-UPDATE-PROTOCOL.md.
D='/private/tmp/claude-501/s/322370021228/scratchpad/rb/data/'
new_pins={r['testId']:r for r in json.load(open(D+'pins-filled.json'))}
gm=lambda xs: math.exp(sum(map(math.log,xs))/len(xs))
steps=lambda v: v['commands'] if 'commands' in v else len(v['tools'])
usd=lambda v: v['usd'] if 'usd' in v else v.get('cost',0)
def mcnemar(b,c):
    n=b+c; return min(1,2*sum(comb(n,i) for i in range(min(b,c)+1))/2**n) if n else 1
for name,old,new in (('CODEX gpt-6.2-sol','codex-gpt-6.2-sol-high.json','final-codex-gpt-6.2-sol-high.json'),('CLAUDE CODE opus-5-5','full-opus55.json','final-claude-opus-5-5.json')):
    o=json.load(open(D+old)); n=json.load(open(D+new)); random.seed(7)
    cases=sorted(k.rsplit(':',1)[0] for k in n); cases=[c for c in cases if c+':no-tool' in o and c+':pinnables' in o]
    arms={'alone':lambda c:o[c+':no-tool'],'old pin':lambda c:o[c+':pinnables'],'new pin':lambda c:n[c+':pinnables-new']}
    t=lambda v: v['ms']/1000 if v['correct'] else 120
    print('=====',name,'| cases',len(cases),'| rate-limited',sum(bool(n[c+':pinnables-new'].get('rateLimited')) for c in cases),'| models',{v.get('model') for v in n.values()})
    for a,f in arms.items():
        v=[f(c) for c in cases]
        print('%-8s right %d/%d | typical %.2fs | median raw %.2fs | steps %.2f | zero-step runs %d | usd/run %.4f | total $%.2f'%(a,sum(x['correct'] for x in v),len(v),gm([t(x) for x in v]),st.median(x['ms']/1000 for x in v),st.mean(map(steps,v)),sum(steps(x)==0 for x in v),st.mean(map(usd,v)),sum(map(usd,v))))
    for base in ('alone','old pin'):
        lr=[math.log(t(arms['new pin'](c))/t(arms[base](c))) for c in cases]
        bs=sorted(math.exp(sum(random.choice(lr) for _ in lr)/len(lr)) for _ in range(10000)); g=math.exp(st.mean(lr))
        b=sum(arms['new pin'](c)['correct'] and not arms[base](c)['correct'] for c in cases); w=sum(arms[base](c)['correct'] and not arms['new pin'](c)['correct'] for c in cases)
        print('new vs %-8s time ratio %.3f (%.3f-%.3f) = %.0f%% less (%.0f to %.0f) | faster on %d of %d | right only new %d, only %s %d, p=%.3f'%(base,g,bs[250],bs[9750],100*(1-g),100*(1-bs[9750]),100*(1-bs[250]),sum(x<0 for x in lr),len(lr),b,base,w,mcnemar(b,w)))
    for c in cases:
        r=[(a,f(c)['filePath']) for a,f in arms.items() if not f(c)['correct']]
        if r: print('  wrong:',c,'| want',n[c+':pinnables-new']['expected'],'|',r)
    fired=[c for c in cases if (new_pins[c].get('pin') or {}).get('filledFrom')]
    print('  filled from fired on',len(fired),'| right with it: old',sum(arms['old pin'](c)['correct'] for c in fired),'new',sum(arms['new pin'](c)['correct'] for c in fired))
