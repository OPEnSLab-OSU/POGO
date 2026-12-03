// Actual source and firmware-embedded pages, served by a local simulated device.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const zlib=require('node:zlib');
const root=path.resolve(__dirname,'../..');
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    for(const variant of ['ESP32_Dispenser_Controller','ESP32S3_Dispenser_Controller']) {
      const web=path.join(root,variant,'web');
      const header=fs.readFileSync(path.join(web,'../src/web/WebAssets.h'),'utf8');
      const embedded=zlib.gunzipSync(Buffer.from([...header.matchAll(/0x([0-9a-f]{2})/gi)].map(m=>parseInt(m[1],16))));
      const commands=[];
      const snapshot={ok:true,addon:{dispenser:true,name:'test'},dispenser:{armed:false,pin:26,pins:[26],availablePins:[13,14,26],outputsCapacity:8},gpioButton:{pin:-1,active:false,availablePins:[13,14]},routine:{library:[]},geo:{},radio:{wifiCompiled:true,bleCompiled:true},selfTest:{},send:{}};
      let delayHold=false,heldResponse=null;
      const server=http.createServer((req,res)=>{
        if(req.url==='/api/command') {
          let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
            commands.push(body);
            if(body.startsWith('ButtonPin:')) snapshot.gpioButton.pin=body.endsWith('OFF')?-1:Number(body.slice(10));
            if(delayHold&&body.startsWith('ButtonHold:')){heldResponse=res;return;}
            res.setHeader('Content-Type','application/json');res.end(JSON.stringify({accepted:true,acceptedLines:1}));
          });return;
        }
        if(req.url.startsWith('/api/')) {res.setHeader('Content-Type','application/json');res.end(JSON.stringify(req.url==='/api/state'?snapshot:{ok:true,events:[],cursor:0}));return;}
        if(req.url==='/?embedded'){res.end(embedded);return;}
        if(!['/','/app.css','/app.js'].includes(req.url)){res.writeHead(404);res.end();return;}
        res.end(fs.readFileSync(path.join(web,req.url==='/'?'index.html':req.url.slice(1))));
      });
      await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
      try {
        for(const suffix of ['','?embedded']) {
          snapshot.gpioButton.pin=-1;commands.length=0;
          const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
          const errors=[];page.on('pageerror',error=>errors.push(error.message));
          await page.goto(`http://127.0.0.1:${server.address().port}/${suffix}`);
          await page.locator('#gpioButtonPin option[value="13"]').waitFor({state:'attached'});
          assert(await page.locator('#gpioButtonHold').isDisabled());
          await page.locator('#gpioButtonPin').selectOption('13');await page.locator('#gpioButtonSave').click();
          await page.waitForFunction(()=>!document.getElementById('gpioButtonHold').disabled);
          assert(commands.includes('ButtonPin:13'));
          const button=page.locator('#gpioButtonHold');await button.scrollIntoViewIfNeeded();
          const box=await button.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
          await page.waitForTimeout(700);
          let holds=commands.filter(x=>x.startsWith('ButtonHold:'));assert(holds.length>=2);assert.equal(new Set(holds).size,1);
          await page.mouse.move(1,1);await page.mouse.up();await page.waitForTimeout(350);
          assert(commands.includes(holds[0].replace('ButtonHold:','ButtonRelease:')));
          const count=commands.filter(x=>x.startsWith('ButtonHold:')).length;await page.waitForTimeout(550);
          assert.equal(commands.filter(x=>x.startsWith('ButtonHold:')).length,count);
          await button.focus();await page.keyboard.down('Space');await page.waitForTimeout(100);await page.keyboard.up('Space');
          await page.waitForTimeout(200);assert(commands.at(-1).startsWith('ButtonRelease:'));
          const cdp=await page.context().newCDPSession(page);
          const touchBox=await button.boundingBox();
          await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:touchBox.x+10,y:touchBox.y+10}]});
          await page.waitForTimeout(100);
          await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
          await page.waitForTimeout(200);assert.equal(await button.getAttribute('aria-pressed'),'false');
          await button.focus();await page.keyboard.down('Enter');await page.waitForTimeout(150);
          await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await page.keyboard.up('Enter');
          await page.waitForTimeout(200);assert.equal(await button.getAttribute('aria-pressed'),'false');
          // Release bypasses an unacknowledged start, with no delayed reactivation.
          delayHold=true;await button.focus();await page.keyboard.down('Space');
          await page.waitForTimeout(150);assert(heldResponse);
          await page.keyboard.up('Space');await page.waitForTimeout(200);
          assert(commands.at(-1).startsWith('ButtonRelease:'));
          heldResponse.end(JSON.stringify({accepted:true}));heldResponse=null;delayHold=false;
          const after=commands.length;await page.waitForTimeout(600);assert.equal(commands.length,after);
          await button.focus();await page.keyboard.down('Space');await page.waitForTimeout(100);
          await page.locator('#stopAll').click();await page.keyboard.up('Space');await page.waitForTimeout(450);
          assert.equal(await button.getAttribute('aria-pressed'),'false');assert(commands.includes('StopAll'));
          assert.deepEqual(errors,[]);
          await page.close();
        }
        console.log('PASS '+variant+': saved GPIO, long hold renewals, outside release, keyboard, cancellation, blur, priority release, stop, source and minified firmware pages');
      } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
