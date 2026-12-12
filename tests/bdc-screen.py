"""Run from repository root. All requests intercepted locally."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlparse
import json
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium')
 for width in [390,768,1280]:
  page=b.new_page(viewport={'width':width,'height':900})
  page.set_default_timeout(2500)
  errors=[]
  page.on("pageerror",lambda e:errors.append(str(e)))
  row=['Cliente de prueba','5555555555','Versa','Compra','Cita','Revisar cita','Equipo A','','','','PRUEBA-1']+['']*16
  row[11]='Financiera A'
  denied=row.copy()
  denied[11]='Financiera B'
  denied[9]='NO CONTACTAR'
  denied[10]='PRUEBA-2'
  posts=[]
  attempts=[]
  def stub(route):
   req=route.request
   path=urlparse(req.url).path
   if path=='/api/m02':
    if req.method=='POST':
     if 'contact-check' in req.url:
      return route.fulfill(status=409,json={'error':'Contacto restringido'})
     attempts.append(req.post_data_json)
     if len(attempts)==1:return route.fulfill(status=503,json={'error':'Error de prueba'})
     posts.append(req.post_data_json)
     for c in posts[-1]['changes']: row[c['column']]=c['value']
     return route.fulfill(json={'ok':True,'folio':row[10],'values':row})
    return route.fulfill(json={'values':[[],row,denied],'write':True})
   if path in ['/modulo-02.html','/soac-premium.css']:
    return route.fulfill(path='public'+path)
   route.abort()
  page.route('**/*',stub)
  page.goto('https://test.invalid/modulo-02.html')
  chat=page.locator('button.wa:not(#show-chat)')
  assert chat.count()==1,(errors,page.locator('body').inner_text()[:200])
  page.locator('#filter').select_option('finance')
  page.locator('#bank').select_option('Financiera B')
  assert page.locator('article').count()==1 and chat.count()==0
  page.locator('#pending').select_option('undated')
  assert page.locator('article').count()==0
  page.locator('#bank').select_option('Financiera A')
  assert page.locator('article a').first.get_attribute('href').endswith('folio=PRUEBA-1')
  chat.click()
  if width==1280:page.screenshot(path='/tmp/ficha-prueba.png')
  assert page.locator('#whatsapp').is_visible()
  assert page.locator('#dialog').evaluate('d=>d.scrollWidth<=d.clientWidth+1')
  page.locator('#whatsapp-link').click()
  page.get_by_text('Contacto restringido',exact=True).wait_for()
  assert len(page.context.pages)==1
  page.get_by_text('Limpiar',exact=True).click()
  page.locator('#save').click()
  assert not attempts
  page.locator('#close').click()
  page.get_by_text('Ver ficha',exact=True).first.click()
  task=page.locator('[name=nextAction]')
  assert task.input_value()=='Revisar cita' and not page.locator('#whatsapp').is_visible()
  task.fill('Verificar documentos')
  page.locator('[name=outcome]').fill('Documentación pendiente')
  page.locator('#save').click()
  page.get_by_text('Error de prueba',exact=True).wait_for()
  assert task.input_value()=='Verificar documentos' and row[5]=='Revisar cita'
  page.locator('#save').click()
  page.locator('#dialog').wait_for(state='hidden')
  assert len(posts)==1 and row[5]=='Verificar documentos' and row[24]=='Documentación pendiente' and not errors,errors
  print(width,'OK')
 b.close()
