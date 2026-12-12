from playwright.sync_api import sync_playwright
from pathlib import Path
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium')
 for w in [390,768]:
  page=browser.new_page(viewport={'width':w,'height':900},has_touch=True)
  def handle(route):
   if route.request.url.endswith('/agencia-clasa.js'):
    return route.fulfill(path='web-clasa/agencia-clasa.js',content_type='application/javascript')
   if route.request.method=='GET':return route.continue_()
   route.abort()
  page.route('**/*',handle)
  page.goto('https://automotriz-clasa-sitio-publico.vercel.app/catalogo/',wait_until='domcontentloaded')
  page.get_by_label('Buscar automóvil').fill('Versa 2019')
  card=page.locator('.cl-car').filter(has_text='106,939')
  assert card.count()==1
  assert '62,650' in card.inner_text()
  assert page.locator('.cl-car').count()==2
  assert len(set(page.get_by_text('Solicitar información',exact=True).evaluate_all('links=>links.map(a=>a.href)')))==2
  assert card.get_by_text('Agendar mi visita').get_attribute('href')=='https://calendar.app.google/S1JFiGX2v1BHbWHY8'
  assert card.get_by_text('Solicitar información').get_attribute('href').startswith('https://wa.me/525560926407?')
  assert page.evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth')
  card.scroll_into_view_if_needed()
  page.wait_for_function("document.querySelector('.cl-car img')?.naturalWidth > 0")
  page.screenshot(path=f'/tmp/catalogo-{w}.png')
  card.locator('img').tap()
  dlg=page.locator('dialog.cl-gallery')
  dlg.wait_for()
  assert dlg.evaluate('d=>d.scrollWidth<=d.clientWidth+1')
  page.keyboard.press('ArrowLeft')
  assert '5 de 5' in dlg.inner_text()
  dlg.get_by_label('Mostrar foto 2').tap()
  assert '2 de 5' in dlg.inner_text()
  page.wait_for_function("document.querySelector('.cl-gallery>img').naturalWidth>0")
  page.wait_for_function("Array.from(document.querySelectorAll('.cl-gallery img')).every(e=>e.complete&&e.naturalWidth)")
  page.screenshot(path=f'/tmp/galeria-{w}.png')
  dlg.get_by_text('Cerrar',exact=True).click()
  dlg.wait_for(state='detached')
  print(w,'OK')
  page.close()
 browser.close()
