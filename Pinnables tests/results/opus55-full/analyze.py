import json,math,random,sys
from math import comb
d=json.load(open(sys.argv[1])); pins={r['testId']:r for r in json.load(open('/private/tmp/claude-501/s/322370021228/scratchpad/rb/data/pins-main.json'))}
cases=sorted({k.rsplit(':',1)[0] for k in d}); cases=[c for c in cases if c+':no-tool' in d and c+':pinnables' in d]
t=lambda k:(d[k]['ms']/1000 if d[k]['correct'] else 120)
gm=lambda xs: math.exp(sum(math.log(x) for x in xs)/len(xs))
def wil(k,n,z=1.96):
    p=k/n; den=1+z*z/n; c=(p+z*z/(2*n))/den; h=z*math.sqrt(p*(1-p)/n+z*z/(4*n*n))/den; return round(100*(c-h)),round(100*(c+h))
print('paired cases',len(cases),'| models',sorted({v.get('model') for v in d.values()}))
random.seed(7)
for arm in ('no-tool','pinnables'):
    ks=[c+':'+arm for c in cases]; ts=[t(k) for k in ks]
    bs=sorted(gm([random.choice(ts) for _ in ts]) for _ in range(4000))
    r=sum(d[k]['correct'] for k in ks)
    med=sorted(d[k]['ms']/1000 for k in ks)[len(ks)//2]
    print('%-10s right %d/%d (%d%%, %d-%d%%) | speed %.1fs (%.1f-%.1f) | median %.1fs | calls %.1f | turns %.1f | usd/run %.3f | total usd %.2f | timeouts %d'%(arm,r,len(ks),round(100*r/len(ks)),*wil(r,len(ks)),gm(ts),bs[100],bs[3900],med,sum(len(d[k]['tools']) for k in ks)/len(ks),sum(d[k]['turns'] for k in ks)/len(ks),sum(d[k]['cost'] for k in ks)/len(ks),sum(d[k]['cost'] for k in ks),sum(d[k]['ms']>=120000 for k in ks)))
lr=[math.log(t(c+':pinnables')/t(c+':no-tool')) for c in cases]
bs=sorted(math.exp(sum(random.choice(lr) for _ in lr)/len(lr)) for _ in range(10000))
print('time ratio pinnables/alone %.3f  95%% range %.3f-%.3f  -> %.0f%% less time (%.0f-%.0f%%)'%(math.exp(sum(lr)/len(lr)),bs[250],bs[9750],100*(1-math.exp(sum(lr)/len(lr))),100*(1-bs[9750]),100*(1-bs[250])))
# both-right only
br=[c for c in cases if d[c+':no-tool']['correct'] and d[c+':pinnables']['correct']]
l2=[math.log((d[c+':pinnables']['ms'])/(d[c+':no-tool']['ms'])) for c in br]
b2=sorted(math.exp(sum(random.choice(l2) for _ in l2)/len(l2)) for _ in range(10000))
print('where both were right (%d cases): ratio %.3f (%.3f-%.3f); typical %.1fs vs %.1fs'%(len(br),math.exp(sum(l2)/len(l2)),b2[250],b2[9750],gm([d[c+':no-tool']['ms']/1000 for c in br]),gm([d[c+':pinnables']['ms']/1000 for c in br])))
b=sum(1 for c in cases if d[c+':pinnables']['correct'] and not d[c+':no-tool']['correct']); cc=sum(1 for c in cases if not d[c+':pinnables']['correct'] and d[c+':no-tool']['correct'])
n=b+cc; p=min(1,2*sum(comb(n,i) for i in range(0,min(b,cc)+1))/2**n) if n else 1
print('right only with Pinnables %d, right only alone %d, McNemar exact p=%.4f'%(b,cc,p))
nop=[c for c in cases if not pins[c].get('pin')]; print('cases with no pin:',len(nop),'| Pinnables arm right on them',sum(d[c+':pinnables']['correct'] for c in nop),'| alone',sum(d[c+':no-tool']['correct'] for c in nop))
print('Pinnables wrong:',[(c,d[c+':pinnables']['filePath'],d[c+':pinnables']['expected'],'pin src '+str((pins[c].get('pin') or {}).get('sourceFile'))) for c in cases if not d[c+':pinnables']['correct']])
print('alone wrong:',len([c for c in cases if not d[c+':no-tool']['correct']]),[ (c,d[c+':no-tool']['filePath']) for c in cases if not d[c+':no-tool']['correct']][:20])
print('retried/slow: runs over 60s alone',sum(d[c+':no-tool']['ms']>60000 for c in cases),'pinnables',sum(d[c+':pinnables']['ms']>60000 for c in cases))
print('zero-call runs: alone',sum(len(d[c+':no-tool']['tools'])==0 for c in cases),'pinnables',sum(len(d[c+':pinnables']['tools'])==0 for c in cases))
