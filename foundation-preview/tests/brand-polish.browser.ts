import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { launchTestBrowser } from './browser-runtime.ts';
import { brandPolishFixture } from './brand-polish-fixtures.ts';
import { PREVIEW_ACCOUNT_STORAGE_PREFIX } from '../src/storage/preview-storage.ts';

const accountId = 'a0000000-0000-4000-8000-000000000001';
const output = path.resolve(process.env.TEND_POLISH_SCREENSHOTS ?? '/tmp/tend-brand-polish-screenshots');
const socket = net.createServer();
await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
const address = socket.address();
if (!address || typeof address === 'string') throw new Error('No preview port');
const port = address.port;
await new Promise<void>(resolve => socket.close(() => resolve()));
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {stdio:'pipe'});
const url = `http://127.0.0.1:${port}`;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const manifest: unknown[] = [];
try {
  for(let i=0;i<80;i++) { try { if((await fetch(url)).ok) break; } catch {} await delay(250); }
  browser = await launchTestBrowser();
  await mkdir(output,{recursive:true});
  for (const state of ['empty','populated'] as const) for (const size of ['small','medium','large'] as const) {
    const {raw}=brandPolishFixture(state,size);
    const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,timezoneId:'America/New_York',reducedMotion:'reduce'});
    await context.addInitScript(({raw,key,accountId})=>{
      window.localStorage.setItem(key,raw);
      const session={user:{id:accountId,email:'brand-review@example.test'}};
      Object.assign(window,{supabase:{createClient:()=>({auth:{onAuthStateChange(callback:(event:string,session:unknown)=>void){callback('INITIAL_SESSION',session);return {data:{subscription:{unsubscribe(){}}}};},async signOut(){return {error:null};}}})}});
    },{raw,key:`${PREVIEW_ACCOUNT_STORAGE_PREFIX}:${accountId}`,accountId});
    const page=await context.newPage();
    await page.clock.setFixedTime(new Date('2026-12-09T15:00:00Z'));
    await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
    await page.goto(`${url}/app-preview.html?identity=dashboard`);
    await page.locator('.home-today-plan').waitFor();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('tend-preview-test-identity', {detail:'account-a'})));
    if (state === 'populated') await page.getByRole('heading',{name:'Daily prayer',exact:true}).waitFor();
    else await page.waitForFunction(() => document.querySelector('.home-today-plan') !== null && document.querySelector('.home-today-plan__progress') === null);
    await page.waitForFunction(expected => document.querySelector('.app-head-settings-trigger')?.getAttribute('data-text-size') === expected, size);
    if (state === 'populated') await page.getByRole('button', { name: 'Full day', exact: true }).click();
    const capture=async(name:string)=>{
      const metrics=await page.evaluate(()=>({canvas:getComputedStyle(document.querySelector('.wrap')!).backgroundColor,rootHeight:document.querySelector('.wrap')!.getBoundingClientRect().height,viewport:innerHeight,width:document.documentElement.scrollWidth,viewportWidth:innerWidth,bodyFont:parseFloat(getComputedStyle(document.body).fontSize),foundationWrapperPaint:(()=>{const e=document.querySelector('.marriage-foundation-detail');return e?getComputedStyle(e).backgroundColor:null;})(),taglineFits:(()=>{const e=document.querySelector<HTMLElement>('.brand-tagline');return !e||e.scrollWidth<=e.clientWidth;})(),edgePaint:(()=>{let e:Element|null=document.elementFromPoint(1,Math.min(innerHeight-100,500));while(e){const c=getComputedStyle(e).backgroundColor;if(c!=='rgba(0, 0, 0, 0)'&&c!=='transparent')return c;e=e.parentElement;}return getComputedStyle(document.documentElement).backgroundColor;})(),badgeColors:[...document.querySelectorAll('.category-health-badge')].map(e=>({background:getComputedStyle(e).backgroundColor,text:getComputedStyle(e).color}))}));
      assert.equal(metrics.canvas,'rgb(244, 247, 244)');assert.equal(metrics.edgePaint,'rgb(244, 247, 244)',name+' edge canvas');assert.ok(metrics.rootHeight>=metrics.viewport);assert.equal(metrics.width,metrics.viewportWidth);assert.equal(metrics.taglineFits,true,'scaled tagline must not overlap header controls');if(name==='foundation')assert.equal(metrics.foundationWrapperPaint,'rgba(0, 0, 0, 0)','foundation content wrapper stays transparent');
      const file=`${state}-${size}-${name}.png`;await page.screenshot({path:path.join(output,file),fullPage:true});manifest.push({state,size,page:name,file,...metrics});
    };
    if(state === 'populated') {
      const avatarSizes=await page.locator('.home-today-plan__featured .rhythm-person-badge--avatar-only .person-badge-avatar').evaluateAll(elements=>elements.map(element=>({width:element.getBoundingClientRect().width,height:element.getBoundingClientRect().height})));
      assert.equal(avatarSizes.length,3,'one single-person and one two-person assignment');
      assert.ok(avatarSizes.every(size=>Math.abs(size.width-size.height)<1&&Math.abs(size.width-avatarSizes[0]!.width)<1),'single and multiple person avatars use the same circle size');
      const tended=page.locator('.home-today-plan__row--tended').filter({hasText:'Daily connection'});
      await tended.waitFor();
      await page.waitForFunction(() => document.querySelector('.home-today-plan__row--tended')?.classList.contains('home-today-plan__row--two-lines'));
      const fit=await tended.evaluate(row=>({width:row.clientWidth,scroll:row.scrollWidth,titleWrap:getComputedStyle(row.querySelector('.home-today-plan__title')!).whiteSpace,meta:row.querySelector('.home-today-plan__meta')?.textContent}));
      assert.equal(fit.width,fit.scroll);assert.equal(fit.titleWrap,'nowrap');assert.ok(!fit.meta?.includes('Tended'));
    }
    if(state === 'populated') {
      await page.getByRole('button',{name:'Expand Spark Plan a movie night'}).click();
      const spark=page.locator('.person-spark-card--expanded');
      assert.equal(await spark.locator('.person-badge-name').count(),0);
      const avatar=await spark.locator('.person-badge-avatar').evaluate(e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height,background:getComputedStyle(e).backgroundColor,color:getComputedStyle(e).color}));
      assert.ok(Math.abs(avatar.width-avatar.height)<1);
      assert.equal(avatar.background,'rgb(246, 232, 200)');assert.equal(avatar.color,'rgb(138, 106, 36)');
      const prayer=page.locator('.today-prayer-section .prayer-entry-module');
      assert.equal(await prayer.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(244, 241, 247)');
      assert.equal(await prayer.locator('.faith-start-prayer').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(128, 98, 154)');
      assert.equal((await prayer.locator('.prayer-entry-count').textContent())?.trim(),'1');
    }
    await capture('today');
    await page.getByRole('navigation',{name:'Today categories'}).getByRole('button',{name:'Faith',exact:true}).click();
    await page.locator('.category-header--hero').waitFor();await capture('category');
    await page.getByRole('button',{name:/^Open Scripture/}).first().click();
    await page.getByRole('heading',{name:'Scripture',exact:true}).waitFor();await capture('foundation');
    await page.getByRole('button',{name:'Today',exact:true}).click();
    await page.getByRole('navigation',{name:'Today categories'}).getByRole('button',{name:'Health & Fitness',exact:true}).click();
    await page.getByRole('button',{name:/^Open Strength/}).first().click();
    await page.locator('.strength-map-card:not(.flexibility-map-card):visible').waitFor();await capture('strength-insights');
    for (const foundation of ['Cardio','Weight','Flexibility']) {
      await page.getByRole('button',{name:'All Foundations',exact:true}).click();
      await page.getByRole('button',{name:new RegExp('^Open '+foundation+' ')}).first().click();
      const insights=page.locator('.tool-zone:visible').first();await insights.waitFor();
      assert.equal(await insights.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(238, 242, 247)');
      assert.equal(await insights.locator('.tool-zone__purpose').evaluate(e=>getComputedStyle(e).color),'rgb(74, 107, 148)');
      await capture(foundation.toLowerCase()+'-insights');
    }

    await context.close();
  }
  assert.equal(manifest.length,42);
  await writeFile(path.join(output,'manifest.json'),JSON.stringify(manifest,null,2));
  console.log(`Verified and captured ${manifest.length} real app views in ${output}`);
} finally {await browser?.close();server.kill();}
