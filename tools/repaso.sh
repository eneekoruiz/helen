#!/bin/bash
# repaso.sh <id> <phone|small|desktop> <light|dark> <paginas>: fotos de un repaso, en una tira
cd /home/claude/plan/ui/harness; export BASE=http://localhost:4320 WAIT=1500; n=${4:-6}
for i in $(seq 0 $((n-1))); do node shot.mjs r$i /repaso/$1 "" $2 $3 "await page.waitForTimeout(800); for (let k = 0; k < $i; k++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(650); }" | grep -v "GPU stall\|desborda"; done
python3 - $n <<'P'
from PIL import Image
import sys
ims=[Image.open(f'/home/claude/plan/ui/harness/out-r{i}.png') for i in range(int(sys.argv[1]))]
w=sum(i.width for i in ims)+20*(len(ims)-1); h=max(i.height for i in ims)
o=Image.new('RGB',(w,h),'#888'); x=0
for i in ims: o.paste(i,(x,0)); x+=i.width+20
if w>2600: o=o.resize((2600,int(h*2600/w)))
o.save('/tmp/tira.png')
P
