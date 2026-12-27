import type { Page } from '@playwright/test';
import { expect, fakeApi, test } from './fixtures.ts';

type Packed = { species: string[]; trees: [string, number, number, string | null, number, number][] };
/** The first tree of a fruit whose id starts with `prefix`. */
async function treeOf(page: Page, species: string, prefix = '') {
	const data = (await (await page.request.get('/trees.json')).json()) as Packed;
	return data.trees.find((t) => t[1] === data.species.indexOf(species) && t[0].startsWith(prefix))!;
}
const center = (page: Page) =>
	page.evaluate(() => (window as unknown as { __mapCenter?: () => [number, number] }).__mapCenter?.() ?? [0, 0]);

test('a link opens its tree, far from where the map starts and whatever the filters', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 640 });
	const [id, , , , lng, lat] = await treeOf(page, 'orange', 'porto:');
	await page.goto(`/?e2e=1&fruta=figo&arvore=${id}`);
	await expect(page.getByTestId('tree-sheet').getByRole('heading', { level: 2 })).toHaveText('Laranja');
	const away = async () => {
		const [x, y] = await center(page);
		return Math.max(Math.abs(x - lng), Math.abs(y - lat));
	};
	await expect.poll(away, { timeout: 15_000 }).toBeLessThan(0.01);
	await expect(page).toHaveURL(/fruta=figo/);
});

test('the address follows the tree that is open', async ({ page }) => {
	await page.goto('/?e2e=1&fruta=azeitona');
	await page.waitForFunction(() => '__openFirstTree' in window);
	await page.evaluate(() => (window as unknown as { __openFirstTree: () => void }).__openFirstTree());
	await expect(page).toHaveURL(/fruta=azeitona&arvore=[^&]+$/);
	await page.reload();
	await expect(page.getByTestId('tree-sheet')).toBeVisible();
	await page.getByTestId('panel-close').click();
	await expect(page).toHaveURL(/fruta=azeitona$/);
});

test('changing the language keeps the tree open', async ({ page }) => {
	const [id] = await treeOf(page, 'orange', 'porto:');
	await page.goto(`/?arvore=${id}`);
	await expect(page.getByTestId('tree-sheet')).toBeVisible();
	await page.getByTestId('menu-open').click();
	await page.getByTestId('settings-open').click();
	await expect(page.getByTestId('lang-en')).toHaveAttribute('href', `/en?arvore=${id}`);
	await page.getByTestId('lang-en').click();
	await expect(page.getByTestId('tree-sheet').getByRole('heading', { level: 2 })).toHaveText('Orange');
	await expect(page).toHaveURL(new RegExp(`/en\\?arvore=${id}$`));
});

test('says so when the tree is no longer on the map', async ({ page }) => {
	await page.goto('/?arvore=porto:nope');
	await expect(page.getByTestId('notice')).toHaveText('Esta árvore já não está no mapa.');
	await expect(page.getByTestId('tree-sheet')).toHaveCount(0);
	await expect(page).not.toHaveURL(/arvore/);
});

test('says so when a report took the tree off the map', async ({ page }) => {
	const [id] = await treeOf(page, 'olive');
	await fakeApi(page, { rows: [{ type: 'gone', tree_id: id, created_at: '2026-11-10T09:00:00Z' }] });
	await page.goto(`/?arvore=${id}`);
	await expect(page.getByTestId('notice')).toHaveText('Esta árvore já não está no mapa.');
	await expect(page.getByTestId('tree-sheet')).toHaveCount(0);
});

test('on a computer the button copies the link', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	const [id] = await treeOf(page, 'olive');
	await page.goto(`/en?arvore=${id}`);
	await page.getByTestId('share').click();
	await expect(page.getByTestId('share-result')).toHaveText('Link copied');
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`https://rotadafruta.org/en?arvore=${id}`);
});

test('shows the link when it cannot be copied', async ({ page }) => {
	await page.addInitScript(() => {
		navigator.clipboard.writeText = () => Promise.reject(new Error('no'));
	});
	const [id] = await treeOf(page, 'olive');
	await page.goto(`/?arvore=${id}`);
	await page.getByTestId('share').click();
	await expect(page.getByTestId('share-result')).toContainText(`https://rotadafruta.org/?arvore=${id}`);
});

test.describe('on a phone', () => {
	test.use({ isMobile: true, viewport: { width: 360, height: 640 } });

	test('the button opens the share menu, and closing that menu is not an error', async ({ page }) => {
		await page.addInitScript(() => {
			const w = window as unknown as { shared: ShareData[] };
			w.shared = [];
			navigator.share = async (data) => {
				w.shared.push(data!);
				throw new DOMException('closed', 'AbortError');
			};
		});
		const [id, , , address] = await treeOf(page, 'olive');
		await page.goto(`/?arvore=${id}`);
		const button = page.getByTestId('share');
		await button.scrollIntoViewIfNeeded();
		expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
		await button.click();
		const shared = await page.evaluate(() => (window as unknown as { shared: ShareData[] }).shared);
		expect(shared).toEqual([{ title: `Azeitona, ${address}`, url: `https://rotadafruta.org/?arvore=${id}` }]);
		await expect(page.getByTestId('share-result')).toHaveText('');
	});
});
