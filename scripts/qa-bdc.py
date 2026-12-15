"""Run from repository root with Playwright and Chromium. All requests intercepted."""
import os
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

server = Path('scripts/serve-m02.mjs').read_text()
html = json.loads(next(line for line in server.splitlines()
                       if line.startswith("app.get('/modulo-02.html'")).split('.send(', 1)[1][:-3])
advisor = Path('web-clasa/clasa-advisor-preview.js').read_text()
row = [''] * 27
row[:8] = ['Persona QA', '5500000001', 'Auto', 'COMPRA CONTADO',
           'Seguimiento', 'Revisar propuesta', 'QA', '2026-12-14T12:30']
row[10], row[18], row[25] = 'QA-001', 'qa@example.invalid', '2026-12-14T10:00'
blocked = row.copy()
blocked[0], blocked[1], blocked[7], blocked[9], blocked[10] = 'Bloqueada', '5500000002', '', 'NO CONTACTAR', 'QA-002'
rows = [row, blocked]
errors = []

def intercept(route):
    url = route.request.url
    if url == 'https://qa.invalid/bdc':
        return route.fulfill(content_type='text/html', body=html)
    if url == 'https://qa.invalid/api/m02?source=main':
        return route.fulfill(json={'write': True, 'values': [[], *rows]})
    if url == 'https://qa.invalid/web':
        return route.fulfill(content_type='text/html', body='<meta charset="utf-8"><clasa-advisor></clasa-advisor><script data-isolated src="/advisor.js"></script>')
    if url == 'https://qa.invalid/advisor.js':
        return route.fulfill(content_type='application/javascript', body=advisor)
    if url.startswith("https://qa.invalid/soac-"):
        return route.fulfill(path="public/"+url.split("/")[-1])
    if url.endswith('/api/catalogo-inventario'):
        return route.fulfill(json={'vehicles':[{'marca':'QA','modelo':'Auto','anio':2023,'precio':200000}]})
    if url.endswith('?action=contact-check'):
        return route.fulfill(status=409,json={'error':'Contacto restringido'})
    if url.endswith('?action=edit'):
        edit = route.request.post_data_json
        assert edit['folio'] == row[10]
        for change in edit['changes']:
            assert row[change['column']] == change['previous']
            row[change['column']] = change['value']
        return route.fulfill(json={'ok':True,'values':row,'folio':row[10],'verifiedSources':True})
    if url.startswith(('https://qa.invalid/api/seguimiento?', 'https://qa.invalid/api/calendar-live')):
        print(url)
        return route.fulfill(json={})
    errors.append(url)
    route.abort()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path='/usr/bin/chromium', args=['--disable-dev-shm-usage'])
    width = int(os.environ.get('QA_WIDTH','1280'))
    ctx = browser.new_context(service_workers='block', viewport={'width':width,'height':900})
    ctx.route('**/*', intercept)
    page = ctx.new_page()
    page.set_default_timeout(2500)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.clock.install(time='2026-12-14T18:29:00Z')
    page.goto('https://qa.invalid/bdc')
    print('Chromium',browser.version,'anchura',width)
    page.wait_for_selector('#metrics strong')
    assert page.locator('#queue').is_disabled()
    page.clock.fast_forward(65000)
    assert page.locator('#queue').is_enabled()
    assert 'Persona QA' in page.inner_text('#list')
    page.click('#lookup summary')
    page.fill('#search', '+52 (55) 0000-0001')
    page.click('#lookup-result button')
    assert page.locator('[name=nextContact]').input_value() == row[7]
    page.click('#whatsapp-link')
    page.wait_for_function("document.querySelector('#error').textContent.length > 0")
    page.click('#finish-management')
    page.select_option('#outcome', label='Sin respuesta')
    page.fill('#outcome-notes','Intento sintético')
    assert 'concluir' in page.inner_text('#save')
    page.click('#save')
    assert 'hora posterior' in page.inner_text('#error')
    page.fill('[name=nextContact]', '2026-12-14T13:15')
    page.click('#save')
    page.wait_for_selector('#dialog', state='hidden')
    assert row[7]=='2026-12-14T13:15' and row[24].startswith('Sin respuesta')
    assert page.locator('#queue').is_disabled()
    page.clock.fast_forward(46*60000)
    assert page.locator('#queue').is_enabled()
    print('OK rechazo contacto, calificación, guardado simulado, relectura, segundo turno')
    page.fill('#search', row[18])
    assert page.locator('#lookup-result button').count() == 0
    page.select_option('#filter','work')
    page.fill('#search', blocked[10])
    assert page.locator('#lookup-result button').count()==0
    page.select_option('#filter','restricted')
    page.click('#lookup-result button')
    assert page.locator('#closure-panel').is_hidden()
    print('OK turno CDMX, teléfono, correo ambiguo, folio restringido')
    for number in range(1, 13):
        page.goto('https://qa.invalid/web')
        page.get_by_text('Comenzar mi atención').click()
        page.fill('[name=name]', 'Prueba')
        page.get_by_text('Continuar', exact=True).click()
        if number > 1:
            page.locator('.cards button').filter(has=page.get_by_text(f'{number:02}', exact=True)).click()
            assert page.locator('.body h1').inner_text()
        def click(text):
            page.get_by_text(text, exact=True).first.click()
        if number == 1:
            assert page.locator('.cards button').count() == 11
            print('OK clasificación', number)
            continue
        if number in [2,3,6]:
            click('Seleccionar mi automóvil')
            click('Seleccionar')
        if number in [2,3]:
            click('AGENDAR MI CITA' if number == 2 else 'AGENDAR MI VISITA')
            click('Continuar')
            if number == 2:
                click('Transferencia bancaria')
            else:
                click('Asesor por llamada')
        elif number in [5,6]:
            if number == 5:
                page.locator('.body button.primary').first.click()
            for key,value in [('modelo','QA modelo'),('year','2020'),('km','30000')]:
                page.fill('[name='+key+']',value)
                click('Continuar')
            click('Original de agencia')
            click('Bueno')
            page.fill('[name=expected]','110000')
            click('Continuar')
            if number == 6:
                click('De contado')
        else:
            page.fill('[name=detail]','Consulta sintética')
            click('Continuar')
        if number in [2,5,6]:
            click('Continuar con mis datos')
        page.fill('[name=phone]','5500000000')
        page.fill('[name=email]','qa@example.invalid')
        page.check('input[type=checkbox]')
        click('Continuar')
        page.locator('.stars button').last.click()
        click('Finalizar')
        click('Enviar solicitud por WhatsApp oficial')
        assert 'sin envío' in page.inner_text('.body pre')
        assert len(ctx.pages)==1
        print('OK recorrido con consentimiento, calificación y simulación WhatsApp', number)
    assert not errors, errors
    browser.close()
