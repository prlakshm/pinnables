import json,math,statistics as st,sys
from collections import defaultdict
# Small batch, development cases only. Rules in PIN-UPDATE-PROTOCOL.md.
f=sys.argv[1] if len(sys.argv)>1 else '/private/tmp/claude-501/s/322370021228/scratchpad/rb/data/dev-v3-claude.json'
d=json.load(open(f)); steps=lambda v: v['commands'] if 'commands' in v else len(v['tools'])
t=lambda v: v['ms']/1000 if v['correct'] else 120
gm=lambda xs: math.exp(st.mean(map(math.log,xs)))
def line(label,v):
    print('  %-34s n %2d | right %2d | zero-step %2d | steps %.2f | typical %.2fs | median raw %.2fs'%(label,len(v),sum(x['correct'] for x in v),sum(steps(x)==0 for x in v),st.mean(map(steps,v)),gm([t(x) for x in v]),st.median(x['ms']/1000 for x in v)))
print('runs',len(d),'| models seen',sorted({str(v.get('model')) for v in d.values()}),'| errors',sum(bool(v.get('err')) for v in d.values()))
models=sorted({v['model'] if 'cmdLog' in v else k.split('|')[3] for k,v in d.items()})
g=defaultdict(list)
for k,v in d.items():
    tid,arm,q,model,rep=k.split('|'); g[(v['group'],model,arm,q)].append(v); g[(v['group'],model,arm,'both')].append(v)
print('== wrapper cases (5 development pins whose text changed): current pin (v2) vs new (v3)')
for m in models:
    for q in ('both','orig','para'):
        for arm in ('v2','v3'):
            if g.get(('wrapper',m,arm,q)): line('%s %s q=%s'%(m.replace('claude-',''),arm,q),g[('wrapper',m,arm,q)])
print('== wording check (15 other development pins, same pin text): benchmark question vs one without "source"')
for m in models:
    for q in ('orig','para'):
        if g.get(('control',m,'v3',q)): line('%s q=%s'%(m.replace('claude-',''),q),g[('control',m,'v3',q)])
print('== wrong answers')
for k,v in sorted(d.items()):
    if not v['correct']: print('  ',k,'->',v['filePath'],'| want',v['expected'],'| steps',steps(v))
