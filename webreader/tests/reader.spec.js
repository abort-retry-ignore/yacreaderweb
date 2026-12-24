const { test, expect } = require('@playwright/test');
const { cleanTitle, cleanTitles } = require('../src/titles');

test.describe('library shell', () => {
  test('renders library search results from upstream search API', async ({ page }) => {
    await page.goto('/libraries/lib-1/folders/1?q=batman', { waitUntil: 'domcontentloaded' });

    await expect(page.getByRole('heading', { name: 'Mock Library' })).toBeVisible();
    await expect(page.locator('input[name="q"][value="batman"]')).toBeVisible();
    await expect(page.getByText('Search results for “batman”')).toBeVisible();
    await expect(page.locator('.folder-tile .tile-title', { hasText: 'Batman' })).toBeVisible();
    await expect(page.locator('.comic-tile .tile-title', { hasText: 'Batman Year One' })).toBeVisible();
  });

  test('uses Escape to move up comic, folder, library, then stops at root', async ({ page }) => {
    await page.goto('/libraries/lib-1/comics/comic-1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });

    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/libraries\/lib-1\/folders\/2$/);
    await expect(page.getByRole('heading', { name: 'Mock Library' })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/libraries\/lib-1\/folders\/1$/);

    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/$/);

    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe('comic reader', () => {
  test('resumes saved page by default and allows opt-out', async ({ page }) => {
    await page.goto('/libraries/lib-1/comics/comic-1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });

    await page.evaluate(() => {
      localStorage.setItem('yacreaderweb_progress_lib-1_comic-1', JSON.stringify({ page: 2, spread: false, zoom: 100 }));
    });

    await page.goto('/libraries/lib-1/comics/comic-1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });
    await expect(page).toHaveURL(/\?page=2(&|$)/);

    await page.goto('/libraries/lib-1/comics/comic-1?resume=0', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });
    await expect(page).toHaveURL(/\?resume=0&page=0(&|$)/);
  });

  test('shows loading ring while waiting for the page image', async ({ page }) => {
    await page.goto('/libraries/lib-1/comics/comic-1?pin=0', { waitUntil: 'domcontentloaded' });

    await expect(page.locator('#loading-ring')).toBeVisible();
    await expect(page.locator('#viewer img')).toHaveCount(0);

    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });
    await expect(page.locator('#loading-ring')).toHaveCount(0);
  });

  test('keeps toolbar hidden on page turn when unpinned', async ({ page }) => {
    await page.goto('/libraries/lib-1/comics/comic-1?pin=0', { waitUntil: 'domcontentloaded' });

    const toolbar = page.locator('#toolbar');
    const toolbarToggle = page.locator('#toolbar-toggle');
    const viewer = page.locator('#viewer');

    await expect(toolbar).toHaveCSS('opacity', '0');
    await expect(toolbar).toHaveCSS('height', '0px');
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });

    const box = await viewer.boundingBox();
    if (!box) throw new Error('Viewer not rendered');

    await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.5);
    await page.mouse.click(box.x + box.width * 0.85, box.y + box.height * 0.5);

    await expect(toolbar).toHaveCSS('opacity', '0');
    await expect(toolbar).toHaveCSS('height', '0px');

    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });
    await expect(toolbar).toHaveCSS('opacity', '0');
    await expect(toolbar).toHaveCSS('height', '0px');

    await page.mouse.move(box.x + box.width * 0.83, box.y + box.height * 0.5);
    await expect(toolbar).toHaveCSS('opacity', '0');
    await expect(toolbar).toHaveCSS('height', '0px');

    await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.5);
    await expect(toolbar).toHaveCSS('opacity', '0');
    await expect(toolbar).toHaveCSS('height', '0px');

    await expect(toolbarToggle).toBeVisible();
    await toolbarToggle.click();
    await expect(toolbar).toHaveCSS('opacity', '1');
    await expect(toolbar).not.toHaveCSS('height', '0px');
  });

  test('does not auto-reveal toolbar on touch devices', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();

    await page.goto('/libraries/lib-1/comics/comic-1?pin=0', { waitUntil: 'domcontentloaded' });

    const toolbar = page.locator('#toolbar');
    const viewer = page.locator('#viewer');

    await expect(toolbar).toHaveCSS('opacity', '0');
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });

    const box = await viewer.boundingBox();
    if (!box) throw new Error('Viewer not rendered');

    await page.touchscreen.tap(box.x + box.width * 0.5, box.y + box.height * 0.5);

    await expect(toolbar).toHaveCSS('opacity', '0');

    await context.close();
  });

  test('can hide the page number overlay', async ({ page }) => {
    await page.goto('/libraries/lib-1/comics/comic-1?overlay=0&pin=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });

    await page.locator('[data-action="next"]').click();
    await expect(page).toHaveURL(/page=1/);
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });
    await expect(page.locator('#loading-ring')).toHaveCount(0);
    await expect(page.locator('#page-overlay')).toHaveText('');
  });

  test('zooms with ctrl + wheel instead of the browser', async ({ page }) => {
    await page.goto('/libraries/lib-1/comics/comic-1?pin=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });

    await page.evaluate(() => {
      window.dispatchEvent(new WheelEvent('wheel', {
        deltaY: -120,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }));
    });

    await expect(page).toHaveURL(/zoom=110/);
    const scale = await page.evaluate(() => (window.visualViewport && window.visualViewport.scale) || 1);
    expect(scale).toBe(1);
  });

  test('keeps the zoomed page in place until the next page is ready', async ({ page }) => {
    await page.goto('/libraries/lib-1/comics/comic-1?zoom=200&pin=1&anim=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });

    // Turn the page while scrolled down, recording what is on screen every frame.
    const result = await page.evaluate(async () => {
      const viewer = () => document.getElementById('viewer');
      const topOf = (img) => Math.round(img.getBoundingClientRect().top);
      viewer().scrollTop = 300;
      const oldImg = viewer().querySelector('img');
      const oldSrc = oldImg.src;
      const oldTop = topOf(oldImg);
      const oldTops = new Set();
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

      document.querySelector('[data-action="next"]').click();
      const deadline = performance.now() + 4000;
      let sawOutgoing = false;
      while (performance.now() < deadline) {
        const imgs = [...viewer().querySelectorAll('img')];
        imgs.filter((img) => img.src === oldSrc).forEach((img) => oldTops.add(topOf(img)));
        if (document.getElementById('page-outgoing')) sawOutgoing = true;
        else if (sawOutgoing) break;
        await frame();
      }
      const imgs = [...viewer().querySelectorAll('img')];
      return {
        oldTop,
        oldTops: [...oldTops],
        sawOutgoing,
        finalCount: imgs.length,
        changed: imgs[0].src !== oldSrc,
        scrollTop: viewer().scrollTop,
      };
    });

    expect(result.sawOutgoing).toBe(true);
    expect(result.oldTops).toEqual([result.oldTop]);
    expect(result.finalCount).toBe(1);
    expect(result.changed).toBe(true);
    expect(result.scrollTop).toBe(0);
  });

  test('ignores a slow page that finishes after a newer page turn', async ({ page }) => {
    await page.route('**/pages/2', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue().catch(() => {});
    });
    await page.goto('/libraries/lib-1/comics/comic-1?pin=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#page-stage img')).toHaveAttribute('src', /pages\/3/, { timeout: 5000 });
    await page.waitForTimeout(2000);
    await expect(page.locator('#page-stage img')).toHaveAttribute('src', /pages\/3/);
  });

  test('puts the page progress bar in the toolbar', async ({ page }) => {
    await page.goto('/libraries/lib-1/comics/comic-1?pin=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#toolbar #page-range')).toBeVisible();
    await expect(page.locator('#page-bar')).toHaveCount(0);
  });

  test('jumps to a typed page number', async ({ page }) => {
    await page.goto('/libraries/lib-1/comics/comic-1?pin=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });

    const input = page.locator('#page-input');
    await input.click();
    await input.fill('2');
    await input.press('Enter');

    await expect(page).toHaveURL(/page=2/);
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });
    await expect(input).toHaveValue('2');
  });

  test('reverses click zones when rtl=1', async ({ page }) => {
    await page.goto('/libraries/lib-1/comics/comic-1?rtl=1&pin=0', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });

    const viewer = page.locator('#viewer');
    const box = await viewer.boundingBox();
    if (!box) throw new Error('Viewer not rendered');

    await page.mouse.click(box.x + box.width * 0.15, box.y + box.height * 0.5);
    await expect(page).toHaveURL(/page=1/);
  });

  test('stacks pages in vertical reading mode', async ({ page }) => {
    await page.goto('/libraries/lib-1/comics/comic-1?mode=vertical&pin=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.v-page')).toHaveCount(3);
    await expect(page.locator('#viewer img')).toHaveCount(3, { timeout: 8000 });

    await page.locator('#viewer').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect.poll(() => page.url()).toMatch(/page=2/);
  });
});

test.describe('titles', () => {
  test('cleans scan-style file names', () => {
    expect(cleanTitle('100 Bullets (001 - 100 + Brother Lono 01 - 08) (1999 - 2014) (Minutemen-Acan+G85 & Megan-Empire).cbr'))
      .toEqual({ title: '100 Bullets', years: '1999–2014' });
    expect(cleanTitle('The_X-Files_-_Season_10_001_(2013)_(Digital).cbr')).toEqual({ title: 'The X-Files - Season 10 001', years: '2013' });
    expect(cleanTitle('(2000)').title).toBe('(2000)');
  });

  test('keeps full names when cleaned titles would clash', () => {
    expect(cleanTitles(['Star Wars (Dark Horse)', 'Star Wars', 'Bone']).map((entry) => entry.title))
      .toEqual(['Star Wars (Dark Horse)', 'Star Wars', 'Bone']);
  });
});

test.describe('login', () => {
  for (const [next, expected] of [
    ['//evil.example', '/'],
    ['/\\evil.example', '/'],
    ['/.//evil.example', '/'],
    ['https://evil.example/', '/'],
    ['/libraries/lib-1/folders/1?q=bat', '/libraries/lib-1/folders/1?q=bat'],
  ]) {
    test(`redirects ${next} to ${expected}`, async ({ request }) => {
      const response = await request.post('http://127.0.0.1:3210/login', {
        form: { username: 'reader', password: 'test-only', next },
        maxRedirects: 0,
      });
      expect(response.status()).toBe(302);
      expect(response.headers().location).toBe(expected);
    });
  }
});

test.describe('reader fixes', () => {
  for (const [width, zoom] of [[390, 200], [1280, 300]]) {
    test(`can scroll to both edges at ${zoom}% on a ${width}px screen`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/libraries/lib-1/comics/comic-1?zoom=${zoom}`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });
      const edges = await page.locator('#viewer').evaluate((el) => {
        const rect = () => el.querySelector('img').getBoundingClientRect();
        el.scrollLeft = 0;
        const left = rect().left;
        el.scrollLeft = el.scrollWidth;
        return { left, right: rect().right, view: el.clientWidth, overflows: rect().width > el.clientWidth };
      });
      expect(edges.overflows).toBe(true);
      expect(edges.left).toBeGreaterThanOrEqual(0);
      expect(edges.right).toBeLessThanOrEqual(edges.view);
    });
  }

  for (const width of [320, 390]) {
    test(`toolbar buttons fit on a ${width}px phone`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/libraries/lib-1/comics/comic-1?pin=1', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });
      for (const action of ['prev', 'next', 'menu', 'pin']) {
        const box = await page.locator(`#toolbar [data-action="${action}"]`).boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      await page.locator('[data-action="menu"]').click();
      await expect(page.locator('#reader-menu')).toBeInViewport({ ratio: 1 });
    });
  }

  test('offers a retry when a page fails to load', async ({ page }) => {
    await page.route('**/pages/1*', (route) => route.abort());
    await page.goto('/libraries/lib-1/comics/comic-1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#load-error')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#loading-ring')).toHaveCount(0);
    await page.unroute('**/pages/1*');
    await page.locator('#load-retry').click();
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });
    await expect(page.locator('#load-error')).toHaveCount(0);
  });

  test('hides the zoom control when idle and shows it on mouse move', async ({ page }) => {
    await page.goto('/libraries/lib-1/comics/comic-1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#zoom-controls')).toBeHidden({ timeout: 5000 });
    await page.mouse.move(300, 300);
    await expect(page.locator('#zoom-controls')).toBeVisible();
  });

  test('phone pages do not scroll sideways', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.addInitScript(() => {
      localStorage.setItem('yacreaderweb_recent', JSON.stringify(Array.from({ length: 8 }, (_, i) => (
        { libraryId: 'lib-1', comicId: `c${i}`, title: `Comic ${i}`, page: 1, total: 9 }
      ))));
    });
    for (const path of ['/', '/libraries/lib-1/folders/1']) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    }
  });

  test('lists part-read comics on the home page until finished', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#continue-reading')).toBeHidden();
    await page.goto('/libraries/lib-1/comics/comic-1?page=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#viewer img')).toHaveCount(1, { timeout: 5000 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.continue-card')).toContainText('Mock Comic');
    await page.locator('.continue-card').click();
    await expect(page).toHaveURL(/comics\/comic-1.*page=1/);
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/page=2/);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#continue-reading')).toBeHidden();
  });
});
