from playwright.sync_api import sync_playwright
from subprocess import Popen, DEVNULL
from time import sleep
s=Popen(['python','-m','http.server','8767','--bind','127.0.0.1','--directory','gps-data-pilot'],stdout=DEVNULL,stderr=DEVNULL)
try:
 sleep(.4)
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
  c=b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,permissions=['geolocation'],geolocation={'latitude':35.314312,'longitude':-97.506514,'accuracy':5})
  g=c.new_page(); errors=[];g.on('pageerror',lambda e:errors.append(str(e)))
  g.goto('http://127.0.0.1:8767/?course=moore&hole=1')
  assert g.locator('#center').inner_text()=='—'
  g.get_by_role('button',name='Enable GPS').click()
  g.wait_for_function("document.querySelector('#center').textContent==='0'")
  assert int(g.locator('#front').inner_text())>0 and int(g.locator('#back').inner_text())>0
  g.get_by_role('button',name='Next hole').click();assert g.locator('#hole').inner_text()=='Hole 2';assert int(g.locator('#center').inner_text())>100
  g.locator('#course').select_option('surrey');assert g.locator('#center').inner_text()=='—'
  assert 'away' in g.locator('#status').inner_text()
  c.set_geolocation({'latitude':35.585792,'longitude':-97.730139,'accuracy':5})
  g.wait_for_function("document.querySelector('#center').textContent==='0'")
  c.set_geolocation({'latitude':35.585792,'longitude':-97.730139,'accuracy':40})
  g.wait_for_function("document.querySelector('#center').textContent==='—'")
  assert 'insufficient' in g.locator('#status').inner_text()
  g.get_by_role('button',name='Stop GPS').click();assert 'stopped' in g.locator('#status').inner_text()
  assert not errors, errors
  b.close();print('Mobile Chromium: GPS permission, live fix, both courses, hole selection, off-course, inaccurate fix and stop passed.')
finally:
 s.terminate();s.wait()
