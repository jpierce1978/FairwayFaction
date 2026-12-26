from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
  browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
  context=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,accept_downloads=True)
  page=context.new_page()
  logs=[]
  page.on('pageerror',lambda e:logs.append(str(e)))
  page.goto('http://127.0.0.1:8765')
  page.get_by_role('button',name='Start a round').click()
  page.locator('#names').fill('JP\nPaul\nLeah\nEnrique')
  page.get_by_role('button',name='Arrange teams').click()
  page.get_by_role('button',name='Start scoring').click()
  page.get_by_role('heading',name='HOLE 1',exact=True).wait_for()
  page.get_by_role('button',name='JP, 3 strokes',exact=True).click()
  page.get_by_role('button',name='Paul, 5 strokes',exact=True).click()
  page.get_by_role('button',name='Leah, 4 strokes',exact=True).click()
  page.get_by_role('button',name='Enrique, 6 strokes',exact=True).click()
  page.get_by_role('button',name='Undo',exact=True).click()
  assert page.get_by_text('3 of 72 scores saved',exact=False).count()==1
  page.get_by_role('button',name='Enrique, 6 strokes',exact=True).click()
  page.get_by_role('button',name='Next hole →',exact=True).click()
  page.get_by_role('heading',name='HOLE 2',exact=True).wait_for()
  page.reload()
  page.get_by_role('heading',name='HOLE 2',exact=True).wait_for()
  page.evaluate('navigator.serviceWorker.ready')
  context.set_offline(True)
  page.reload(wait_until='domcontentloaded')
  page.get_by_role('heading',name='HOLE 2',exact=True).wait_for()
  page.get_by_role('button',name='JP, 2 strokes',exact=True).click()
  assert page.get_by_text('5 of 72 scores saved',exact=False).count()==1
  page.get_by_role('button',name='Games',exact=True).click()
  page.get_by_role('heading',name='Two Low Balls by Nine',exact=True).wait_for()
  page.get_by_role('button',name='Round',exact=True).click()
  page.get_by_role('button',name='Review & finish',exact=True).click()
  page.get_by_text('67 scores still missing').wait_for()
  page.get_by_role('button',name='Go to missing score').click()
  page.get_by_role('heading',name='HOLE 2',exact=True).wait_for()
  page.screenshot(path='score-mobile.png')
  context.set_offline(False)
  # Complete remaining scores using the same persisted model object for speed.
  page.evaluate("""() => {
     const k='fairwayfaction-field-beta-v1', s=JSON.parse(localStorage.getItem(k));
     for(const row of Object.values(s.active.scores)) for(let i=0;i<row.length;i++) if(row[i]===null)row[i]=s.active.pars[i];
     localStorage.setItem(k,JSON.stringify(s));
  }""")
  page.reload()
  page.get_by_role('button',name='Round',exact=True).first.click()
  page.get_by_role('button',name='Review & finish',exact=True).click()
  page.get_by_role('button',name='Save completed round',exact=True).click()
  page.get_by_role('heading',name='Round results',exact=True).wait_for()
  with page.expect_download() as d:page.get_by_role('button',name='Export CSV',exact=True).click()
  assert d.value.suggested_filename.endswith('.csv')
  page.get_by_role('button',name='Stats',exact=True).click()
  page.get_by_role('heading',name='Golfer statistics',exact=True).wait_for()
  assert page.get_by_text('JP',exact=True).count()==1
  assert not logs, logs
  print('Mobile viewport flow passed: create, score, undo, reload offline, calculate, finish, export, stats.')
  browser.close()
