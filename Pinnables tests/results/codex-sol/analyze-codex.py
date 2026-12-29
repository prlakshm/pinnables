import json,math,random,sys,statistics as st
from math import comb
# Codex run, same rules as analyze.py (CODEX-PROTOCOL.md). Time: geometric mean, wrong = 120 s.
# Rate-limited runs waited on OpenAI, so cases where either arm hit a rate limit are left out of the time numbers.
d=json.load(open(sys.argv[1])); pins={r['testId']:r for r in json.load(open('/private/tmp/claude-501/s/322370021228/scratchpad/rb/data/pins-main.json'))}
cases=sorted({k.rsplit(':',1)[0] for k in d}); cases=[c for c in cases if c+':no-tool' in d and c+':pinnables' in d]
rl=lambda c: d[c+':no-tool'].get('rateLimited') or d[c+':pinnables'].get('rateLimited')
tc=[c for c in cases if not rl(c)]
t=lambda k:(d[k]['ms']/1000 if d[k]['correct'] else 120)
gm=lambda xs: math.exp(sum(math.log(x) for x in xs)/len(xs))
def wil(k,n,z=1.96):
    p=k/n; den=1+z*z/n; c=(p+z*z/(2*n))/den; h=z*math.sqrt(p*(1-p)/n+z*z/(4*n*n))/den; return round(100*(c-h)),round(100*(c+h))
print('paired cases',len(cases),'| rate-limited (left out of time)',len(cases)-len(tc),'| total spent $%.2f'%sum(v.get('usd',0) for v in d.values()))
random.seed(7)
for arm in ('no-tool','pinnables'):
    ks=[c+':'+arm for c in cases]; r=sum(d[k]['correct'] for k in ks)
    tk=[c+':'+arm for c in tc]
    u=[d[k]['usage'] or {} for k in ks]
    print('%-10s right %d/%d (%d%%, %d-%d%%) | typical time %.1fs | cmds %.1f | out tokens median %d | reasoning median %d | usd/run %.3f | timeouts %d | retried %d'%(arm,r,len(ks),round(100*r/len(ks)),*wil(r,len(ks)),gm([t(k) for k in tk]),st.mean(d[k]['commands'] for k in ks),st.median(x.get('output_tokens',0) for x in u),st.median(x.get('reasoning_output_tokens',0) for x in u),st.mean(d[k]['usd'] for k in ks),sum(d[k].get('timedOut',False) for k in ks),sum(d[k].get('retried',False) for k in ks)))
lr=[math.log(t(c+':pinnables')/t(c+':no-tool')) for c in tc]
bs=sorted(math.exp(sum(random.choice(lr) for _ in lr)/len(lr)) for _ in range(10000))
g=math.exp(sum(lr)/len(lr))
print('time ratio pinnables/alone %.3f  95%% range %.3f-%.3f  -> %.0f%% less time (%.0f to %.0f%%)'%(g,bs[250],bs[9750],100*(1-g),100*(1-bs[9750]),100*(1-bs[250])))
print('faster with Pinnables on',sum(1 for x in lr if x<0),'of',len(lr),'| slower on',sum(1 for x in lr if x>0))
b=sum(1 for c in cases if d[c+':pinnables']['correct'] and not d[c+':no-tool']['correct']); cc=sum(1 for c in cases if not d[c+':pinnables']['correct'] and d[c+':no-tool']['correct'])
n=b+cc; p=min(1,2*sum(comb(n,i) for i in range(0,min(b,cc)+1))/2**n) if n else 1
print('right only with Pinnables %d, right only alone %d, McNemar exact p=%.4f'%(b,cc,p))
print('Pinnables wrong:',[(c,d[c+':pinnables']['filePath'],d[c+':pinnables']['expected']) for c in cases if not d[c+':pinnables']['correct']])
print('alone wrong:',[(c,d[c+':no-tool']['filePath']) for c in cases if not d[c+':no-tool']['correct']])
print('cases with no pin:',[c for c in cases if not pins[c].get('pin')])
