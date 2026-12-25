"""Keeps both sides of every conflict, and joins by itself the lines that only grow: imports, tools of a specialist, lists."""
import re, subprocess, sys, pathlib
files = subprocess.run(['git','diff','--name-only','--diff-filter=U'],capture_output=True,text=True).stdout.split()
root = pathlib.Path(subprocess.run(['git','rev-parse','--show-toplevel'],capture_output=True,text=True).stdout.strip())
def names(t): return [x.strip() for x in t.split(',') if x.strip()]
def join(a, b):
    """The same line grown on both sides: `import { … } from x` or `{ id: x, …, tools: [ … ] }`."""
    A, B, used = a.split('\n'), b.split('\n'), set()
    out = []
    for line in A:
        k = re.match(r"(import (?:type )?\{)([^}]*)(\} from '[^']+';)$", line)
        t = re.match(r"(  \{ id: '[a-z]+', .*tools: \[)([^\]]*)(\] \},)$", line)
        m = k or t
        if m:
            for i, other in enumerate(B):
                n = re.match(re.escape(m.group(1))+r"([^}\]]*)"+re.escape(m.group(3))+'$', other) if k else re.match(r"  \{ id: '([a-z]+)', .*tools: \[([^\]]*)\] \},$", other)
                if not n or i in used: continue
                if t and n.group(1) != re.match(r"  \{ id: '([a-z]+)'", line).group(1): continue
                more = names(n.group(1) if k else n.group(2))
                have = names(m.group(2)); both = have + [x for x in more if x not in have]
                if k: both.sort(key=lambda x: re.sub(r'^type ', '', x).lower()); line = m.group(1)+' '+', '.join(both)+' '+m.group(3)
                else: line = m.group(1)+', '.join(both)+m.group(3)
                used.add(i); break
        else:
            for i, other in enumerate(B):
                if i in used or line == other: 
                    if line == other and i not in used and re.match(r'import ', line): used.add(i); break
                    continue
                pre = len([1 for _ in __import__('itertools').takewhile(lambda c: c[0]==c[1], zip(line, other))])
                if pre < 25 or line.count(', ') < 3 or other.count(', ') < 3: continue
                end = re.search(r'[\])};,]*$', line).group(0)
                if re.search(r'[\])};,]*$', other).group(0) != end: continue
                ta, tb = line[:len(line)-len(end)].split(', '), other[:len(other)-len(end)].split(', ')
                line = ', '.join(ta + [x for x in tb if x not in ta]) + end; used.add(i); break
        out.append(line)
    rest = [l for i, l in enumerate(B) if i not in used]
    return '\n'.join(out) + '\n'.join(rest) if not rest or rest == [''] else '\n'.join([l for l in out[:-1]] + rest)
for f in files:
    p = root / f; s = p.read_text()
    s = re.sub(r'<<<<<<< [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n', lambda m: join(m.group(1), m.group(2)), s, flags=re.S)
    p.write_text(s); print('union', f)
