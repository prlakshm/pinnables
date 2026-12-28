import json, math, random, statistics as st, os
from math import comb
# Codex with the fourth version's pin, assembled: the 193 prompts that did not change keep the results on file
# from the second-version run; the 37 changed prompts are run fresh, with 30 unchanged ones rerun as a control.
# Rules in PIN-UPDATE-PROTOCOL.md, "Codex run of the fourth version" and "Change of plan".
# Scoring as in analyze-v3.py: typical = geometric mean, a wrong answer counts as 120 s, intervals resample cases.
D = '/private/tmp/claude-501/s/322370021228/scratchpad/rb/data/'
L = lambda f: json.load(open(D + f)) if os.path.exists(D + f) else {}
clean = L('slices.json')['clean']; K = L('v4-codex-prompt-classes.json'); RC = L('v4-codex-run-cases.json')
same, third, fourth, bare = K['identical'], K['third'], K['fourth'], K['bare']
changed, control = RC['changed'], RC['control']
assert sorted(changed) == sorted(third + fourth) and all(c in same and c not in bare for c in control)
t = lambda v: v['ms'] / 1000 if v['correct'] else 120
gm = lambda xs: math.exp(st.mean(map(math.log, xs)))
def mc(b, c):
    n = b + c; return min(1, 2 * sum(comb(n, i) for i in range(min(b, c) + 1)) / 2 ** n) if n else 1
get = lambda d, s: {k.rsplit(':', 1)[0]: v for k, v in d.items() if k.endswith(':' + s)}
def arm(name, v):
    print('  %-12s right %d/%d (%.1f%%) | typical %.2fs | median raw %.2fs | commands/run %.2f | no command %d | counter usd %.2f' % (name, sum(x['correct'] for x in v), len(v), 100 * st.mean(x['correct'] for x in v), gm([t(x) for x in v]), st.median(x['ms'] / 1000 for x in v), st.mean(x['commands'] for x in v), sum(x['commands'] == 0 for x in v), sum(x.get('usd') or 0 for x in v)))
def cmp(label, A, B, cs, show=False):
    random.seed(7); lr = [math.log(t(A[c]) / t(B[c])) for c in cs]
    bs = sorted(math.exp(sum(random.choice(lr) for _ in lr) / len(lr)) for _ in range(10000)); g = math.exp(st.mean(lr))
    won = [c for c in cs if A[c]['correct'] and not B[c]['correct']]; lost = [c for c in cs if B[c]['correct'] and not A[c]['correct']]
    print('  %s: ratio %.3f (%.3f-%.3f) = %.0f%% less time (%.0f to %.0f) | less time on %d/%d | gained %d lost %d, exact p=%.3f' % (label, g, bs[250], bs[9750], 100 * (1 - g), 100 * (1 - bs[9750]), 100 * (1 - bs[250]), sum(x < 0 for x in lr), len(lr), len(won), len(lost), mc(len(won), len(lost))))
    if show: print('    gained', won, '\n    lost', lost)
    return lr
c1 = L('codex-gpt-6.2-sol-high.json'); full = L('full-codex-gpt-6.2-sol-high.json'); fin = L('final-codex-gpt-6.2-sol-high.json')
A = {**get(c1, 'no-tool'), **get(full, 'no-tool')}; O = get(c1, 'pinnables'); V2 = {**get(fin, 'pinnables-new'), **get(full, 'pinnables-new')}
name = os.environ.get('V4_CODEX', 'v4-codex-gpt-6.2-sol-high.json')
fresh = get(L(name), 'pinnables-new') if not name.startswith('__v2') else {c: V2[c] for c in changed + control}
if name == '__v2slow__': fresh = {c: {**v, 'ms': v['ms'] * 1.2} for c, v in fresh.items()}; print('SELF-TEST 2: the same results made 20% slower. Expect drift 1.200 and a drift-adjusted figure equal to self-test 1 (0.386, 2.01 s).')
if name == '__v2__': print('SELF-TEST: the second version\'s results stand in for the fresh runs. Expect 224 right, 2.01 s, 61% less, drift 1.000.')
print('file', name, '| fresh records', len(fresh), 'of', len(changed) + len(control), '| changed missing', [c for c in changed if c not in fresh], '| control missing', [c for c in control if c not in fresh], '| not asked for', [c for c in fresh if c not in changed and c not in control])
flags = (('error text', lambda v: v.get('err')), ('rate-limited', lambda v: v.get('rateLimited')), ('timed out', lambda v: v.get('timedOut')), ('retried', lambda v: v.get('retried')), ('no usage', lambda v: not v.get('usage')), ('no file named', lambda v: not v.get('filePath')))
print('validity of the fresh records: ' + ' | '.join('%s %d' % (n, sum(bool(f(v)) for v in fresh.values())) for n, f in flags))
for k, v in fresh.items():
    if any(f(v) for _, f in flags): print('   flagged', k, '| err', v.get('err'), '| rateLimited', v.get('rateLimited'), '| timedOut', v.get('timedOut'), '| retried', v.get('retried'), '| file', v.get('filePath'), '| s', round(v['ms'] / 1000, 1))
if fresh:
    ts = sorted(v['finishedAt'] for v in fresh.values()); print('fresh runs', ts[0][:19], 'to', ts[-1][:19], 'UTC | results on file ran', min(v['finishedAt'] for v in V2.values())[:16], 'to', max(v['finishedAt'] for v in V2.values())[:16], '| alone', min(v['finishedAt'] for v in A.values())[:16], 'to', max(v['finishedAt'] for v in A.values())[:16])
if any(c not in fresh for c in changed):
    print('NOT COMPLETE: a changed pin has no fresh result, so there is no assembled number yet.')
else:
    V4 = {c: (fresh[c] if c in changed else V2[c]) for c in clean}
    ctl = [c for c in control if c in fresh]
    print('\n== CONTROL:', len(ctl), 'unchanged prompts, this session against the results on file (drift between sessions, and noise)'); arm('on file', [V2[c] for c in ctl]); arm('this session', [fresh[c] for c in ctl])
    cmp('this session vs on file, same text', fresh, V2, ctl, True)
    print('    same verdict (right or wrong) on', sum(fresh[c]['correct'] == V2[c]['correct'] for c in ctl), 'of', len(ctl), '| same file named on', sum(fresh[c]['filePath'] == V2[c]['filePath'] for c in ctl))
    both = [c for c in ctl if fresh[c]['correct'] and V2[c]['correct']]
    dl = [math.log(fresh[c]['ms'] / V2[c]['ms']) for c in both]
    random.seed(5); db = sorted(math.exp(st.mean(random.choices(dl, k=len(dl)))) for _ in range(10000)) if dl else [1] * 10000
    drift = math.exp(st.mean(dl)) if dl else 1.0; lo, hi = db[250], db[9750]; drifted = not (lo <= 1 <= hi)
    print('    DRIFT, raw seconds on the %d right in both: this session / on file = %.3f (%.3f-%.3f) -> %s' % (len(both), drift, lo, hi, 'interval excludes 1: the headline is the drift-adjusted figure' if drifted else 'interval includes 1: the headline is the figure as measured'))
    z = [c for c in ctl if fresh[c]['commands'] == 0 and V2[c]['commands'] == 0]
    if z:
        zr = [math.log(fresh[c]['ms'] / V2[c]['ms']) for c in z if fresh[c]['correct'] and V2[c]['correct']]
        d = [fresh[c]['usage']['input_tokens'] - V2[c]['usage']['input_tokens'] for c in z if fresh[c].get('usage') and V2[c].get('usage')]
        print('    answered with no command in both: n %d, time ratio %.3f | input tokens identical on %d of %d (same prompt should cost the same), differences seen %s' % (len(z), math.exp(st.mean(zr)) if zr else float('nan'), sum(x == 0 for x in d), len(d), sorted(set(d))[:8]))
    print('\n== ASSEMBLED 230: 193 unchanged prompts on file + 37 changed pins run fresh'); arm('alone', [A[c] for c in clean]); arm('second pin', [V2[c] for c in clean]); arm('fourth pin', [V4[c] for c in clean])
    cmp('AS MEASURED fourth pin vs Codex alone', V4, A, clean, True); cmp('second pin vs Codex alone (on file)', V2, A, clean); cmp('fourth vs second pin', V4, V2, clean, True)
    # Drift-adjusted: the fresh times of right answers are divided by the control's drift; a wrong answer stays 120 s.
    tadj = lambda c, d: (V4[c]['ms'] / 1000 / d if c in changed and V4[c]['correct'] else t(V4[c]))
    g = math.exp(st.mean(math.log(tadj(c, drift) / t(A[c])) for c in clean))
    random.seed(13); bs = []
    for _ in range(5000):
        d = math.exp(st.mean(random.choices(dl, k=len(dl)))) if dl else 1.0
        bs.append(math.exp(st.mean(math.log(tadj(c, d) / t(A[c])) for c in random.choices(clean, k=len(clean)))))
    bs.sort(); print('  DRIFT-ADJUSTED fourth pin vs Codex alone: ratio %.3f (%.3f-%.3f) = %.0f%% less time (%.0f to %.0f) | typical %.2fs' % (g, bs[125], bs[4875], 100 * (1 - g), 100 * (1 - bs[4875]), 100 * (1 - bs[125]), gm([tadj(c, drift) for c in clean])))
    oc = [c for c in clean if c in O]
    print('\n== the', len(oc), 'cases that also have the first pin'); arm('first pin', [O[c] for c in oc]); arm('fourth pin', [V4[c] for c in oc]); cmp('fourth vs first pin', V4, O, oc, True)
    for label, ids in (('third version', third), ('fourth version', fourth), ('either', changed)):
        print('\n== pins changed by the', label, '|', len(ids), '| all fresh'); arm('alone', [A[c] for c in ids]); arm('second pin', [V2[c] for c in ids]); arm('fourth pin', [V4[c] for c in ids])
        lc = cmp('fourth vs second pin', V4, V2, ids, True)
        rr = [math.log(V4[c]['ms'] / V2[c]['ms']) for c in ids if V4[c]['correct'] and V2[c]['correct']]
        if rr: print('    raw seconds on the %d right in both: fourth / second = %.3f | divided by the drift %.3f = %.3f' % (len(rr), math.exp(st.mean(rr)), drift, math.exp(st.mean(rr)) / drift))
        print('    runs that used a command: second %d, fourth %d of %d' % (sum(V2[c]['commands'] > 0 for c in ids), sum(V4[c]['commands'] > 0 for c in ids), len(ids)))
    print('\n== wrong with the fourth pin (assembled)')
    for c in clean:
        if not V4[c]['correct']: print('  ', c, '| want', V4[c]['expected'], '| got', V4[c]['filePath'], '| commands', V4[c]['commands'], '| alone', 'right' if A[c]['correct'] else 'wrong', '| second pin', 'right' if V2[c]['correct'] else 'wrong', '|', 'carried over from the result on file' if c not in changed else 'fresh, changed by the third version' if c in third else 'fresh, changed by the fourth version')
    print('== wrong alone:', [c for c in clean if not A[c]['correct']])
    print('== wrong with the second pin:', [c for c in clean if not V2[c]['correct']])
    u = [v['usage'] for v in fresh.values() if v.get('usage')]
    print('fresh runs, tokens: input', sum(x.get('input_tokens', 0) for x in u), 'cached', sum(x.get('cached_input_tokens', 0) for x in u), 'output', sum(x.get('output_tokens', 0) for x in u), '| counter usd', round(sum(v.get('usd') or 0 for v in fresh.values()), 2))
