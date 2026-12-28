import json, math, random, os
from math import comb
D = '/private/tmp/claude-501/s/322370021228/scratchpad/rb/data/'
L = lambda f: json.load(open(D + f))
clean = L('slices.json')['clean']; ch = L('changed-v4.json')['clean']; rows = {r['testId']: r for r in L('pins-v4.json')}
fac = [t for t in ch if rows[t]['pin']['components'] and rows[t]['pin']['components'][0].get('within')]; tit = [t for t in ch if t not in fac]
alone = L('full-opus55.json'); v2 = L('final-claude-opus-5-5.json'); v3 = L('v3-claude-opus-5-5.json'); r1 = L('v4-clean27-r1.json'); r2 = L('v4-clean27-r2.json')
g = lambda d, t, arm='pinnables-new': d[t + ':' + arm]
sec = lambda r: r['ms'] / 1000 if r['correct'] else 120.0
gm = lambda xs: math.exp(sum(math.log(x) for x in xs) / len(xs)) if xs else float('nan')
print('recorded: run 1', sum(1 for t in ch if t + ':pinnables-new' in r1), 'of', len(ch), '| run 2', sum(1 for t in ch if t + ':pinnables-new' in r2), 'of', len(ch), '| model', {g(r1, t).get('model') for t in ch} | {g(r2, t).get('model') for t in ch})
def block(label, ids):
    old = [g(v2, t) for t in ids] + [g(v3, t) for t in ids]; new = [g(r1, t) for t in ids] + [g(r2, t) for t in ids]
    f = lambda rs: f"right {sum(r['correct'] for r in rs):2} of {len(rs)} | runs with steps {sum(1 for r in rs if r['tools']):2} | steps {sum(len(r['tools']) for r in rs):2} | typical {gm([sec(r) for r in rs]):5.2f} s | typical when right {gm([r['ms']/1000 for r in rs if r['correct']]):5.2f} s | no-step right typical {gm([r['ms']/1000 for r in rs if r['correct'] and not r['tools']]):5.2f} s"
    print(f"{label:8} on file   {f(old)}\n{'':8} fourth    {f(new)}")
print(); block('factory', fac); block('title', tit); block('all 27', ch)
# pins: steps in both runs before -> neither now, and the reverse (sign test on pins)
both_to_none = sum(1 for t in ch if g(v2, t)['tools'] and g(v3, t)['tools'] and not g(r1, t)['tools'] and not g(r2, t)['tools'])
none_to_both = sum(1 for t in ch if not g(v2, t)['tools'] and not g(v3, t)['tools'] and g(r1, t)['tools'] and g(r2, t)['tools'])
def per_pin(t): return (sum(1 for d in (v2, v3) if g(d, t)['tools']), sum(1 for d in (r1, r2) if g(d, t)['tools']))
fewer = sum(1 for t in ch if per_pin(t)[1] < per_pin(t)[0]); more = sum(1 for t in ch if per_pin(t)[1] > per_pin(t)[0]); n = fewer + more
p = min(1.0, 2 * sum(comb(n, i) for i in range(0, min(fewer, more) + 1)) / 2 ** n) if n else 1.0
print(f"\npins with fewer step-runs than on file {fewer}, more {more}, same {len(ch) - n} | exact two-sided p = {p:.4f} | steps in both runs before and in neither now: {both_to_none}; the reverse: {none_to_both}")
print('\npin                          steps on file [v2, v3] -> fourth [run 1, run 2]     right before -> now')
for t in ch:
    a = [len(g(v2, t)['tools']), len(g(v3, t)['tools'])]; b = [len(g(r1, t)['tools']), len(g(r2, t)['tools'])]
    ca = ''.join('y' if g(d, t)['correct'] else 'N' for d in (v2, v3)); cb = ''.join('y' if g(d, t)['correct'] else 'N' for d in (r1, r2))
    flag = '' if ca == 'yy' and cb == 'yy' else '   <-- ' + (g(r1, t)['filePath'] if not g(r1, t)['correct'] else '') + ' ' + (g(r2, t)['filePath'] if not g(r2, t)['correct'] else '')
    print(f"  {t:28} {a} -> {b}     {ca} -> {cb}{flag}")
# The 230 put together: 203 results on file (same prompt, byte for byte) + 27 new
def whole(new):
    recs = {t: (g(new, t) if t in ch else g(v3, t)) for t in clean}
    base = {t: g(alone, t, 'no-tool') for t in clean}
    typ = gm([sec(recs[t]) for t in clean]); right = sum(recs[t]['correct'] for t in clean); zero = sum(1 for t in clean if not recs[t]['tools'])
    random.seed(20261228); bs = []
    for _ in range(4000):
        pick = [random.choice(clean) for _ in clean]
        bs.append(1 - gm([sec(recs[t]) for t in pick]) / gm([sec(base[t]) for t in pick]))
    bs.sort(); less = 1 - typ / gm([sec(base[t]) for t in clean])
    return typ, right, zero, less, bs[100], bs[3899]
t3 = gm([sec(g(v3, t)) for t in clean]); a0 = gm([sec(g(alone, t, 'no-tool')) for t in clean])
print(f"\nThe 230 put together (Claude Code alone: {sum(g(alone, t, 'no-tool')['correct'] for t in clean)} right, typical {a0:.2f} s)")
print(f"  third version, as run:        right {sum(g(v3, t)['correct'] for t in clean)}, typical {t3:.2f} s, no-step {sum(1 for t in clean if not g(v3, t)['tools'])}, {100 * (1 - t3 / a0):.0f}% less time than alone")
for label, new in (('run 1', r1), ('run 2', r2)):
    typ, right, zero, less, lo, hi = whole(new)
    print(f"  fourth, 203 on file + {label}: right {right}, typical {typ:.2f} s, no-step {zero}, {100 * less:.0f}% less time than alone ({100 * lo:.0f} to {100 * hi:.0f})")
both = gm([math.sqrt(sec(g(r1, t)) * sec(g(r2, t))) if t in ch else sec(g(v3, t)) for t in clean])
print(f"  fourth, both runs averaged on the 27: typical {both:.2f} s, {100 * (1 - both / a0):.0f}% less time than alone")
print('\nwrong in the fourth version:', [(t, lab, g(d, t)['filePath']) for t in ch for lab, d in (('run 1', r1), ('run 2', r2)) if not g(d, t)['correct']])
print('usd counted:', round(sum((g(d, t).get('cost') or 0) for t in ch for d in (r1, r2)), 2))
