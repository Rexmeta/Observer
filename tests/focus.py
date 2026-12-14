import os,sys
from playwright.sync_api import sync_playwright,expect
url='http://127.0.0.1:'+os.getenv('PORT','3000')
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1366,'height':768})
 page.set_default_timeout(12000)
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(url)
 page.locator('input[type=file]').set_input_files(sys.argv[1])
 page.get_by_text('처리 권한 확인 및 시작').click()
 people=page.locator('.focusbar button').filter(has_text=__import__('re').compile('^P[0-9]+$'))
 expect(people).to_have_count(2)
 page.screenshot(path='captures/group.png')
 for i in range(2):
    people.nth(i).click()
    expect(people.nth(i)).to_have_attribute('aria-pressed','true')
    page.locator("video").first.evaluate("v=>v.play()")
    page.wait_for_timeout(580)
    page.locator("video").first.evaluate("v=>v.pause()")
    page.wait_for_timeout(250)
    page.get_by_text('+ 관찰 컷').click()
    expect(page.locator('.freeze canvas')).to_have_css('opacity','1')
    assert people.nth(i).inner_text() in page.locator('.freeze div').inner_text()
    if i==1:
        page.screenshot(path='captures/closeup.png')
        page.get_by_label('Previous').click()
        page.get_by_text('눈 연결선 기울기',exact=True).click()
        page.wait_for_timeout(400)
    page.get_by_label('Close',exact=True).click()
 page.reload()
 page.locator('.recent button').first.click()
 page.get_by_text('CUTS · 2').click()
 expect(page.locator('.freeze canvas')).to_have_css('opacity','1')
 page.get_by_text('이 장면부터 재생').click()
 page.wait_for_timeout(450)
 assert page.locator('video').first.evaluate('v=>v.currentTime')>0
 assert not errors,errors
 print('PASS')
 b.close()
