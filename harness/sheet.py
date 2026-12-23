import sys
from PIL import Image
names=sys.argv[2:]; ims=[Image.open(f'/home/claude/plan/ui/harness/out-{n}.png').convert('RGB') for n in names]
w=sum(i.width for i in ims)+10*(len(ims)-1); im=Image.new('RGB',(w,max(i.height for i in ims)),'#888'); x=0
for i in ims: im.paste(i,(x,0)); x+=i.width+10
im.save(sys.argv[1])
