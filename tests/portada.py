"""Check local CSS against the existing site. Only GET requests allowed."""
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium')
    for width,height in [(390,844),(768,1024)]:
        page=browser.new_page(viewport={'width':width,'height':height},is_mobile=True,has_touch=True)
        page.route('**/*',lambda r:r.continue_() if r.request.method=='GET' else r.abort())
        page.goto('https://automotriz-clasa-sitio-publico.vercel.app/',wait_until='domcontentloaded')
        page.get_by_text('VER TODO EL INVENTARIO',exact=False).first.wait_for()
        page.add_style_tag(path='web-clasa/portada.css')
        page.evaluate('document.fonts.ready')
        page.wait_for_function('document.documentElement.scrollWidth === document.documentElement.clientWidth')
        assert page.evaluate('document.documentElement.scrollWidth')==width
        assert page.locator('.clasa-entry-inner').evaluate('e=>e.getBoundingClientRect().right<=document.documentElement.clientWidth')
        page.close()
    browser.close()
