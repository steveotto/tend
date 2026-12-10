import { chromium } from 'playwright';

/** Same browser contracts locally and in CI; optional isolated loopback-only runner. */
export function launchTestBrowser() {
  const endpoint = process.env.TEND_TEST_BROWSER_WS;
  if (!endpoint) return chromium.launch({ headless: true });
  const url = new URL(endpoint);
  if (!['ws:', 'wss:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new Error('The optional test browser endpoint must be loopback-only.');
  }
  return chromium.connect(endpoint, { exposeNetwork: '<loopback>' });
}
