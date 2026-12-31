import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';

const require = createRequire(import.meta.url);
const axeSourcePath = require.resolve('axe-core/axe.min.js');
const axeSource = fs.readFileSync(axeSourcePath, 'utf8');

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!executablePath) {
  throw new Error('No local Chromium/Chrome/Edge executable found for Playwright verification.');
}

const PORT = 3011;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const SCREENSHOT_DIR = path.resolve(process.cwd(), '..', 'docs', 'final-cto-audit', 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function waitForServer(url, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for Next.js production server at ${url}`);
}

const server = spawn(process.execPath, [path.resolve('node_modules/next/dist/bin/next'), 'start', '-p', String(PORT), '-H', '127.0.0.1'], {
  cwd: process.cwd(),
  env: { ...process.env, NODE_ENV: 'production' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

const report = {
  executablePath,
  baseUrl: BASE_URL,
  headerChecks: [],
  bffLiveSecurityChecks: [],
  responsiveChecks: [],
  accessibilityChecks: [],
  interactiveChecks: [],
  screenshots: [],
  consoleErrors: [],
};

try {
  await waitForServer(`${BASE_URL}/`);

  // 1. Live HTTP Security & Cache Header Checks
  const homeRes = await fetch(`${BASE_URL}/`);
  const csp = homeRes.headers.get('content-security-policy') || '';
  const xfo = homeRes.headers.get('x-frame-options') || '';
  const xcto = homeRes.headers.get('x-content-type-options') || '';
  const hsts = homeRes.headers.get('strict-transport-security') || '';
  const poweredBy = homeRes.headers.get('x-powered-by');
  report.headerChecks.push(
    { check: 'CSP frame-ancestors none & object-src none', pass: csp.includes("frame-ancestors 'none'") && csp.includes("object-src 'none'"), value: csp },
    { check: 'CSP connect-src has no wildcard https:', pass: !csp.includes("connect-src 'self' https:"), value: csp },
    { check: 'X-Frame-Options DENY', pass: xfo === 'DENY', value: xfo },
    { check: 'X-Content-Type-Options nosniff', pass: xcto === 'nosniff', value: xcto },
    { check: 'HSTS present in production', pass: hsts.includes('max-age='), value: hsts },
    { check: 'X-Powered-By header stripped', pass: poweredBy === null, value: poweredBy },
  );

  // 2. Live BFF & Session Runtime Security Probes
  const sessionRes = await fetch(`${BASE_URL}/api/auth/session`);
  const sessionCC = sessionRes.headers.get('cache-control') || '';
  report.bffLiveSecurityChecks.push({
    check: 'GET /api/auth/session private no-store',
    pass: sessionRes.status === 200 && sessionCC.includes('no-store') && sessionCC.includes('private'),
    status: sessionRes.status,
    cacheControl: sessionCC,
  });

  const unauthInvRes = await fetch(`${BASE_URL}/api/bff/inventory`);
  const unauthInvBody = await unauthInvRes.json().catch(() => null);
  report.bffLiveSecurityChecks.push({
    check: 'GET /api/bff/inventory unauthenticated returns 401 private no-store',
    pass:
      unauthInvRes.status === 401 &&
      unauthInvBody?.error?.code === 'AUTH_SESSION_REQUIRED' &&
      (unauthInvRes.headers.get('cache-control') || '').includes('no-store'),
    status: unauthInvRes.status,
    code: unauthInvBody?.error?.code,
  });

  const unknownRouteRes = await fetch(`${BASE_URL}/api/bff/internal/debug`);
  report.bffLiveSecurityChecks.push({
    check: 'GET /api/bff/internal/debug unlisted route returns 404',
    pass: unknownRouteRes.status === 404,
    status: unknownRouteRes.status,
  });

  const csrfFailRes = await fetch(`${BASE_URL}/api/bff/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ lines: [] }),
  });
  const csrfFailBody = await csrfFailRes.json().catch(() => null);
  report.bffLiveSecurityChecks.push({
    check: 'POST /api/bff/orders missing X-CareGrid-Request blocked with 403 CSRF',
    pass: csrfFailRes.status === 403 && csrfFailBody?.error?.code === 'CSRF_VALIDATION_FAILED',
    status: csrfFailRes.status,
    code: csrfFailBody?.error?.code,
  });

  const authPostProdRes = await fetch(`${BASE_URL}/api/bff/catalog/products`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-caregrid-request': '1',
      origin: BASE_URL,
    },
    body: JSON.stringify({ sku: 'X', brandName: 'X', dosageForm: 'TABLET', prescriptionClassification: 'OTC' }),
  });
  report.bffLiveSecurityChecks.push({
    check: 'POST /api/bff/catalog/products unauthenticated fails closed with 401 at BFF',
    pass: authPostProdRes.status === 401,
    status: authPostProdRes.status,
  });

  // 3. Browser Launch — Responsive, Accessibility & Interactive Flows
  const browser = await chromium.launch({ executablePath, headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  page.on('pageerror', (err) => {
    report.consoleErrors.push(err.message);
  });

  const viewports = [
    { name: '360px', width: 360, height: 800 },
    { name: '390px', width: 390, height: 844 },
    { name: '768px', width: 768, height: 1024 },
    { name: '1024px', width: 1024, height: 768 },
    { name: '1440px', width: 1440, height: 900 },
  ];

  const routesToAudit = ['/', '/medicines', '/pharmacies', '/login', '/register', '/erp/dashboard', '/forbidden'];

  for (const route of routesToAudit) {
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });
      const dims = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      const hasOverflow = dims.scrollWidth > dims.innerWidth + 1;
      report.responsiveChecks.push({
        route,
        viewport: vp.name,
        scrollWidth: dims.scrollWidth,
        innerWidth: dims.innerWidth,
        pass: !hasOverflow,
      });

      if ((vp.name === '360px' || vp.name === '1440px') && ['/', '/login', '/pharmacies', '/erp/dashboard'].includes(route)) {
        const slug = route === '/' ? 'home' : route.replace(/^\/+/, '').replace(/\//g, '-');
        const shotName = `${slug}-${vp.name}.png`;
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, shotName), fullPage: false });
        report.screenshots.push(shotName);
      }
    }

    // Run axe-core WCAG 2.0/2.1/2.2 AA audit at 1440px
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });
    await page.addScriptTag({ content: axeSource });
    const axeResult = await page.evaluate(async () => {
      return await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
      });
    });
    report.accessibilityChecks.push({
      route,
      violationCount: axeResult.violations.length,
      violations: axeResult.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.slice(0, 3).map((n) => n.html),
      })),
    });
  }

  // 4. Interactive Browser Behavior Checks
  // 4a. Login Zod v4 validation check
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Sign In' }).click();
  const loginValidationVisible = await page.getByText(/valid email/i).isVisible();
  report.interactiveChecks.push({
    check: 'Login form Zod v4 client validation displays error message',
    pass: loginValidationVisible,
  });

  // 4b. Public registration exposes ZERO role/admin selectors
  await page.goto(`${BASE_URL}/register`, { waitUntil: 'networkidle' });
  const roleInputs = await page.locator('input[name*="role"], select[name*="role"], input[name*="admin"]').count();
  report.interactiveChecks.push({
    check: 'Public registration form exposes zero role/admin inputs',
    pass: roleInputs === 0,
  });

  // 4c. Unauthenticated /erp/dashboard renders sign-in guard without exposing ERP data
  await page.goto(`${BASE_URL}/erp/dashboard`, { waitUntil: 'networkidle' });
  const erpSignInRequired = await page.getByRole('heading', { name: /sign in required/i }).isVisible();
  report.interactiveChecks.push({
    check: 'Unauthenticated /erp/dashboard renders sign-in required guard',
    pass: erpSignInRequired,
  });

  // 4d. Unauthenticated /account renders sign-in guard
  await page.goto(`${BASE_URL}/account`, { waitUntil: 'networkidle' });
  const accountSignInRequired = await page.getByRole('heading', { name: /sign in required/i }).isVisible();
  report.interactiveChecks.push({
    check: 'Unauthenticated /account renders sign-in required guard',
    pass: accountSignInRequired,
  });

  await browser.close();

  const reportOutPath = path.resolve(process.cwd(), '..', 'docs', 'final-cto-audit', 'browser-verification-report.json');
  fs.writeFileSync(reportOutPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify(report, null, 2));
} finally {
  server.kill('SIGTERM');
}
