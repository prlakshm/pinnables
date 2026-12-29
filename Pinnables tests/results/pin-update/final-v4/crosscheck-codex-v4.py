import json, math, random
# Second, separate calculation of the Codex fourth-version headline, written after the run to check analyze-codex-v4.py.
D='/private/tmp/claude-501/s/322370021228/scratchpad/rb/data/'
J=lambda f: json.load(open(D+f))
clean=J('slices.json')['clean']; rc=J('v4-codex-run-cases.json'); K=J('v4-codex-prompt-classes.json')
def arm(files, suffix):
    out={}
    for f in files:
        for k,v in J(f).items():
            t,a=k.rsplit(':',1)
            if a==suffix: out[t]=v
    return out
alone=arm(['codex-gpt-6.2-sol-high.json','full-codex-gpt-6.2-sol-high.json'],'no-tool')
second=arm(['final-codex-gpt-6.2-sol-high.json','full-codex-gpt-6.2-sol-high.json'],'pinnables-new')
fresh=arm(['v4-codex-gpt-6.2-sol-high.json'],'pinnables-new')
assert len(alone)==230 and len(second)==230 and len(fresh)==67 and set(fresh)==set(rc['changed'])|set(rc['control'])
fourth={c:(fresh[c] if c in rc['changed'] else second[c]) for c in clean}
sec=lambda v: v['ms']/1000 if v['correct'] else 120.0
logs=[math.log(sec(fourth[c]))-math.log(sec(alone[c])) for c in clean]
ratio=math.exp(sum(logs)/len(logs)); typ=math.exp(sum(math.log(sec(fourth[c])) for c in clean)/230)
rng=random.Random(99); boots=sorted(math.exp(sum(rng.choice(logs) for _ in logs)/len(logs)) for _ in range(20000))
print('CROSS-CHECK right %d/230 | alone %d/230 | typical %.3fs | alone typical %.3fs | ratio %.4f = %.1f%% less time (%.1f to %.1f) | no command %d' % (sum(v['correct'] for v in fourth.values()), sum(v['correct'] for v in alone.values()), typ, math.exp(sum(math.log(sec(alone[c])) for c in clean)/230), ratio, 100*(1-ratio), 100*(1-boots[int(.975*20000)]), 100*(1-boots[int(.025*20000)]), sum(v['commands']==0 for v in fourth.values())))
print('where the 230 come from: on file %d (finished %s..%s UTC) | fresh %d (finished %s..%s UTC)' % (sum(c not in rc['changed'] for c in clean), min(second[c]['finishedAt'] for c in clean if c not in rc['changed'])[11:16], max(second[c]['finishedAt'] for c in clean if c not in rc['changed'])[11:16], len(rc['changed']), min(fresh[c]['finishedAt'] for c in rc['changed'])[11:19], max(fresh[c]['finishedAt'] for c in rc['changed'])[11:19]))
ch=rc['changed']; print('changed pins: input tokens differ from the run on file on', sum(fresh[c]['usage']['input_tokens']!=second[c]['usage']['input_tokens'] for c in ch if second[c]['commands']==0), 'of', sum(second[c]['commands']==0 for c in ch), 'that used no command there | control: identical on', sum(fresh[c]['usage']['input_tokens']==second[c]['usage']['input_tokens'] for c in rc['control'] if second[c]['commands']==0 and fresh[c]['commands']==0))
print('fresh runs: slowest %.1fs, fastest %.1fs | any with commands: %s' % (max(v['ms'] for v in fresh.values())/1000, min(v['ms'] for v in fresh.values())/1000, [(c,v['commands']) for c,v in fresh.items() if v['commands']]))
print('control runs that used a command in either session:', [(c, second[c]['commands'], fresh[c]['commands']) for c in rc['control'] if second[c]['commands'] or fresh[c]['commands']])
z=[math.log(fresh[c]['ms']/second[c]['ms']) for c in rc['control'] if fresh[c]['commands']==0 and second[c]['commands']==0]
rng=random.Random(3); bz=sorted(math.exp(sum(rng.choice(z) for _ in z)/len(z)) for _ in range(20000))
print('AFTER THE FACT (not the pre-set drift measure): control prompts with no command in both, n %d, this session / on file = %.3f (%.3f-%.3f)' % (len(z), math.exp(sum(z)/len(z)), bz[500], bz[19500]))
# The same headline if the fresh times were divided by that after-the-fact figure, for the record only.
d=math.exp(sum(z)/len(z)); adj=lambda c: (fourth[c]['ms']/1000/d if c in ch and fourth[c]['correct'] else sec(fourth[c]))
print('for the record only: headline with the fresh times divided by %.3f = ratio %.4f (%.1f%% less time)' % (d, math.exp(sum(math.log(adj(c)/sec(alone[c])) for c in clean)/230), 100*(1-math.exp(sum(math.log(adj(c)/sec(alone[c])) for c in clean)/230))))
print('\nthe 37 fresh answers (third-version pins first):')
for c in K['third']+K['fourth']:
    v=fresh[c]; print('  %-28s %s  got %-48s %.1fs  name=%-24s | on file: %s %.1fs cmds %d' % (c, 'RIGHT' if v['correct'] and v['filePath']==v['expected'] else ('right*' if v['correct'] else 'WRONG'), v['filePath'], v['ms']/1000, v['componentName'], 'right' if second[c]['correct'] else 'WRONG', second[c]['ms']/1000, second[c]['commands']))
