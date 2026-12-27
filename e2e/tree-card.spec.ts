import type { Page } from '@playwright/test';
import { expect, fakeApi, test } from './fixtures.ts';

const NOW = new Date('2026-11-15T12:00:00Z');
type Packed = { species: string[]; trees: [string, number, number, string | null, number, number][] };
async function open(page: Page, path = '/', species = 'olive') {
	const data = (await (await page.request.get('/trees.json')).json()) as Packed;
	const tree = data.trees.find((t) => t[1] === data.species.indexOf(species) && t[3])!;
	await page.goto(`${path}?e2e=1&arvore=${tree[0]}`);
	await expect(page.getByTestId('tree-sheet')).toBeVisible();
	return tree;
}
const height = async (page: Page) => (await page.getByTestId('tree-sheet').boundingBox())!.height;

for (const [w, h] of [
	[360, 640],
	[390, 844]
])
	test(`${w}x${h}: opens at half height, with directions in reach and the tree in sight`, async ({ page }) => {
		await fakeApi(page);
		await page.setViewportSize({ width: w, height: h });
		await open(page, '/', 'lemon');
		expect(await height(page)).toBeLessThanOrEqual(h / 2 + 1);
		for (const id of ['share', 'directions']) await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
		// The map aims at the middle of what's left between the fruit buttons and the card.
		const chips = (await page.getByTestId('chips').boundingBox())!;
		const sheet = (await page.getByTestId('tree-sheet').boundingBox())!;
		const aim = () =>
			page.evaluate(() => (window as unknown as { __treeAt?: () => { y: number } | null }).__treeAt?.()?.y ?? -1);
		await expect.poll(aim, { timeout: 15_000 }).toBeGreaterThan(chips.y + chips.height + 10);
		await expect.poll(aim).toBeLessThan(sheet.y - 10);
	});

test('a phone: scrolling the card gives it more room', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await open(page);
	expect(await height(page)).toBeLessThanOrEqual(423);
	await page.getByTestId('tree-sheet').hover();
	await page.mouse.wheel(0, 120);
	await expect.poll(() => height(page)).toBeGreaterThan(844 * 0.6);
	await expect(page.getByTestId('panel-close')).toBeInViewport({ ratio: 1 });
});

test('the average sits at the top, only once someone rated the tree', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const db = await fakeApi(page);
	const [id] = await open(page);
	await expect(page.getByTestId('no-reviews')).toBeAttached();
	await expect(page.getByTestId('average')).toHaveCount(0);
	const before = (await page.getByTestId('directions').boundingBox())!.y;
	db.rows = [{ id: 'a', type: 'tree_review', tree_id: id, rating: 4.5, created_at: '2026-11-10T09:00:00Z' }];
	await page.reload();
	await expect(page.getByTestId('average')).toHaveText('4,5 (1 nota)');
	await expect(page.getByTestId('average')).toBeInViewport({ ratio: 1 });
	expect((await page.getByTestId('directions').boundingBox())!.y).toBeCloseTo(before, 0);
});

test('rare reports wait behind one button', async ({ page }) => {
	await open(page);
	for (const id of ['report-ripe', 'report-picked']) await expect(page.getByTestId(id)).toBeVisible();
	await expect(page.getByTestId('report-gone')).toHaveCount(0);
	await page.getByTestId('report-more').click();
	await expect(page.getByTestId('report-gone')).toBeFocused();
	for (const id of ['report-wrong_species', 'report-not_public']) await expect(page.getByTestId(id)).toBeVisible();
});

test('the picking rules open in full, and closing them returns to the tree', async ({ page }) => {
	await open(page);
	await page.getByTestId('rules').click();
	await expect(page.getByTestId('etiquette')).toBeVisible();
	await page.getByTestId('menu').getByTestId('panel-close').click();
	await expect(page.getByTestId('menu')).toHaveCount(0);
	await expect(page.getByTestId('tree-sheet')).toBeVisible();
	await expect(page.getByTestId('rules')).toBeFocused();
	await page.getByTestId('menu-open').click();
	await expect(page.getByTestId('etiquette')).toHaveCount(0);
});

test('a phone: tapping a tree low on the map moves it above the card', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const at = () =>
		page.evaluate(() => (window as unknown as { __treeAt?: () => { x: number; y: number } | null }).__treeAt?.());
	await open(page, '/', 'lemon');
	// Settled halfway between the fruit buttons and the card.
	await expect.poll(async () => Math.abs(((await at())?.y ?? 0) - 276), { timeout: 15_000 }).toBeLessThan(5);
	const start = (await at())!;
	await page.getByTestId('panel-close').click();
	// Drag the map down, and stop before letting go so it doesn't glide.
	await page.mouse.move(60, 250);
	await page.mouse.down();
	await page.mouse.move(60, 560, { steps: 10 });
	await page.waitForTimeout(400);
	await page.mouse.up();
	await page.waitForTimeout(300);
	await page.mouse.click(start.x, start.y + 310);
	await expect(page.getByTestId('tree-sheet')).toBeVisible();
	await expect.poll(async () => (await at())?.y ?? 999, { timeout: 10_000 }).toBeLessThan(844 / 2 - 10);
});

test('the top of the card has the name, the Latin name and a plain status', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 640 });
	const db = await fakeApi(page);
	const [id] = await open(page);
	await expect(page.getByTestId('status')).toHaveText('Na época');
	await expect(page.getByTestId('latin')).toHaveText('Olea');
	const name = (await page.getByRole('heading', { name: 'Azeitona' }).boundingBox())!;
	const latin = (await page.getByTestId('latin').boundingBox())!;
	const status = (await page.getByTestId('status').boundingBox())!;
	expect(latin.y).toBeGreaterThanOrEqual(name.y + name.height - 1);
	expect(status.y).toBeGreaterThanOrEqual(latin.y + latin.height - 1);
	const yesterday = await page.evaluate(() => new Date(Date.now() - 86_400_000).toISOString());
	db.rows = [{ type: 'ripe', tree_id: id, created_at: yesterday }];
	await page.reload();
	await expect(page.getByTestId('status')).toHaveText('Madura');
	for (const it of ['share', 'directions']) await expect(page.getByTestId(it)).toBeInViewport({ ratio: 1 });
});

test('reports and written reviews share one list, newest first, with how long ago', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 640 });
	await page.clock.setFixedTime(NOW);
	const db = await fakeApi(page);
	const [id] = await open(page);
	await expect(page.getByTestId('no-reviews')).toBeVisible();
	const of = { tree_id: id };
	db.rows = [
		{ ...of, id: '1', type: 'tree_review', rating: 4.5, note: 'Muito boas', created_at: '2026-11-08T09:05:00Z' },
		{ ...of, id: '2', type: 'ripe', note: 'Do lado do muro', created_at: '2026-11-10T16:14:00Z' },
		{ ...of, id: '3', type: 'picked', created_at: '2026-07-01T23:30:00Z' },
		{ ...of, id: '4', type: 'tree_review', rating: 2, created_at: '2026-11-11T09:00:00Z' }, // stars alone: only in the average
		{ ...of, id: '6', type: 'gone', note: 'Só resta o tronco', created_at: '2026-11-12T09:00:00Z' },
		{
			...of,
			id: '5',
			type: 'tree_review',
			rating: 3,
			note: 'Por aprovar',
			waiting: true,
			created_at: '2026-11-11T09:00:00Z'
		}
	];
	await page.reload();
	const items = page.getByTestId('reviews').getByRole('listitem');
	await expect(items).toHaveCount(4);
	for (const item of await items.all()) {
		await expect(item).toContainText('Utilizador anónimo');
		await expect(item.getByTestId('avatar')).toBeVisible();
	}
	await expect(items.nth(0)).toContainText('Não está aqui');
	await expect(items.nth(0)).toContainText('Só resta o tronco');
	await expect(items.nth(1)).toContainText('Madura');
	await expect(items.nth(1)).toContainText('“Do lado do muro”');
	await expect(items.nth(1)).toContainText('5d');
	await expect(items.nth(2).getByRole('img', { name: '4,5 em 5' })).toBeVisible();
	await expect(items.nth(2)).toContainText('“Muito boas”');
	await expect(items.nth(3)).toContainText('Já colhida');
	await expect(items.nth(3)).toContainText('4m');
	await expect(items.nth(3).locator('time')).toHaveAttribute('datetime', '2026-07-01T23:30:00Z');
	await expect(items.nth(3).locator('time')).toHaveAttribute('title', /2\/07\/2026, 00:30/); // Lisbon time
	expect(await page.getByTestId('tree-sheet').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});

for (const [type, words] of [
	['gone', 'já não está aqui'],
	['wrong_species', 'outro fruto'],
	['not_public', 'terreno privado']
])
	test(`an approved ${type} report puts a fixed warning on the card`, async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 640 });
		await page.clock.setFixedTime(NOW);
		const db = await fakeApi(page);
		const [id] = await open(page);
		const report = { type, tree_id: id, created_at: '2026-11-10T16:14:00Z' };
		db.rows = [{ ...report, waiting: true }];
		await page.reload();
		await expect(page.getByTestId('no-reviews')).toBeAttached();
		await expect(page.getByTestId('warning')).toHaveCount(0);
		db.rows = [report];
		await page.reload();
		const warning = page.getByTestId('warning');
		await expect(warning).toContainText(words);
		// Apart from the sentence, so it doesn't read as its last word.
		await expect(warning.locator('p, span').filter({ hasText: words }).first()).not.toContainText('5d');
		await expect(warning.locator('time')).toContainText('5d');
		for (const it of ['share', 'directions']) await expect(page.getByTestId(it)).toBeInViewport({ ratio: 1 });
		await expect(page.getByTestId('status')).toHaveCount(0);
		await page.getByTestId('rate').scrollIntoViewIfNeeded();
		await expect(warning).toBeInViewport({ ratio: 1 });
		await expect(page.getByTestId('panel-close')).toBeInViewport({ ratio: 1 });
	});

test('earlier seasons wait behind one button', async ({ page }) => {
	await page.clock.setFixedTime(NOW);
	const db = await fakeApi(page);
	const [id] = await open(page);
	const ripe = { type: 'ripe', tree_id: id };
	// Olives: the season ends in January.
	db.rows = [
		{ ...ripe, id: '1', created_at: '2026-11-10T16:14:00Z' },
		{ ...ripe, id: '2', note: 'Do ano passado', created_at: '2025-11-10T16:14:00Z' }
	];
	await page.reload();
	await expect(page.getByTestId('reviews').getByRole('listitem')).toHaveCount(1);
	const older = page.getByText('Épocas anteriores (1)');
	await expect(page.getByText('Do ano passado')).toBeHidden();
	expect((await older.boundingBox())!.height).toBeGreaterThanOrEqual(44);
	await older.click();
	await expect(page.getByText('Do ano passado')).toBeVisible();
	db.rows = [db.rows[1]];
	await page.reload();
	await expect(page.getByTestId('no-reviews')).toHaveText('Ainda sem visitas nesta época.');
	await expect(older).toBeVisible();
});

test('directions look like the other buttons and say they open another site', async ({ page }) => {
	await fakeApi(page);
	await open(page);
	const directions = page.getByTestId('directions');
	await expect(directions).toHaveAccessibleName('Como chegar (abre o Google Maps)');
	await expect(directions.locator('svg')).toBeVisible();
	const look = (id: string) =>
		page.getByTestId(id).evaluate((el) => {
			const { backgroundColor, borderColor } = getComputedStyle(el, '::before');
			return [backgroundColor, borderColor, getComputedStyle(el).fontWeight];
		});
	expect(await look('directions')).toEqual(await look('share'));
});

test('visits that fail to load are tried again, then say so with a button', async ({ page }) => {
	await fakeApi(page);
	let asked = 0;
	let broken = true;
	await page.route('**/api/reviews?*', (route) => {
		asked++;
		return broken ? route.abort() : route.fallback();
	});
	await open(page);
	const retry = page.getByTestId('reviews-retry');
	await expect(retry).toBeVisible();
	expect(asked).toBe(2);
	await expect(page.getByTestId('tree-sheet')).toContainText('Não foi possível carregar as visitas.');
	expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(44);
	broken = false;
	await retry.click();
	await expect(page.getByTestId('no-reviews')).toBeVisible();
	await expect(retry).toHaveCount(0);
});

test('one lost request for the visits goes unnoticed', async ({ page }) => {
	await fakeApi(page);
	let asked = 0;
	await page.route('**/api/reviews?*', (route) => (asked++ ? route.fallback() : route.abort()));
	await open(page);
	await expect(page.getByTestId('no-reviews')).toBeVisible();
	await expect(page.getByTestId('reviews-retry')).toHaveCount(0);
});
