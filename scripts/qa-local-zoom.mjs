// Sólo para el servidor local de QA, con la cuenta sintética ya verificada.
// Guardar se pulsa con Enter sólo en el entorno desechable. Cada registro usa un título distinto.
export async function revisarInterfaz(page) {
  const {origin}=new URL(page.url());
  if (!/^http:\/\/(127\.0\.0\.1|localhost):3100$/.test(origin)) throw Error('Se necesita el servidor local de pruebas en el puerto 3100');
  const ctx=page.context();
  const output={environment:{platform:process.platform,arch:process.arch,engine:ctx.browser()?.browserType().name(),version:ctx.browser()?.version(),hardware:false,keyboard:'Playwright; 390×450 reduce el alto, sin teclado virtual real',save:'Tab, acción de prueba, Enter, recarga y recuento'},rows:[],zoom:{}};
  const frames=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const metrics=p=>p.evaluate(()=>({width:innerWidth,height:innerHeight,documentWidth:document.documentElement.scrollWidth,visibleWidth:visualViewport.width,visibleHeight:visualViewport.height,scale:visualViewport.scale,dpr:devicePixelRatio}));
  const focused=el=>el.evaluate(n=>n===document.activeElement);
  const button=(p,name)=>p.getByRole('button',{name,exact:true});
  const testText='Revisar los materiales del jueves, completar el presupuesto de la próxima semana y reservar el viernes para la entrega. '.repeat(3).trim();
  const open=async(w,h)=>{
    const p=await ctx.newPage();
    try{
      p.setDefaultTimeout(4500);
      await p.setViewportSize({width:w,height:h});
      await p.goto(origin+'/app/life-hub?tab=lists',{waitUntil:'domcontentloaded',timeout:20000});
      await button(p,'Captura rápida').waitFor({state:'visible',timeout:12000});
      await frames(p);
      return p;
    }catch(e){await p.close().catch(()=>{});throw e;}
  };
  const probe=async(p,row)=>{
    row.step='medir';
    row.metrics=await metrics(p);
    row.widthOK=row.metrics.documentWidth<=row.metrics.width+1;
    row.step='menú';
    const mobile=p.locator('.topbar__mobile-brand');
    if(await mobile.isVisible()){
      row.menu='mobile';
      await mobile.press('Enter');
      const drawer=p.locator('.mobile-drawer');
      await drawer.waitFor({state:'visible'});
      await p.waitForTimeout(350);
      row.menuLinks=await drawer.locator('nav a:visible').count();
      row.menuFocused=await drawer.evaluate(el=>el.contains(document.activeElement));
      await p.keyboard.press('Escape');
      await drawer.waitFor({state:'hidden'});
      await p.waitForTimeout(250);
      row.menuFocusReturned=await focused(mobile);
    } else {
      row.menu='sidebar';
      const links=p.locator('aside.sidebar nav a:visible, .sidebar a[href*="/app/"]:visible');
      await links.first().waitFor({state:'visible'});
      row.menuLinks=await links.count();
      await links.first().focus();
      row.menuFocused=await focused(links.first());
      await links.first().click({trial:true});
    }
    row.step='abrir captura desde teclado';
    await button(p,'Captura rápida').press('Enter');
    const form=p.getByRole('dialog',{name:'¿Qué quieres recordar?'});
    const field=form.getByLabel('Nombre',{exact:true});
    await field.waitFor({state:'visible'});
    await p.waitForTimeout(350);
    row.autofocus=await focused(field);
    const title=(row.name || 'Zoom nativo')+' · '+testText;
    await field.fill(title);
    row.characters=(await field.inputValue()).length;
    row.textOK=(await field.inputValue())===title;
    row.step='teclado y más opciones';
    await field.press('Tab');
    const more=button(form,'Más opciones');
    row.tabToMenu=await focused(more);
    await more.press('Enter');
    await form.getByRole('combobox',{name:'Tipo',exact:true}).waitFor({state:'visible'});
    const save=button(form,'Guardar');
    row.step='foco en Guardar';
    for(let i=0;i<10 && !(await focused(save));i++) await p.keyboard.press('Tab');
    row.tabToSave=await focused(save);
    await p.waitForTimeout(250);
    row.initial=await save.evaluate(el=>{
      const r=el.getBoundingClientRect(),s=getComputedStyle(el);
      return {inView:r.top>=-1&&r.bottom<=innerHeight+1&&r.left>=-1&&r.right<=innerWidth+1,
        focusVisible:el.matches(':focus-visible'),outline:s.outlineStyle,outlineWidth:s.outlineWidth,
        drawerOverflow:el.closest('aside').scrollWidth-el.closest('aside').clientWidth};
    });
    row.step='Guardar accionable sin enviar';
    await save.click({trial:true});
    row.actionable=true;
    row.step='enviar con Enter y recargar';
    await save.press("Enter");
    await form.waitFor({state:'hidden'});
    await p.reload({waitUntil:'domcontentloaded',timeout:20000});
    const saved=p.locator(".brain-inbox-list .brain-item").filter({hasText:title});
    await saved.first().waitFor({state:'visible',timeout:12000});
    row.unique=await saved.count()===1;
    row.after=await metrics(p);
    row.noOverflow=row.after.documentWidth<=row.after.width+1;
    
    row.step='fin';
    row.ok=Boolean(row.unique&&row.noOverflow&&row.initial.inView&&row.widthOK&&row.menuLinks>0&&row.menuFocused&&row.menuFocusReturned!==false&&row.textOK&&row.tabToMenu&&row.tabToSave&&row.initial.focusVisible&&row.initial.drawerOverflow<=1&&row.actionable);
  };
  for(const [name,w,h] of [['móvil',390,844],['móvil · altura reducida',390,450],['tableta',768,1024],['escritorio',1440,900],['reflujo equivalente',720,450]]){
    const row={name,w,h,step:'abrir Mis listas',ok:false};
    output.rows.push(row);
    let p;
    try{p=await open(w,h);await probe(p,row);}
    catch(e){row.error=e.name;}
    finally{if(p)await p.close().catch(()=>{});}
  }
  let p,session;
  const zoom=output.zoom;
  zoom.browser={status:'skip',reason:'Ctrl+ sin aumento verificable al 200 %'};
  zoom.visual={status:'skip',reason:'Escala visual CDP no disponible'};
  try{
    p=await open(1440,900);
    const baseline=await metrics(p);
    zoom.baseline=baseline;
    const worker=ctx.serviceWorkers?.().find(sw=>sw.url().startsWith('chrome-extension://'));
    let nativeTab;
    if(worker&&origin==='http://127.0.0.1:3100'){
      try{
        await p.bringToFront();
        nativeTab=await worker.evaluate(async(current)=>{
          const tabs=(await chrome.tabs.query({url:'http://127.0.0.1:3100/*'})).filter(t=>t.active && t.url===current);
          return tabs.length===1 ? tabs[0].id : null;
        },p.url());
        if(nativeTab!=null){
          const factor=await worker.evaluate(async id=>{await chrome.tabs.setZoom(id,2);return chrome.tabs.getZoom(id);},nativeTab);
          await frames(p);
          const m=await metrics(p);
          const confirmed=Math.abs(factor-2)<.015;
          const layoutVerified=Math.abs(m.width*2-baseline.width)<3&&Math.abs(m.dpr/baseline.dpr-2)<0.02;
          zoom.extension={factor,measured:m,layoutVerified};
          if(confirmed&&layoutVerified){
            zoom.browser={status:'measured',method:'chrome.tabs.setZoom',factor,measured:m,controls:{ok:false}};
            try{await probe(p,zoom.browser.controls);}catch(e){zoom.browser.controls.error=e.name;}
          }
        }else zoom.extension={status:'skip',reason:'Sin pestaña local activa inequívoca'};
      }catch(e){zoom.extension={status:'skip',reason:e.name};}
      finally{
        if(nativeTab!=null){
          zoom.restored=await worker.evaluate(async id=>{await chrome.tabs.setZoom(id,1);return chrome.tabs.getZoom(id);},nativeTab).catch(()=>null);
          await frames(p);
        }
      }
    }
    if(zoom.browser.status!=='measured')try{
      for(let i=0;i<8;i++){
        await p.keyboard.press('Control+Equal');
        await frames(p);
        const m=await metrics(p);
        zoom.browser.measured=m;
        if(Math.abs(m.width*2-baseline.width)<3&&Math.abs(m.dpr/baseline.dpr-2)<0.02){
          zoom.browser={status:'measured',method:'Ctrl+',measured:m,controls:{ok:false}};
          try{await probe(p,zoom.browser.controls);}catch(e){zoom.browser.controls.error=e.name;}
          break;
        }
        if(i>=1&&m.width===baseline.width&&m.dpr===baseline.dpr)break;
      }
    } finally {await p.keyboard.press('Control+Digit0').catch(()=>{});}
    await p.close();
    p=await open(1440,900);
    session=await ctx.newCDPSession(p);
    const initial=await metrics(p);
    await session.send('Emulation.setPageScaleFactor',{pageScaleFactor:2});
    await frames(p);
    const after=await metrics(p);
    const valid=Math.abs(after.scale-2)<.02 && Math.abs(2*after.visibleWidth-initial.visibleWidth)<3;
    zoom.visual={status:valid?'measured':'skip',kind:'Ampliación visual de Chromium · no equivale a Ctrl+ ni a reflujo',initial,after};
  }catch(e){zoom.error=e.name;}
  finally{
    if(session){await session.send('Emulation.setPageScaleFactor',{pageScaleFactor:1}).catch(()=>{});await session.detach().catch(()=>{});}
    if(p)await p.close().catch(()=>{});
  }
  return output;
}
