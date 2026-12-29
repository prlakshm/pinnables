import json, math, random, collections, sys
D = json.load(open('/private/tmp/claude-501/s/322370021228/scratchpad/rb/data/dev-v4-claude.json'))
rows = list(D.values())
WRONG_S = 120.0
def secs(r): return r['ms'] / 1000 if r['correct'] else WRONG_S
def gm(xs): return math.exp(sum(math.log(x) for x in xs) / len(xs)) if xs else float('nan')
def med(xs):
    s = sorted(xs); n = len(s)
    return float('nan') if not n else (s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2)
print('runs recorded:', len(rows), '| with an error text:', sum(1 for r in rows if r.get('err')))
cells = collections.defaultdict(list)
for r in rows: cells[(r['model'], r['group'], r['q'], r['arm'])].append(r)
print('\nmodel              pins     question  arm  runs right  runs-with-steps  steps  median-s  typical-s')
for k in sorted(cells):
    v = cells[k]
    print(f"{k[0]:18} {k[1]:8} {k[2]:8} {k[3]:4} {len(v):4} {sum(r['correct'] for r in v):5} {sum(1 for r in v if r['tools']):10} {sum(len(r['tools']) for r in v):10} {med([r['ms']/1000 for r in v]):9.2f} {gm([secs(r) for r in v]):9.2f}")
def steps(model, group, q, arm): return sum(1 for r in cells[(model, group, q, arm)] if r['tools'])
def wrong(model, group, q, arm): return sum(1 for r in cells[(model, group, q, arm)] if not r['correct'])
O = 'claude-opus-5-5'; H = 'claude-haiku-5-5'
print('\nRules')
worse = [(k[:3]) for k in cells if k[3] == 'v4' and wrong(*k[:3], 'v4') > wrong(*k[:3], 'v3')]
print(' 1. no arm of the fourth has more wrong answers than the third:', 'PASS' if not worse else 'FAIL ' + str(worse))
a, b = steps(O, 'factory', 'orig', 'v3'), steps(O, 'factory', 'orig', 'v4')
print(f' 2. Opus, factory pins, benchmark question: steps in {a} -> {b} runs; at most half:', 'PASS' if b <= a / 2 else 'FAIL')
a, b = steps(O, 'factory', 'neutral', 'v3'), steps(O, 'factory', 'neutral', 'v4')
print(f' 3. Opus, factory pins, neutral question: steps in {a} -> {b} runs; at most the third plus 1:', 'PASS' if b <= a + 1 else 'FAIL')
a = steps(O, 'title', 'orig', 'v3') + steps(O, 'title', 'para', 'v3'); b = steps(O, 'title', 'orig', 'v4') + steps(O, 'title', 'para', 'v4')
print(f' 4. Opus, title pins: steps in {a} -> {b} runs; at most half:', 'PASS' if b <= a / 2 else 'FAIL')
# paired time, same pin, question and repeat, run side by side
def paired(model, groups, qs):
    by = collections.defaultdict(dict)
    for r in rows:
        if r['model'] == model and r['group'] in groups and r['q'] in qs: by[(r['testId'], r['q'], r['rep'])][r['arm']] = r
    pairs = [(k[0], math.log(secs(v['v4']) / secs(v['v3']))) for k, v in by.items() if 'v3' in v and 'v4' in v]
    if not pairs: return None
    ids = sorted({p[0] for p in pairs}); per = collections.defaultdict(list)
    for t, x in pairs: per[t].append(x)
    point = math.exp(sum(x for _, x in pairs) / len(pairs))
    random.seed(20261228); boots = []
    for _ in range(4000):
        pick = [random.choice(ids) for _ in ids]; xs = [x for t in pick for x in per[t]]
        boots.append(math.exp(sum(xs) / len(xs)))
    boots.sort()
    return point, boots[100], boots[3899], len(pairs)
print('\nTime, fourth over third, pairs run side by side (below 1 = less time; interval resamples pins)')
for label, model, groups, qs in [('Opus, factory, benchmark question', O, ['factory'], ['orig']), ('Opus, factory, neutral question', O, ['factory'], ['neutral']), ('Opus, title pins, both questions', O, ['title'], ['orig', 'para']), ('Opus, all changed pins, all questions', O, ['factory', 'title'], ['orig', 'neutral', 'para']), ('Haiku, all changed pins', H, ['factory', 'title'], ['orig'])]:
    p = paired(model, groups, qs)
    if p: print(f'  {label:40} {p[0]:.3f}  ({p[1]:.3f} to {p[2]:.3f})  pairs {p[3]}')
print('\nRuns with steps (what the agent did)')
for r in sorted(rows, key=lambda r: (r['model'], r['arm'], r['q'], r['testId'])):
    if r['tools']: print(f"  {r['model'][7:13]:6} {r['arm']} {r['q']:8} {r['testId']:28} {'ok   ' if r['correct'] else 'WRONG'} " + ' ; '.join(t['name'] + ' ' + t['input'][:70] for t in r['tools'][:3]))
print('\nWrong answers')
for r in rows:
    if not r['correct']: print(f"  {r['model']} {r['arm']} {r['q']} {r['testId']} said {r['filePath']} expected {r['expected']}")
