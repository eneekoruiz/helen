"""juntar.py archivo...: en cada choque deja las dos partes, primero la mia. Lo que haya que afinar, despues a mano."""
import re, sys
for p in sys.argv[1:]:
    s = open(p, encoding='utf-8').read()
    s, n = re.subn(r'<<<<<<< [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n', lambda m: m[1] + m[2], s, flags=re.S)
    open(p, 'w', encoding='utf-8').write(s)
    print(p, n)
