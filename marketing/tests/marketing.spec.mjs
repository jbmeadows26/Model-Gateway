import { test, expect } from '@playwright/test';

// This suite verifies the local combined build; live provider/catalog behavior is
// covered independently by the hosted identity and native contract suites.
test.beforeEach(async ({ context }) => {
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === 'http://127.0.0.1:4173' ? route.continue() : route.abort('blockedbyclient');
  });
});

test('marketing content, layout, links and keyboard navigation', async ({ page }, testInfo) => {
  const errors = [];
  const failedAssets = [];
  page.on('response', r => { if (r.url().includes('/_next/') && r.status() >= 400) failedAssets.push(r.url()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(process.env.GATEWAY_COMBINED_QA ? '/marketing/' : '/', {waitUntil:'domcontentloaded'});
  await expect(page).toHaveTitle('Elephant Gateway | AI Orchestration, Model Discovery & Automation');
  await expect(page.locator('main > section')).toHaveCount(12);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('See the whole picture.'); await page.locator('.hero-art img').evaluate(img=>img.decode());
  expect(await page.locator('.hero-art img').evaluate(img=>[img.naturalWidth,img.naturalHeight])).toEqual([642,250]);
  await expect(page.locator('#capabilities article')).toHaveCount(6);
  await expect(page.getByRole('link', { name: 'Get Started' })).toHaveAttribute('href', 'https://model-gateway-two.vercel.app/');
  for (const name of ['Explore the Model Library','Explore Developer Tools','Open Elephant Gateway']) {
    for (const link of await page.getByRole('link', { name, exact: true }).all()) {
      await expect(link).toHaveAttribute('href','https://model-gateway-two.vercel.app/');
    }
  }
  await page.getByRole('link', { name: 'Explore Models', exact: true }).click();
  await expect(page).toHaveURL(/#models$/);
  await expect(page.locator('#models')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.goto(process.env.GATEWAY_COMBINED_QA ? '/marketing/' : '/', {waitUntil:'domcontentloaded'});
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link',{name:'Skip to content'})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
  expect(errors).toEqual([]);
  expect(failedAssets).toEqual([]);
  await expect(page.locator('.hero')).toHaveCSS('display','grid');
  await page.getByRole('link', {name:'Elephant Gateway home'}).click();
  await expect(page).toHaveURL(process.env.GATEWAY_COMBINED_QA ? /\/marketing\/$/ : /\/$/);
  await page.screenshot({path:testInfo.outputPath('marketing.png'),fullPage:true,animations:'disabled',timeout:10000});
});

test('existing workspace remains at root', async ({ page }) => {
  test.skip(!process.env.GATEWAY_COMBINED_QA, 'Combined release only');
  await page.goto('/', {waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading', {name: 'Compare answers'})).toBeVisible();
  // The existing compact header hides the policy label below 721px; the policy must remain accessible in Settings.
  const policy = page.locator('.topbar .policy');
  await expect(policy).toHaveText('No paid fallback');
  if (page.viewportSize().width > 720) await expect(policy).toBeVisible();
  await expect(page.getByRole('button',{name:'Open Elephant Gateway'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Results',exact:true})).toBeVisible();
  await expect(page.locator('.workspace')).toBeVisible();
  await page.getByRole('button', {name:'Account and privacy settings'}).click();
  const settings = page.getByRole('dialog', {name:'Account & privacy'});
  await expect(settings).toBeVisible();
  await expect(settings.getByText(/Only exact free model routes are allowed\. No paid fallback\./)).toBeVisible();
  await settings.getByRole('button',{name:'Done',exact:true}).click();
  await expect(settings).not.toBeVisible();
});
