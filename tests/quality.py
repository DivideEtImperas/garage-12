from playwright.sync_api import sync_playwright
from pathlib import Path
import json, base64, re, mimetypes, os
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox']); page=b.new_page(reduced_motion='reduce',viewport={'width':1440,'height':900}); errors=[]; requests=[]; page.on('pageerror',lambda e: errors.append(str(e))); page.on('request',lambda r: requests.append(r.url) if r.url.startswith(('http:','https:')) else None);html=(root/'src/index.html').read_text();html=re.sub(r'<link[^>]*href="styles.css"[^>]*>',lambda m:'<style>'+(root/'src/styles.css').read_text()+'</style>',html);html=re.sub(r'<script[^>]*src="app.js"[^>]*></script>',lambda m:'<script>'+(root/'src/app.js').read_text()+'</script>',html); 
 for asset in (root/'src/assets').iterdir():
  html=html.replace('assets/'+asset.name,'data:'+mimetypes.guess_type(asset.name)[0]+';base64,'+base64.b64encode(asset.read_bytes()).decode())
 page.set_content(html);page.wait_for_timeout(300)
 results={};results['combinations']=page.evaluate('''() => {let bad=[];let vs=[...document.querySelectorAll('input[name=vehicle]')],ws=[...document.querySelectorAll('input[name=work]')];let money=s=>Number(s.replace(/[^0-9]/g,''));for(const v of vs){v.checked=true;for(let mask=0;mask<256;mask++){let sum=0,n=0;ws.forEach((w,i)=>{w.checked=!!(mask&(1<<i));if(w.checked){sum+=+w.dataset.price;n++}});v.dispatchEvent(new Event('change',{bubbles:true}));let expected=Math.round(sum*+v.dataset.multiplier*(n>=3?.9:n===2?.95:1)/100)*100;let actual=money(document.querySelector('[data-total]').textContent);if(expected!==actual||document.querySelector('[data-book]').disabled!==(n===0))bad.push({mask,v:v.value,expected,actual});}}return {tested:vs.length*256,failures:bad}}''');
 results['viewports']={}
 for w in [320,360,390,768,820,1024,1440,1920]:
  page.set_viewport_size({'width':w,'height':900});results['viewports'][w]=page.evaluate('document.documentElement.scrollWidth===innerWidth')
 page.set_viewport_size({'width':1440,'height':900});page.emulate_media(reduced_motion='no-preference');page.evaluate('''()=>{let w=[...document.querySelectorAll('input[name=work]')];w.forEach(x=>x.checked=false);w[0].dispatchEvent(new Event('change',{bubbles:true}));w[0].checked=true;w[0].dispatchEvent(new Event('change',{bubbles:true}));w[0].checked=false;w[0].dispatchEvent(new Event('change',{bubbles:true}));}''');page.wait_for_timeout(600);results['race_empty']=page.locator('[data-total]').inner_text().strip()=='—'
 page.emulate_media(reduced_motion='reduce');page.locator('#services .check-lab').scroll_into_view_if_needed();page.locator('#services .check-lab').hover();page.wait_for_timeout(300);results['check_hover']=page.locator('#services .check-lab__on').evaluate('el=>getComputedStyle(el).opacity')=='1';page.mouse.move(0,0);page.wait_for_timeout(250);results['check_off']=page.locator('#services .check-lab__on').evaluate('el=>getComputedStyle(el).opacity')=='0';results['stand']={}
 for link in page.locator('[data-open-stand]').all():
  key=link.get_attribute('data-open-stand');link.click();results['stand'][key]=page.locator(f'[data-stand-panel="{key}"]').is_visible()
 results['broken_images']=page.evaluate('''()=>[...document.images].filter(i=>!i.complete||!i.naturalWidth).map(i=>i.getAttribute('src'))''');results['errors']=errors;results['external_requests']=requests;print(json.dumps(results,ensure_ascii=False,indent=2));(root/'tests/quality-results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2));b.close()

assert results["combinations"]["tested"]==1024 and not results["combinations"]["failures"] and all(results["viewports"].values()) and all(results["stand"].values()) and results["race_empty"] and results["check_hover"] and results["check_off"] and not results["broken_images"] and not results["errors"], results
