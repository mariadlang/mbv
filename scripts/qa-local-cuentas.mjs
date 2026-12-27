// Local QA only. No remote project, user data, mail relay, tokens or browser profile artifacts.
import { chromium, expect as baseExpect } from "@playwright/test";
import { revisarInterfaz } from "./qa-local-zoom.mjs";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile, readFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const expect = baseExpect.configure({timeout: 15000});
const app="http://127.0.0.1:3100", auth="http://127.0.0.1:54321", mail="http://127.0.0.1:54324/api/v1/";
assert.equal(process.env.NEXT_PUBLIC_MBV_E2E_ACCESS,"0");
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,auth);
assert.ok(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
const dir=await mkdtemp(tmpdir()+"/perfil-mbv-");
const account=(alias,item,task)=>({alias,item,task,email:"mbv-"+randomUUID()+"@example.com",password:"Qa!1"+randomUUID()});
const A=account("Alba","comprar café","enviar presupuesto"), B=account("Bea","comprar té","reservar mesa");
const seen=new Set(), verifiedTrials=new Set();
let firstIds,ctx,page,stage="inicio";
function phase(label) { stage=label; console.log("En curso · "+label); }
function ok(label) { console.log("PASS · "+label); }
const byButton=(root,name)=>root.getByRole("button",{name,exact:true});
const loc=(selector)=>page.locator(selector);
const go=(path)=>page.goto(app+path,{waitUntil:"domcontentloaded"});
const form=(selector)=>loc(".auth-card form "+selector);
const submit=()=>form('button[type="submit"]').click();
const pictures=async (locator,name)=>{
  await locator.scrollIntoViewIfNeeded();
  await page.evaluate(()=>document.fonts.ready);
  const text=await locator.innerText();
  assert(!text.includes("@") && !text.includes("http"));
  await locator.screenshot({path:"qa-ejemplos/"+name+".png",animations:"disabled",caret:"hide"});
};
async function open(profile="original",width=390,height=844) {
  const ext=dir+"/zoom";
  if(profile==="limpio"){
    await mkdir(ext);
    await writeFile(ext+"/manifest.json",JSON.stringify({name:"Verificar zoom local",version:"1.0",manifest_version:3,host_permissions:["http://127.0.0.1/*"],background:{service_worker:"zoom.js"}}));
    await writeFile(ext+"/zoom.js","chrome.runtime.onInstalled.addListener(()=>{});chrome.tabs.onActivated.addListener(()=>{});");
  }
  const browserOptions=profile==="limpio"?{channel:"chromium",args:["--disable-extensions-except="+ext,"--load-extension="+ext]}:{};
  ctx=await chromium.launchPersistentContext(dir+"/"+profile,{...browserOptions,viewport:{width,height},locale:"es-CO",timezoneId:"America/Bogota",headless:true,acceptDownloads:true,serviceWorkers:"block"});
  await ctx.route("**/*",route=>{
    const u=new URL(route.request().url());
    if ([app,auth,"http://localhost:54321"].includes(u.origin)) return route.continue();
    return route.abort();
  });
  page=ctx.pages()[0]??await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on("response",async r=>{
    const u=new URL(r.url());
    if(u.origin!==auth)return;
    if(r.status()>=400)console.log("Respuesta local",u.pathname.split("/").at(-1).replace(/[^a-z_]/g,"").slice(0,32),r.status());
    if(u.pathname!=="/rest/v1/rpc/ensure_user_access"||!r.ok())return;
    try {
      const data=await r.json(),row=Array.isArray(data)?data[0]:data;
      if(row.role==="user" && row.access_status==="trial_active" && row.subscription_status==="none" && Date.parse(row.trial_ends_at)-Date.parse(row.trial_started_at)===30*86400000){
        const who=[A,B].find(user=>row.email===user.email);if(who)verifiedTrials.add(who.alias);
      }
    }catch{}
  });
  await go("/");
  if(profile!=="original"||!seen.size)await byButton(page,"Solo necesarias").click();
  console.log(await page.evaluate(()=>[navigator.userAgent,innerWidth,innerHeight,devicePixelRatio]));
}
async function getMail(user,kind) {
  for(let count=0;count<45;count++){
    const inbox=await (await fetch(mail+"messages")).json();
    const msg=inbox.messages.find(m=>!seen.has(m.ID)&&m.To.some(addr=>addr.Address===user.email));
    if(msg) {
      const body=await (await fetch(mail+"message/"+encodeURIComponent(msg.ID))).json();
      const links=[...body.HTML.matchAll(/href=["'](http[^"']+)["']/gi)].map(match=>new URL(match[1].replaceAll("&amp;","&")));
      const url=links.find(url=>[auth,"http://localhost:54321"].includes(url.origin)&&url.pathname==="/auth/v1/verify"&&url.searchParams.get("type")===kind);
      assert.ok(url);
      assert.equal(new URL(url.searchParams.get("redirect_to")).origin,app);
      seen.add(msg.ID);
      return url.href;
    }
    await delay(1000);
  }
  throw new Error("mail");
}
async function credentials(user) {
  await form("input[type=email]").fill(user.email);
  await form("input[type=password]").fill(user.password);
  await submit();
}
async function login(user) {
  phase("Entrar con contraseña · "+user.alias);
  await go("/login");
  await credentials(user);
  await page.waitForURL(/\/app\//);
}
async function signup(user) {
  phase("Demo y registro · "+user.alias);
  await go("/");
  await page.getByRole("link",{name:"Ver cómo funciona",exact:true}).first().click();
  await loc('#demo a[href="/signup"]').click();
  for(let i=0;i<3;i++)await loc(".signup-consents input").nth(i).check();
  await form("input[autocomplete=name]").fill(user.alias);
  await credentials(user);
  await page.waitForURL(/\/verify-email/);
  phase("Confirmación Mailpit · "+user.alias);
  const link=await getMail(user,"signup");
  await page.goto(link);
  await page.waitForURL(u=>u.origin===app);
  await page.waitForTimeout(1600);
  await go("/login");
  // A confirmed login may take a moment to redirect away from the form.
  const welcome=byButton(page,"Crear mi primera acción");
  const redirected=await welcome.waitFor({state:"visible",timeout:10000}).then(()=>true,()=>false);
  if(!redirected && new URL(page.url()).pathname==="/login") await credentials(user);
  await page.waitForURL(/\/app\//);
  phase("Primera acción · "+user.alias);
  await byButton(page,"Crear mi primera acción").click();
  await page.getByRole("radio",{name:/Mi día/}).click();
  await byButton(page,"Continuar").click();
  await page.getByLabel("Resultado").fill("Organizar mi semana");
  await byButton(page,"Continuar").click();
  await page.getByLabel("Primera acción").fill("Revisar la agenda");
  await byButton(page,"Continuar").click();
  await page.getByRole("button",{name:/Ver mi primera acción/}).click();
  await page.waitForURL(/app\/today/);
  await expect(loc(".day-timeline-card")).toBeVisible();
  await expect.poll(()=>verifiedTrials.has(user.alias)).toBeTruthy();
  ok(user.alias+" · Ver cómo funciona, alta, correo verificado, cuenta normal, prueba de 30 días sin suscripción y primera acción");
}
async function add(user,other) {
  phase("Guardar lista · "+user.alias);
  await go("/app/life-hub?tab=lists");
  const list=loc(".brain-legacy-list");
  await expect(list).toBeVisible();
  await expect(list).not.toContainText(other.item);
  await loc(".brain-filters").getByRole("button",{name:/Compras por realizar/i}).click();
  await byButton(list,"Añadir").click();
  const editor=loc(".brain-item-editor");
  await editor.getByLabel("Nombre",{exact:true}).fill(user.item);
  if(user===A)await pictures(list,"01-comprar");
  await byButton(editor,"Guardar").click();
  await expect(list.locator(".brain-item").filter({hasText:user.item})).toHaveCount(1);
  await expect(list.locator("header small")).toHaveText("Pendientes: 1");
  phase("Guardar en Mi día · "+user.alias);
  await go("/app/today");
  await expect(loc(".day-timeline-card")).toBeVisible();
  await expect(loc(".day-timeline-card")).not.toContainText(other.task);
  await byButton(loc(".today-timeline-add-menu"),"Tarea").click();
  const drawer=page.getByRole("dialog",{name:"¿Qué quieres recordar?"});
  await drawer.getByLabel("Nombre",{exact:true}).fill(user.task);
  if(user===A)await pictures(drawer,"02-presupuesto");
  await byButton(drawer,"Guardar").click();
  await expect(drawer).toBeHidden();
  await expect(loc(".day-timeline-list")).toContainText(user.task);
  ok(user.alias+" · Guardar en Mis listas y en Mi día");
}
async function backup() {
  await go("/app/settings");
  const saved=page.waitForEvent("download");
  await byButton(page,"Exportar").click();
  const buffer=await readFile(await (await saved).path());
  const data=JSON.parse(buffer.toString()).data;
  assert.ok(data?.tasks&&data?.brainDumpItems);
  return {buffer,data};
}
function ids(data,user,other) {
  return [["tasks","task"],["brainDumpItems","item"]].map(([key,field])=>{
    const matching=data[key].filter(x=>x.title===user[field]);
    assert.equal(matching.length,1);assert.ok(matching[0].id);
    assert.ok(!data[key].some(x=>x.title===other[field]));
    return matching[0].id;
  });
}
async function find(user,other,expected,photo=false) {
  phase("Reabrir lista y día · "+user.alias);
  await go("/app/life-hub?tab=lists");
  const list=loc(".brain-legacy-list");
  await expect(list.locator(".brain-item").filter({hasText:user.item})).toHaveCount(1);
  await expect(list).not.toContainText(other.item);
  if(photo)await pictures(list,"03-regreso-lista");
  await go("/app/today");
  await expect(loc(".day-timeline-list")).not.toContainText(other.task);
  const task=loc(".day-timeline-list article").filter({hasText:user.task});
  await expect(task).toHaveCount(1);
  if(photo)await pictures(task,"04-regreso-dia");
  const copy=await backup();
  assert.deepEqual(ids(copy.data,user,other),expected);
  ok(user.alias+" · ambos guardados únicos con los IDs iniciales y sin datos de la otra cuenta");
  return copy;
}
async function logout(){
  phase("Cerrar sesión");
  await go("/app/settings");
  await byButton(loc("#account-settings"),"Cerrar sesión").click();
  await byButton(loc(".logout-confirm"),"Cerrar sesión").click();
  await page.waitForURL(/\/login/);
}
async function recover(user){
  phase("Restablecer contraseña con un segundo mensaje de Mailpit");
  await go("/forgot-password");
  await form("input[type=email]").fill(user.email);
  await submit();
  await expect(loc('.auth-card [role=status]')).toBeVisible();
  const link=await getMail(user,"recovery");
  await page.goto(link);
  await page.waitForURL(u=>u.origin===app&&u.searchParams.get("reset")==="1");
  user.password="Qa!2"+randomUUID();
  for(let i=0;i<2;i++)await form("input[type=password]").nth(i).fill(user.password);
  await submit();
  await expect(loc('.auth-card [role=status]')).toBeVisible();
  ok("Recuperación con correo local y actualización de contraseña");
}
async function checkPlans(){
  phase("Comparar la prueba Premium y Gratis en una cuenta de ejemplo");
  await go("/app/settings");
  const plan=loc("#plan-settings");
  await expect(plan.locator("dd").first()).toHaveText("Premium · prueba de 30 días");
  await pictures(plan,"05-prueba");
  await go("/app/health");
  await loc(".sensitive-consent-page, .fitness-page__header").first().waitFor();
  await expect(loc(".premium-gate")).toHaveCount(0);
  // Shift only our random signup in the local Docker database. No provider calls.
  assert.match(A.email,/^mbv-[a-f0-9-]+@example\.com$/);
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  phase("Simular el día 31 sólo en Docker local");
  const sql=`begin;
    do $qa$
    declare fixture uuid;
    begin
      select id into strict fixture from auth.users where email='${A.email}';
      update public.profiles set trial_started_at=trial_started_at - interval '31 days',trial_ends_at=trial_ends_at - interval '31 days' where user_id=fixture;
      update public.commercial_trial_grants set trial_started_at=trial_started_at - interval '31 days',trial_ends_at=trial_ends_at - interval '31 days' where user_id=fixture and campaign_key='signup-30-v1';
      if not found then raise exception 'missing test trial'; end if;
      if exists(select 1 from public.billing_subscriptions where user_id=fixture) then raise exception 'unexpected subscription'; end if;
    end $qa$;
    commit;`;
  const tx=spawnSync("docker",["exec","-i","supabase_db_mbv_qa","psql","-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1","-v","VERBOSITY=verbose"],{input:sql,encoding:"utf8"});
  if(tx.status!==0)console.log('SQLSTATE',tx.stderr?.match(/ERROR:\s+([0-9A-Z]{5}):/)?.[1]??'local');
  assert.equal(tx.status,0);
  phase("Ver Gratis y puerta Premium sin suscripción");
  await go("/app/settings");
  await expect(plan.locator("dd").first()).toHaveText("Gratis");
  await expect(plan).toContainText("Finanzas");
  await pictures(plan,"06-gratis");
  await go("/app/health");
  await expect(loc(".premium-gate")).toBeVisible();
  await find(A,B,firstIds);
  ok("Día 31 simulado · Gratis, Finanzas, acceso Premium restringido y dos registros intactos sin suscripción");
}
async function checkUI(){
  phase("Menú, foco, texto largo, Guardar y zoom en el perfil limpio");
  const ui=await revisarInterfaz(page);
  console.log("UI-RESULT "+JSON.stringify(ui));
  assert.ok(ui.rows.every(r=>r.ok));
  assert.ok(ui.zoom.browser.controls?.ok);
  ok("Cinco tamaños, zoom nativo, texto largo, Enter y recarga sin duplicados");
}
try {
  await mkdir("qa-ejemplos",{recursive:true});
  await open();
  await signup(A);
  await add(A,B);
  phase("Exportar A");
  const first=await backup(), initial=ids(first.data,A,B);
  firstIds=initial;
  await ctx.close();
  phase("Reabrir Chromium en el perfil original");
  await open();
  await loc('#demo a[href="/app/dashboard"]').click();
  await page.waitForURL(/\/app\//);
  await find(A,B,initial,true);
  await logout();
  await signup(B);
  await add(B,A);
  const second=ids((await backup()).data,B,A);
  await page.reload();
  await find(B,A,second);
  await logout();
  await login(A);
  const copy=await find(A,B,initial);
  ok("A → B → A con dos cuentas y un perfil");
  await logout();
  await recover(A);
  await ctx.close();
  phase("Perfil vacío en escritorio");
  await open("limpio",1440,900);
  await login(A);
  const blank=await backup();
  assert.equal(blank.data.tasks.length+blank.data.brainDumpItems.length,0);
  ok("Nueva contraseña válida. Otro perfil empieza sin las tareas ni las listas anteriores");
  phase("Importar y comprobar otra vez");
  await loc('input[type=file][accept="application/json"]').setInputFiles({name:"ejemplo.json",mimeType:"application/json",buffer:copy.buffer});
  await byButton(page,"Importar y reemplazar").click();
  await expect(page.getByText("El respaldo se importó correctamente y conservó sus conexiones.",{exact:true}).first()).toBeVisible();
  await page.reload();
  const recovered=await find(A,B,initial);
  const keys=Object.keys(copy.data);
  const diffs=keys.filter(key=>JSON.stringify(copy.data[key])!==JSON.stringify(recovered.data[key]));
  console.log("Colecciones y campos comparados",keys.length,"diferencias de serialización",diffs);
  assert.deepEqual(recovered.data,copy.data);
  ok("Restauración exacta de "+keys.length+" campos y colecciones tras recargar");
  try{await checkPlans();}catch(e){console.error("FALLO · "+stage+" · "+e.name);process.exitCode=1;}
  await checkUI();
} catch(e) {
  console.error("FALLO · "+stage+" · "+e.name+" · "+(e.code??""));
  if(page&&!page.isClosed()){
    console.log("Ruta local",new URL(page.url()).pathname);
    console.log("Controles visibles",await page.locator("button:visible").evaluateAll(els=>els.map(el=>el.innerText.trim()).filter(t=>t&&!t.includes("@")&&t.length<40).slice(-16)).catch(()=>[]));
  }
  process.exitCode=1;
} finally {
  await ctx?.close();
  await rm(dir,{recursive:true,force:true});
}
