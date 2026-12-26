const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');

// An optional checkout path lets this harness measure a historical revision.
const args = process.argv.slice(2);
const waterfall = args[0] === '--waterfall';
const smoke = args[0] === '--smoke';
const workspace = args[waterfall || smoke ? 1 : 0];
const root = workspace
  ? path.resolve(workspace)
  : path.resolve(__dirname, '..');
const requireFromWorkspace = createRequire(path.join(root, 'package.json'));
const fixture = [
  { id: 'ci-product', name: 'CI catalogue item', price: 42, stock: 7 },
];
const types = {
  '.json': 'application/json',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
};
const origins = [
  'apps/shell',
  'auth',
  'products',
  'orders',
  'profile',
  'admin',
];

async function serve(app, index) {
  const output = path.join(root, 'dist', app, 'browser');
  await fs.access(
    path.join(
      output,
      index === 0 ? 'federation.manifest.json' : 'remoteEntry.json'
    )
  );
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      let file = url.pathname;
      let body;
      if (index === 0 && file === '/api/products') {
        body = Buffer.from(JSON.stringify(fixture));
        file = 'fixture.json';
      } else {
        if (file === '/' || (index === 0 && file === '/products'))
          file = '/index.html';
        const target = path.resolve(output, '.' + file);
        const relative = path.relative(output, target);
        if (
          relative === '..' ||
          relative.startsWith('..' + path.sep) ||
          path.isAbsolute(relative)
        ) {
          res.writeHead(404).end();
          return;
        }
        body = await fs.readFile(target);
      }
      res.writeHead(200, {
        'content-type': types[path.extname(file)] || 'application/octet-stream',
        'content-length': body.length,
        'cache-control': 'no-store',
        'access-control-allow-origin': 'http://localhost:4200',
      });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(4200 + index, 'localhost', resolve);
  });
  return server;
}

async function measure(browser) {
  const context = await browser.newContext({
    viewport: { width: 1365, height: 768 },
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
  });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const scripts = new Map();
    const trace = [];
    const requests = new Map();
    let navigationStart;
    if (waterfall) {
      cdp.on('Network.requestWillBeSent', (event) => {
        const url = event.request.url;
        if (
          navigationStart === undefined &&
          event.type === 'Document' &&
          url === 'http://localhost:4200/products'
        ) {
          navigationStart = event.timestamp;
        }
        if (
          navigationStart === undefined ||
          !/^http:\/\/localhost:420[0-5]\//.test(url)
        ) {
          return;
        }
        requests.set(event.requestId, {
          url,
          type: event.type,
          startMs: (event.timestamp - navigationStart) * 1000,
          endMs: null,
        });
      });
      cdp.on('Network.responseReceived', (event) => {
        const request = requests.get(event.requestId);
        if (request) request.status = event.response.status;
      });
      cdp.on('Network.loadingFinished', (event) => {
        const request = requests.get(event.requestId);
        if (request) request.endMs = (event.timestamp - navigationStart) * 1000;
      });
      cdp.on('Network.loadingFailed', (event) => {
        const request = requests.get(event.requestId);
        if (request) {
          request.endMs = (event.timestamp - navigationStart) * 1000;
          request.error = event.errorText;
        }
      });
    }
    cdp.on('Network.responseReceived', ({ requestId, response }) => {
      if (/^http:\/\/localhost:420[0-5]\/.+\.js(?:\?|$)/.test(response.url)) {
        scripts.set(requestId, {
          decoded: 0,
          transferred: null,
          status: response.status,
        });
      }
    });
    cdp.on('Network.dataReceived', ({ requestId, dataLength }) => {
      if (scripts.has(requestId)) scripts.get(requestId).decoded += dataLength;
    });
    cdp.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
      if (scripts.has(requestId))
        scripts.get(requestId).transferred = encodedDataLength;
    });
    cdp.on('Tracing.dataCollected', ({ value }) => trace.push(...value));
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: 200000,
      uploadThroughput: 93750,
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.addInitScript(() => {
      window.caseStudy = { lcp: null, card: null };
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          window.caseStudy.lcp = {
            ms: entry.startTime,
            tag: entry.element?.tagName,
            text: entry.element?.textContent?.trim().slice(0, 100),
          };
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      const ready = () => {
        const card = [...document.querySelectorAll('article h2')].find(
          (item) => item.textContent.trim() === 'CI catalogue item'
        );
        if (card && card.getBoundingClientRect().width) {
          requestAnimationFrame(() => {
            window.caseStudy.card = performance.now();
          });
        } else requestAnimationFrame(ready);
      };
      requestAnimationFrame(ready);
    });
    await cdp.send('Tracing.start', {
      categories: 'devtools.timeline,v8,disabled-by-default-v8.compile',
    });
    await page.goto('http://localhost:4200/products', {
      waitUntil: 'commit',
      timeout: 10000,
    });
    const metrics = await page.evaluate(
      () =>
        new Promise((resolve) => {
          setTimeout(
            () => resolve(window.caseStudy),
            Math.max(0, 10000 - performance.now())
          );
        })
    );
    const complete = new Promise((resolve) =>
      cdp.once('Tracing.tracingComplete', resolve)
    );
    await cdp.send('Tracing.end');
    await complete;
    if (
      !metrics?.lcp ||
      !metrics.card ||
      !scripts.size ||
      [...scripts.values()].some(
        (s) => s.transferred === null || s.status !== 200
      )
    ) {
      throw new Error(
        JSON.stringify({ metrics, scripts: [...scripts.values()] })
      );
    }
    const names = /compile|parse|deserialize/i;
    const events = trace.filter(
      (e) => e.ph === 'X' && e.dur > 0 && names.test(e.name)
    );
    const breakdown = {};
    for (const e of events)
      breakdown[e.name] = (breakdown[e.name] || 0) + e.dur;
    const threads = new Map();
    for (const e of events.filter((e) =>
      /^(V8\.(Compile|Parse)|v8\.(compile|parse))/.test(e.name)
    )) {
      const key = e.pid + ':' + e.tid;
      if (!threads.has(key)) threads.set(key, []);
      threads.get(key).push([e.ts, e.ts + e.dur]);
    }
    let compileUs = 0;
    for (const intervals of threads.values()) {
      let end = -Infinity;
      for (const [start, stop] of intervals.sort((a, b) => a[0] - b[0])) {
        compileUs += Math.max(0, stop - Math.max(start, end));
        end = Math.max(end, stop);
      }
    }
    return {
      ...metrics,
      scripts: scripts.size,
      transferred: [...scripts.values()].reduce(
        (sum, item) => sum + item.transferred,
        0
      ),
      decoded: [...scripts.values()].reduce(
        (sum, item) => sum + item.decoded,
        0
      ),
      compileMs: compileUs / 1000,
      breakdown,
      ...(waterfall && { requests: [...requests.values()] }),
    };
  } finally {
    await context.close();
  }
}

(async () => {
  const servers = [];
  let browser;
  try {
    if (
      args.length > (waterfall || smoke ? 2 : 1) ||
      workspace?.startsWith('-')
    ) {
      throw new Error(
        'Usage: node tools/benchmark-products.cjs [--waterfall|--smoke] [checkout-path]'
      );
    }
    for (const [i, app] of origins.entries()) servers.push(await serve(app, i));
    const { chromium, expect } = requireFromWorkspace('@playwright/test');
    browser = await chromium.launch();
    if (smoke) {
      const page = await browser.newPage();
      const [remoteEntry] = await Promise.all([
        page.waitForResponse('http://localhost:4202/remoteEntry.json'),
        page.goto('http://localhost:4200/products', {
          waitUntil: 'domcontentloaded',
        }),
      ]);
      expect(remoteEntry.ok()).toBe(true);
      const card = page.getByRole('article').filter({
        has: page.getByRole('heading', { name: fixture[0].name, exact: true }),
      });
      await expect(card).toBeVisible({ timeout: 30000 });
      await expect(
        card.getByText(`${fixture[0].stock} in stock`, { exact: true })
      ).toBeVisible();
      console.log('Production /products federation smoke passed.');
      return;
    }
    console.log(
      JSON.stringify({
        revision: execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: root,
          encoding: 'utf8',
        }).trim(),
        browser: browser.version(),
        node: process.version,
      })
    );
    if (waterfall) {
      console.log(
        JSON.stringify({ diagnostic: 'waterfall', ...(await measure(browser)) })
      );
      return;
    }
    const samples = [];
    for (let run = 1; run <= 9; run++) {
      try {
        const sample = await measure(browser);
        samples.push(sample);
        console.log(JSON.stringify({ run, ...sample }));
      } catch (error) {
        throw new Error(
          'Cold run ' + run + ' failed; no nine-run median was computed.',
          { cause: error }
        );
      }
    }
    const median = (getValue) => samples.map(getValue).sort((a, b) => a - b)[4];
    console.log(
      JSON.stringify({
        median: {
          lcpMs: median((sample) => sample.lcp.ms),
          fixtureCardMs: median((sample) => sample.card),
          transferredBytes: median((sample) => sample.transferred),
          decodedBytes: median((sample) => sample.decoded),
          parseCompileSpanMs: median((sample) => sample.compileMs),
        },
      })
    );
  } finally {
    if (browser) await browser.close();
    for (const server of servers) server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
