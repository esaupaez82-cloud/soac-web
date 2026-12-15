"""Mi espacio CLASA. Local HTML and synthetic responses, no external traffic."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

page_html = Path('public/mi-espacio-clasa.html').read_text()
origin = 'https://qa.invalid'
sdk = 'https://www.gstatic.com/firebasejs/11.10.0/'
auth = """
export const getAuth=()=>({}),inMemoryPersistence={},setPersistence=async()=>{},signOut=async()=>{};
export class GoogleAuthProvider{setCustomParameters(){}}
export const signInWithPopup=async()=>({user:{getIdToken:async()=>'fixture'}});
"""


def verify(browser, width):
    context = browser.new_context(viewport={'width': width, 'height': 840}, service_workers='block')
    errors, identifiers, logouts, delayed = [], [], [], []

    def intercept(route):
        req = route.request
        if req.url == origin + '/':
            return route.fulfill(content_type='text/html', body=page_html)
        if req.url in (sdk+'firebase-app.js', sdk+'firebase-auth.js'):
            script = auth if req.url.endswith('auth.js') else 'export const initializeApp=()=>({});'
            return route.fulfill(content_type='application/javascript', body=script,
                                 headers={'Access-Control-Allow-Origin': origin})
        prefix = origin + '/api/customer-portal?action='
        action = req.url.removeprefix(prefix)
        if action == 'config':
            return route.fulfill(json={'firebase': {}})
        if action == 'session':
            return route.fulfill(status=401, json={'error': 'QA'})
        if action == 'login' and req.post_data_json == {'idToken': 'fixture'}:
            return route.fulfill(json={'state': 'linked', 'operation': 'Compra de contado'})
        if action == 'reactivate' and req.post_data_json['confirm'] is True:
            key = req.post_data_json['requestId']
            identifiers.append(key)
            if len(identifiers) == 3:
                return route.fulfill(status=401, json={'error': 'QA'})
            response = {'ok': True, 'status': 'EXISTENTE ACTUALIZADO Y VERIFICADO',
                        'requestId': 'other' if len(identifiers) == 1 else key}
            if len(identifiers) == 4:
                delayed.append((route, response))
                return
            return route.fulfill(json=response)
        if action == 'logout':
            logouts.append(True)
            return route.fulfill(json={'ok': len(logouts) != 1})
        errors.append(req.url)
        route.abort()

    context.route('**/*', intercept)
    page = context.new_page()
    page.on('dialog', lambda dialog: dialog.accept())
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(3000)
    page.goto(origin + '/')
    page.click('#login')
    expect(page.locator('#operation')).to_contain_text('Compra de contado')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.click('#resume')
    result = page.locator('#reactivation-result')
    expect(result).to_contain_text('No se confirmó')
    page.click('#resume')
    expect(result).to_contain_text('ACTUALIZADO Y VERIFICADO')
    assert identifiers[0] == identifiers[1]
    page.click('#logout')
    expect(page.locator('#status')).to_contain_text('No se confirmó')
    expect(page.locator('#operation')).to_have_text('')
    expect(page.locator('#login')).to_be_disabled()
    page.click('#logout')
    page.click('#login')
    page.click('#resume')
    expect(page.locator('#status')).to_contain_text('sesión terminó')
    expect(page.locator('#linked')).to_be_hidden()
    page.click('#login')
    page.click('#resume')
    expect(result).to_contain_text('Comprobando')
    page.click('#logout')
    expect(page.locator('#status')).to_have_text('Sesión cerrada.')
    route, response = delayed.pop()
    route.fulfill(json=response)
    page.click('#login')
    expect(page.locator('#linked')).to_be_visible()
    expect(result).to_have_text('')
    expect(page.locator('#resume')).to_be_enabled()
    assert len(set(identifiers)) == 3
    assert not errors, errors
    print('PASS', width, 'login, ID incorrecto, reintento, cierre fallido, expiración y respuesta tardía')
    context.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path='/usr/bin/chromium')
    print('Chromium', browser.version)
    for width in (390, 1280):
        verify(browser, width)
    browser.close()
