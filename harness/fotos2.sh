#!/bin/bash
cd /home/claude/plan/ui/harness; export BASE=http://localhost:4320 WAIT=1000; S=${1:-light}; D=${2:-phone}
V="document.querySelector('.view')"; O="document.querySelector('.over__body')"
node shot.mjs a1 /finanzas "" $D $S "await page.getByRole('button', { name: '25 €', exact: true }).click(); await page.getByLabel('Una parte').check(); await page.waitForTimeout(200)"
node shot.mjs a2 /finanzas "" $D $S "await page.getByRole('button', { name: '25 €', exact: true }).click(); await page.getByLabel('Una parte').check(); await page.evaluate(() => { $O.scrollTop = 5000 }); await page.waitForTimeout(200)"
node shot.mjs a3 /finanzas "" $D $S "await page.getByRole('button', { name: 'Contarlas' }).click(); await page.waitForTimeout(200)"
node shot.mjs a4 /finanzas "" $D $S "await page.getByRole('button', { name: 'Decir cuánto hay en Ahorros' }).click(); await page.waitForTimeout(200)"
node shot.mjs a5 /finanzas "" $D $S "await page.getByRole('button', { name: 'He comprado' }).click(); await page.getByRole('button', { name: 'Añadir una de 10 €' }).click(); await page.getByRole('button', { name: 'Añadir una de 10 €' }).click(); await page.getByLabel('Añadir otro valor').fill('50'); await page.getByRole('button', { name: 'Añadir una de ese valor' }).click(); await page.waitForTimeout(200)"
node shot.mjs a6 /finanzas "" $D $S "await page.getByRole('tab', { name: 'Historial' }).click(); await page.getByRole('searchbox').fill('ane'); await page.waitForTimeout(200)"
node shot.mjs a7 /control "" $D $S
node shot.mjs a8 /finanzas "" $D $S "await page.evaluate(() => { $V.scrollTop = 5000 }); await page.waitForTimeout(200)"
python3 - <<'PY'
from PIL import Image
im=[Image.open(f'out-a{i}.png') for i in range(1,9)]
w,h=im[0].size; cols=4
sheet=Image.new('RGB',(w*cols+20*(cols-1),h*2+20),'#888')
for i,x in enumerate(im): sheet.paste(x,((i%cols)*(w+20),(i//cols)*(h+20)))
sheet.save('tira.png')
PY
