import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { launchTestBrowser } from './browser-runtime.ts';
import { brandPolishFixture } from './brand-polish-fixtures.ts';
import { PREVIEW_ACCOUNT_STORAGE_PREFIX } from '../src/storage/preview-storage.ts';

const accountId = 'a0000000-0000-4000-8000-000000000001';
const screenshotDirectory = path.resolve(
  process.env.TEND_STARTUP_SCREENSHOTS ?? '/tmp/tend-startup-screenshots'
);
const { raw } = brandPolishFixture('populated', 'medium');
const routes = [
  { path: '/', width: 320, reducedMotion: false },
  { path: '/app-preview.html', width: 390, reducedMotion: true },
  { path: '/app-preview', width: 1440, reducedMotion: true }
] as const;

type StartupWindow = Window & typeof globalThis & {
  __tendStartupEmitAuth?: (session: unknown) => void;
  __tendStartupLogo?: Element;
  __tendStartupLogoAnimationStarts?: number;
};

const socket = net.createServer();
await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
const address = socket.address();
if (!address || typeof address === 'string') throw new Error('No preview port');
const port = address.port;
await new Promise<void>(resolve => socket.close(() => resolve()));

const previewDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = spawn(process.execPath, [
  path.join(previewDirectory, 'node_modules/vite/bin/vite.js'),
  '--host',
  '127.0.0.1',
  '--port',
  String(port),
  '--strictPort',
  '--mode',
  'pages'
], {
  stdio: 'pipe',
  cwd: previewDirectory,
  env: {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
    VITE_PREVIEW_ACCESS_READY: 'true',
    VITE_TEND_SUPABASE_URL: 'https://startup.synthetic.supabase.co',
    VITE_TEND_SUPABASE_PUBLISHABLE_KEY: 'synthetic-startup-test-key'
  }
});
const appUrl = `http://127.0.0.1:${port}`;
const browser = await launchTestBrowser();
const manifest: Array<Record<string, unknown>> = [];

try {
  let serverReady = false;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      if ((await fetch(appUrl)).ok) {
        serverReady = true;
        break;
      }
    } catch { /* Wait for the local Vite server to start. */ }
    await delay(250);
  }
  assert.ok(serverReady, 'The local startup test server should respond.');
  await mkdir(screenshotDirectory, { recursive: true });

  for (const route of routes) {
    const context = await browser.newContext({
      viewport: { width: route.width, height: 844 },
      reducedMotion: route.reducedMotion ? 'reduce' : 'no-preference'
    });
    await context.addInitScript(({ fixture, key, id }) => {
      window.localStorage.setItem(key, fixture);
      let authCallback: ((event: string, session: unknown) => void) | undefined;
      Object.assign(window, {
        supabase: {
          createClient: () => ({
            auth: {
              onAuthStateChange(callback: (event: string, session: unknown) => void) {
                authCallback = callback;
                Object.assign(window, {
                  __tendStartupEmitAuth(session: unknown) {
                    authCallback?.(session ? 'SIGNED_IN' : 'SIGNED_OUT', session);
                  }
                });
                return { data: { subscription: { unsubscribe() { authCallback = undefined; } } } };
              }
            }
          })
        },
        __tendStartupAccountId: id,
        __tendStartupLogoAnimationStarts: 0
      });
      window.addEventListener('animationstart', event => {
        if ((event.target as Element | null)?.matches('.startup-loading__logo')) {
          const target = window as StartupWindow;
          target.__tendStartupLogoAnimationStarts = (target.__tendStartupLogoAnimationStarts ?? 0) + 1;
        }
      }, true);
    }, { fixture: raw, key: `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:${accountId}`, id: accountId });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.route('**/*', routeRequest =>
      new URL(routeRequest.request().url()).origin === appUrl
        ? routeRequest.continue()
        : routeRequest.abort()
    );

    let releaseMain!: () => void;
    const mainGate = new Promise<void>(resolve => { releaseMain = resolve; });
    await page.route('**/src/main.tsx*', async routeRequest => {
      await mainGate;
      await routeRequest.continue();
    });
    const response = await page.goto(`${appUrl}${route.path}`, { waitUntil: 'commit' });
    assert.equal(response?.status(), 200, `${route.path} should load directly.`);
    const loading = page.locator('[data-startup-loading]');
    await loading.waitFor();
    await page.waitForFunction(() => {
      const logo = document.querySelector<HTMLImageElement>('.startup-loading__logo');
      return logo?.complete && logo.naturalWidth > 0;
    });
    const staticMetrics = await loading.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const logo = element.querySelector<HTMLImageElement>('.startup-loading__logo')!;
      return {
        width: rect.width,
        height: rect.height,
        scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: innerWidth,
        logoLoaded: logo.complete && logo.naturalWidth > 0,
        status: element.querySelector('[role="status"]')?.textContent?.replace(/\s+/g, ' ').trim(),
        copy: element.textContent?.replace(/\s+/g, ' ').trim()
      };
    });
    assert.equal(staticMetrics.scrollWidth, route.width, `${route.path} static fallback should not overflow.`);
    assert.equal(staticMetrics.viewportWidth, route.width);
    assert.equal(staticMetrics.logoLoaded, true, 'The brand mark should load before application JavaScript.');
    assert.equal(staticMetrics.status, 'Getting things ready');
    assert.match(staticMetrics.copy ?? '', /Tend to what matters\./);
    assert.doesNotMatch(staticMetrics.copy ?? '', /Preview|Classic/i);
    await page.evaluate(() => {
      const logo = document.querySelector('.startup-loading__logo');
      if (logo) (window as StartupWindow).__tendStartupLogo = logo;
    });
    if (route.width === 320) {
      await page.screenshot({ path: path.join(screenshotDirectory, 'loading-static-320.png'), fullPage: true });
    }

    releaseMain();
    await page.waitForFunction(() => typeof (window as StartupWindow).__tendStartupEmitAuth === 'function');
    const hydratedMetrics = await page.evaluate(() => ({
      sameLogo: (window as StartupWindow).__tendStartupLogo
        === document.querySelector('.startup-loading__logo'),
      root: (() => {
        const rect = document.querySelector('[data-startup-loading]')!.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      })(),
      width: document.documentElement.scrollWidth,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      logoAnimation: getComputedStyle(document.querySelector('.startup-loading__logo')!).animationName,
      dotAnimation: getComputedStyle(document.querySelector('.startup-loading__dots i')!).animationName
    }));
    assert.equal(hydratedMetrics.sameLogo, true, 'Hydration should preserve the static logo node.');
    assert.deepEqual(hydratedMetrics.root, {
      width: staticMetrics.width,
      height: staticMetrics.height
    }, 'The React loading stage should not shift the static fallback.');
    assert.equal(hydratedMetrics.width, route.width);
    assert.equal(hydratedMetrics.reducedMotion, route.reducedMotion);
    if (route.reducedMotion) {
      assert.equal(hydratedMetrics.logoAnimation, 'none');
      assert.equal(hydratedMetrics.dotAnimation, 'none');
    } else {
      await page.waitForTimeout(700);
      assert.equal(
        await page.evaluate(() =>
          (window as StartupWindow).__tendStartupLogoAnimationStarts ?? 0
        ),
        1,
        'The logo fade should not restart when React hydrates.'
      );
    }
    if (route.width === 320) {
      await page.screenshot({ path: path.join(screenshotDirectory, 'loading-react-320.png'), fullPage: true });
    }

    await page.evaluate(() => (window as Window & {
      __tendStartupEmitAuth?: (session: unknown) => void;
    }).__tendStartupEmitAuth?.(null));
    await page.getByRole('heading', { name: 'Sign in with Tend', exact: true }).waitFor();
    await page.evaluate((id) => (window as StartupWindow).__tendStartupEmitAuth?.({
      user: { id, email: 'startup-review@example.test', user_metadata: {} }
    }), accountId);
    await page.locator('.home-today-plan').waitFor();
    assert.equal(await page.locator('[data-startup-loading]').count(), 0);
    manifest.push({ path: route.path, width: route.width, reducedMotion: route.reducedMotion, signedOut: true, syntheticSignedIn: true });
    await context.close();
  }

  const failureContext = await browser.newContext({
    viewport: { width: 320, height: 700 },
    reducedMotion: 'reduce'
  });
  const failurePage = await failureContext.newPage();
  await failurePage.clock.install({ time: new Date('2026-12-13T17:00:00.000Z') });
  await failurePage.route('**/src/main.tsx*', routeRequest => routeRequest.abort());
  await failurePage.route('**/*', routeRequest =>
    new URL(routeRequest.request().url()).origin === appUrl
      ? routeRequest.continue()
      : routeRequest.abort()
  );
  await failurePage.goto(`${appUrl}/app-preview.html`, { waitUntil: 'commit' });
  await failurePage.locator('[data-startup-loading]').waitFor();
  await failurePage.clock.fastForward(15_000);
  const failure = failurePage.locator('.startup-loading__failure');
  await failure.waitFor({ state: 'visible' });
  assert.equal(await failure.getAttribute('role'), 'alert');
  assert.equal(await failure.getByRole('link', { name: 'Reload Tend' }).getAttribute('href'), '');
  const failureMetrics = await failure.evaluate(element => ({
    width: document.documentElement.scrollWidth,
    viewport: innerWidth,
    linkHeight: element.querySelector('a')!.getBoundingClientRect().height
  }));
  assert.deepEqual(failureMetrics, { width: 320, viewport: 320, linkHeight: 44 });
  await failurePage.screenshot({
    path: path.join(screenshotDirectory, 'loading-failure-320.png'),
    fullPage: true
  });
  manifest.push({ path: '/app-preview.html', startupFailure: true, reloadAction: true });
  await failureContext.close();

  await writeFile(path.join(screenshotDirectory, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`PASS: startup fallback, hydration, signed-out/synthetic auth, reduced motion and failure; screenshots: ${screenshotDirectory}`);
} finally {
  await browser.close();
  server.kill();
}
