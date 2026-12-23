from PIL import Image, ImageDraw
W,H=1800,956; w=416; h=round(852*w/393); g=(W-4*w)//5
out=Image.new('RGB',(W,H),'#dfe7f7')
for i in range(4):
    im=Image.open(f'out-r{i+1}.png').convert('RGB').resize((w,h),Image.LANCZOS)
    m=Image.new('L',(w*4,h*4),0); ImageDraw.Draw(m).rounded_rectangle((0,0,w*4-1,h*4-1),radius=36*4,fill=255); m=m.resize((w,h),Image.LANCZOS)
    out.paste(im,(g+i*(w+g),(H-h)//2),m)
out.save('/home/claude/wt/ui/docs/images/helen-movil.webp',quality=86,method=6); out.resize((900,478)).save('mini.png')
