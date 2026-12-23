"""Three-way merge of npm lockfiles at package level: apply (base -> theirs) onto ours."""
import json, subprocess, sys, functools
def show(ref, p):
    return json.loads(subprocess.check_output(['git', 'show', f'{ref}:{p}']))
def main():
    path = sys.argv[1]
    ours = json.load(open(path, encoding='utf-8'))
    for spec in sys.argv[2:]:
        theirs_ref = spec
        base_ref = subprocess.check_output(['git', 'merge-base', 'main', theirs_ref], text=True).strip()
        base, theirs = show(base_ref, path)['packages'], show(theirs_ref, path)['packages']
        mine = ours['packages']
        for key in sorted(set(base) | set(theirs)):
            b, t, m = base.get(key), theirs.get(key), mine.get(key)
            if b == t: continue
            if key == '':
                for group in ('dependencies', 'devDependencies', 'overrides', 'engines'):
                    bg, tg = b.get(group, {}), t.get(group, {})
                    for name in set(bg) | set(tg):
                        if bg.get(name) != tg.get(name):
                            target = mine[''].setdefault(group, {})
                            if name in tg: target[name] = tg[name]
                            else: target.pop(name, None)
                    if group in mine['']: mine[''][group] = dict(sorted(mine[''][group].items()))
                continue
            if m == b or m == t or m is None and b is None:
                pass
            else:
                mv, tv = (m or {}).get('version'), (t or {}).get('version')
                print(f'  overlap {key}: ours {mv} / theirs {tv} / base {(b or {}).get("version")}')
                ver = lambda v: tuple(int(x) for x in v.split('-')[0].split('.')) if v else (-1,)
                if ver(mv) >= ver(tv): continue
            if t is None: mine.pop(key, None)
            else: mine[key] = t
        print('merged', theirs_ref)
    # npm sorts keys with localeCompare('en'); reuse node for the exact same order
    keys = json.loads(subprocess.run(['node', '-e', "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.stringify(JSON.parse(s).sort((a,b)=>a.localeCompare(b,'en')))))"], input=json.dumps(list(ours['packages'])), text=True, capture_output=True, check=True).stdout)
    ours['packages'] = {k: ours['packages'][k] for k in keys}
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(json.dumps(ours, indent=2, ensure_ascii=False) + '\n')
main()
