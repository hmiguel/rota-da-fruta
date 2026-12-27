import { API, expect, fakeApi, test, type Page, openProblems } from './fixtures.ts';

const NOW = new Date('2026-11-15T12:00:00Z');
const YESTERDAY = '2026-11-14T09:00:00+00:00';

test.beforeEach(async ({ page, context }) => {
	await context.clearPermissions(); // geolocation denied by default
	await page.clock.setFixedTime(NOW);
});

const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const count = async (page: Page) => parseInt((await page.getByTestId('visible-count').textContent())!);

const openTree = async (page: Page) => {
	await page.goto('/?e2e=1&fruta=azeitona');
	await expect(page.getByTestId('visible-count')).toHaveText(/^[1-9]\d* árvores/);
	await page.evaluate(() => (window as unknown as { __openFirstTree: () => void }).__openFirstTree());
	await expect(page.getByTestId('tree-sheet')).toBeVisible();
};
/** The tree `openTree` opens: the first olive in the data. */
async function firstOlive(page: Page): Promise<string> {
	const data = await (await page.request.get('/trees.json')).json();
	return data.trees.find((t: number[]) => t[1] === data.species.indexOf('olive'))[0];
}

/** The olive nearest to the middle of the map, so it is surely in view. */
async function centralOlive(page: Page): Promise<string> {
	const [lng, lat] = await page.evaluate(() =>
		(window as unknown as { __mapCenter: () => [number, number] }).__mapCenter()
	);
	const data = await (await page.request.get('/trees.json')).json();
	const olive = data.species.indexOf('olive');
	const far = (t: number[]) => Math.hypot(t[4] - lng, t[5] - lat);
	return data.trees.filter((t: number[]) => t[1] === olive).sort((a: number[], b: number[]) => far(a) - far(b))[0][0];
}

test.describe('approved reports', () => {
	test('a tree reported as not there stays on the map', async ({ page }) => {
		await page.goto('/?e2e=1&fruta=azeitona');
		await expect(page.getByTestId('visible-count')).toHaveText(/^[1-9]\d* árvores/);
		await page.waitForFunction(() => '__mapCenter' in window);
		const before = await count(page);
		const id = await centralOlive(page);
		await fakeApi(page, { rows: [{ type: 'gone', tree_id: id, created_at: YESTERDAY }] });
		await page.reload();
		await expect(page.getByTestId('visible-count')).toHaveText(`${before} árvores nesta zona`);
		await page.goto(`/?arvore=${id}`);
		await expect(page.getByTestId('warning')).toBeVisible();
	});

	for (const [name, answer] of [
		['down', (route: { abort: () => Promise<void> }) => route.abort()],
		['slow', () => {}]
	] as const) {
		test(`the map works with the database ${name}`, async ({ page }) => {
			const errors: string[] = [];
			page.on('pageerror', (e) => errors.push(e.message));
			await page.route(API, answer);
			await page.goto('/');
			await expect(page.getByTestId('visible-count')).toHaveText(/^[1-9]\d* árvores/);
			await expect(page.locator('.maplibregl-canvas')).toBeVisible();
			expect(errors).toEqual([]);
		});
	}

	test('reports are read again when coming back after an hour, not before', async ({ page }) => {
		const db = await fakeApi(page);
		await page.goto('/');
		await expect.poll(() => db.reads.length).toBe(1);
		await page.clock.setFixedTime(new Date(NOW.getTime() + 5 * 60_000));
		await comeBack(page);
		await page.waitForTimeout(300);
		expect(db.reads).toHaveLength(1);
		await page.clock.setFixedTime(new Date(NOW.getTime() + 61 * 60_000));
		await comeBack(page);
		await expect.poll(() => db.reads.length).toBe(2);
	});
});

test.describe('reporting on a tree', () => {
	for (const type of ['ripe', 'picked', 'gone', 'wrong_species', 'not_public']) {
		test(`sends ${type} about the open tree`, async ({ page }) => {
			const db = await fakeApi(page);
			await openTree(page);
			await openProblems(page);
			await page.getByTestId(`report-${type}`).click();
			await page.getByTestId('send-note').fill('Ao pé do muro');
			await page.getByTestId('send-submit').click();
			await expect(page.getByTestId('send-result')).toContainText('Obrigado pela ajuda!');
			await expect(page.getByTestId('send-result')).toBeFocused();
			expect(db.sent).toEqual([
				{ type, tree_id: await firstOlive(page), species: 'olive', note: 'Ao pé do muro', lang: 'pt' }
			]);
		});
	}

	test('the note is optional', async ({ page }) => {
		const db = await fakeApi(page);
		await openTree(page);
		await page.getByTestId('report-ripe').click();
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toContainText('Obrigado');
		expect(db.sent[0]).not.toHaveProperty('note');
	});

	for (const [name, answer, message] of [
		['sender limit', { status: 429, body: { error: 'sender_limit' } }, 'Hoje já recebemos muito desta ligação'],
		['daily limit', { status: 429, body: { error: 'daily_limit' } }, 'Hoje já não podemos receber mais'],
		['backlog limit', { status: 429, body: { error: 'backlog_limit' } }, 'De momento não podemos receber mais'],
		['refused bot check', { status: 403, body: { error: 'bot_check' } }, 'Não conseguimos confirmar'],
		['server error', { status: 500 }, 'Não foi possível enviar'],
		['offline', { status: 0 }, 'Está sem ligação']
	] as const) {
		test(`${name}: says why, keeps the text, and can send again`, async ({ page, context }) => {
			const db = await fakeApi(page, { post: { ...answer } });
			await openTree(page);
			await openProblems(page);
			await page.getByTestId('report-gone').click();
			await page.getByTestId('send-note').fill('Foi cortada');
			await context.setOffline(name === 'offline');
			await page.getByTestId('send-submit').click();
			await expect(page.getByTestId('send-result')).toContainText(message);
			await expect(page.getByTestId('send-note')).toHaveValue('Foi cortada');
			await context.setOffline(false);
			db.post = { status: 201 };
			await page.getByTestId('send-submit').click();
			await expect(page.getByTestId('send-result')).toContainText('Obrigado');
			expect(db.sent.at(-1)).toMatchObject({ type: 'gone', note: 'Foi cortada' });
			expect(db.tokens).toEqual(['token-1', 'token-2']); // each one works once
		});
	}

	test('a double tap sends once', async ({ page }) => {
		const db = await fakeApi(page, { post: { status: 201, delay: 400 } });
		await openTree(page);
		await page.getByTestId('report-ripe').click();
		await page.getByTestId('send-submit').dblclick();
		await expect(page.getByTestId('send-result')).toContainText('Obrigado');
		expect(db.sent).toHaveLength(1);
	});

	test('choosing another tree drops the draft', async ({ page }) => {
		await page.setViewportSize({ width: 1200, height: 800 }); // room for the list beside the sheet
		const db = await fakeApi(page);
		await openTree(page);
		await openProblems(page);
		await page.getByTestId('report-gone').click();
		await page.getByTestId('send-note').fill('Sobre a primeira');
		await page.getByTestId('nearby-toggle').click();
		await page.getByTestId('nearby-row').first().click();
		await expect(page.getByTestId('send-form')).toHaveCount(0);
		await page.getByTestId('report-ripe').click();
		await expect(page.getByTestId('send-note')).toHaveValue('');
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toContainText('Obrigado');
		expect(db.sent).toHaveLength(1);
		expect(db.sent[0].tree_id).not.toBe(await firstOlive(page));
	});

	const swipeDown = (page: Page) =>
		page.getByTestId('tree-sheet').evaluate((el) => {
			const at = (clientY: number) => [new Touch({ identifier: 1, target: el, clientX: 50, clientY })];
			const touch = (type: string, y: number) =>
				el.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: at(y), changedTouches: at(y) }));
			touch('touchstart', 300);
			touch('touchend', 500);
		});

	test('scrolling back up inside the sheet does not close it', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 600 });
		await openTree(page);
		const sheet = page.getByTestId('tree-sheet');
		await sheet.evaluate((el) => el.scrollTo(0, 100));
		expect(await sheet.evaluate((el) => el.scrollTop)).toBe(100);
		await swipeDown(page);
		await page.waitForTimeout(200);
		await expect(sheet).toBeVisible();
	});

	test('Escape goes back one step and a swipe down keeps the draft', async ({ page }) => {
		await openTree(page);
		const sheet = page.getByTestId('tree-sheet');
		await page.getByTestId('report-picked').click();
		await page.getByTestId('send-note').fill('Rascunho');
		await swipeDown(page);
		await expect(page.getByTestId('send-note')).toHaveValue('Rascunho');
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('send-form')).toHaveCount(0);
		await expect(page.getByTestId('report-picked')).toBeFocused();
		await sheet.evaluate((el) => el.scrollTo(0, 0));
		await swipeDown(page);
		await expect(sheet).toHaveCount(0);
		await openTree(page);
		await page.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
	});
});

test.describe('reviews', () => {
	const review = (tree_id: string, id: string, extra = {}) => ({
		type: 'tree_review',
		tree_id,
		id,
		rating: 4,
		note: null as string | null,
		created_at: '2026-11-10T09:00:00+00:00',
		...extra
	});

	/** Taps the nth star, near its left edge: where on the star doesn't matter. */
	const tapStar = async (page: Page, id: string, n: number) => {
		if (id === 'rate-stars') {
			// Scrolling there makes the card grow; people tap once it has stopped.
			await page.getByTestId(id).scrollIntoViewIfNeeded();
			await page.waitForTimeout(350);
		}
		const { width, height } = (await page.getByTestId(id).boundingBox())!;
		await page.getByTestId(id).click({ position: { x: ((n - 0.8) / 5) * width, y: height / 2 } });
	};

	test('a tap on a star starts a review, a second one makes it a half', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 640 });
		const db = await fakeApi(page);
		await openTree(page);
		await page.getByTestId('rate').scrollIntoViewIfNeeded();
		await expect(page.getByTestId('rate')).toBeInViewport({ ratio: 1 });
		await page.waitForTimeout(300); // the card is growing
		const place = (await page.getByTestId('rate-stars').boundingBox())!;
		await tapStar(page, 'rate-stars', 4);
		await expect(page.getByTestId('rating')).toHaveValue('4');
		// The stars stay under the finger, so the next tap lands on the same one.
		const now = (await page.getByTestId('rating-stars').boundingBox())!;
		expect(Math.abs(now.x - place.x)).toBeLessThanOrEqual(4);
		expect(Math.abs(now.y - place.y)).toBeLessThanOrEqual(4);
		await tapStar(page, 'rating-stars', 4);
		await expect(page.getByTestId('rating')).toHaveValue('3.5');
		await expect(page.getByTestId('rating')).toHaveAttribute('aria-valuetext', '3,5 em 5');
		await page.getByTestId('send-note').fill('Ramos baixos');
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toContainText('Obrigado');
		expect(db.sent).toEqual([
			{
				type: 'tree_review',
				tree_id: await firstOlive(page),
				species: 'olive',
				rating: 3.5,
				note: 'Ramos baixos',
				lang: 'pt'
			}
		]);
	});

	test('taps on a star go full, half, none; another star starts full', async ({ page }) => {
		await openTree(page);
		await tapStar(page, 'rate-stars', 5);
		const rating = page.getByTestId('rating');
		for (let n = 1; n <= 5; n++) {
			for (const value of [n, n - 0.5, 0, n]) {
				await tapStar(page, 'rating-stars', n);
				await expect(rating).toHaveValue(String(value));
			}
		}
		await tapStar(page, 'rating-stars', 5);
		await expect(rating).toHaveValue('4.5');
		await tapStar(page, 'rating-stars', 2);
		await expect(rating).toHaveValue('2');
	});

	test('sliding goes by whole stars, and is not a tap', async ({ page }) => {
		await openTree(page);
		await tapStar(page, 'rate-stars', 1);
		const rating = page.getByTestId('rating');
		const box = (await page.getByTestId('rating-stars').boundingBox())!;
		const y = box.y + box.height / 2;
		const star = (n: number) => box.x + ((n - 0.5) / 5) * box.width;
		await page.mouse.move(star(1), y);
		await page.mouse.down();
		await page.mouse.move(star(3), y);
		await expect(rating).toHaveValue('3');
		await page.mouse.move(box.x + box.width + 40, y);
		await expect(rating).toHaveValue('5');
		await page.mouse.move(star(1), y);
		await page.mouse.up();
		await expect(rating).toHaveValue('1');
		await page.mouse.move(star(4), y);
		await expect(rating).toHaveValue('1');
	});

	test('with the keyboard: Enter opens it unrated, arrows go by halves, a rating is needed', async ({ page }) => {
		const db = await fakeApi(page);
		await openTree(page);
		await page.getByTestId('rate').focus();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('rating')).toHaveAttribute('aria-valuetext', 'Sem nota');
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toHaveText('Escolha uma opção primeiro.');
		await expect(page.getByTestId('rating')).toBeFocused();
		expect(db.sent).toEqual([]);
		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('ArrowRight');
		await expect(page.getByTestId('rating')).toHaveValue('1.5');
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('rate')).toBeFocused();
	});

	test('shows approved reviews, newest first, as plain text', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 760 });
		const id = await firstOlive(page);
		const html = '<img src=x onerror="document.title=1">';
		await fakeApi(page, {
			rows: [
				review(id, '1', { rating: 2, note: html, created_at: '2026-10-02T09:00:00+00:00' }),
				review(id, '2', { rating: 4.5, note: 'a'.repeat(500) }),
				review('porto:other', '3', { note: 'Outra árvore' })
			]
		});
		await openTree(page);
		const items = page.getByTestId('reviews').getByRole('listitem');
		await expect(items).toHaveCount(2);
		await expect(items.first().getByRole('img', { name: '4,5 em 5' })).toBeVisible();
		await expect(items.first()).toContainText('5d');
		await expect(items.last()).toContainText(html);
		await expect(page.getByTestId('reviews').locator('img')).toHaveCount(0);
		const sheet = page.getByTestId('tree-sheet');
		expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
	});

	test('stars count straight away, and one just sent shows on coming back', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 640 });
		const id = await firstOlive(page);
		const db = await fakeApi(page, {
			rows: [review(id, '1', { rating: 4.5 }), review(id, '2', { rating: 4, note: 'Por aprovar', waiting: true })]
		});
		await openTree(page);
		const average = page.getByTestId('average');
		await expect(average).toHaveText('4,3 (2 notas)');
		await expect(average).toBeInViewport({ ratio: 1 });
		await expect(page.getByTestId('tree-sheet')).not.toContainText('Por aprovar');
		await expect(page.getByTestId('reviews')).toHaveCount(0); // stars alone only count in the average
		await tapStar(page, 'rate-stars', 1);
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toContainText('Obrigado');
		db.rows.push(review(id, '3', { rating: 1 }));
		await page.getByTestId('send-back').click();
		await expect(average).toHaveText('3,2 (3 notas)');
	});

	test('one rating is not plural, and another tree does not keep it', async ({ page }) => {
		await page.setViewportSize({ width: 1200, height: 800 });
		await fakeApi(page, { rows: [review(await firstOlive(page), '1', { rating: 3 })] });
		await openTree(page);
		await expect(page.getByTestId('average')).toHaveText('3 (1 nota)');
		await page.getByTestId('nearby-toggle').click();
		await page.getByTestId('nearby-row').first().click();
		await expect(page.getByTestId('average')).toHaveCount(0);
	});

	test('says when this tree was already rated today', async ({ page }) => {
		await fakeApi(page, { post: { status: 409, body: { error: 'already_rated' } } });
		await openTree(page);
		await tapStar(page, 'rate-stars', 4);
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toHaveText(
			'Hoje já recebemos uma nota para esta árvore desta ligação. Pode dar outra amanhã.'
		);
	});

	test('says nothing when there are none or they fail to load', async ({ page }) => {
		const db = await fakeApi(page);
		await openTree(page);
		await expect.poll(() => db.reads.filter((path) => path === '/api/reviews').length).toBe(1);
		await expect(page.getByTestId('reviews')).toHaveCount(0);
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		await page.route(API, (route) => route.abort());
		await openTree(page);
		await page.waitForTimeout(300);
		await expect(page.getByTestId('reviews')).toHaveCount(0);
		await expect(page.getByTestId('average')).toHaveCount(0);
		expect(errors).toEqual([]);
	});

	test('a late answer does not show on another tree', async ({ page }) => {
		await page.setViewportSize({ width: 1200, height: 800 });
		const id = await firstOlive(page);
		await fakeApi(page, { rows: [review(id, '1', { note: 'Da primeira' })] });
		let answer = () => {};
		const held = new Promise<void>((r) => (answer = r));
		let answered = false;
		await page.route(
			(url) => url.pathname === '/api/reviews' && url.searchParams.get('tree_id') === id,
			async (route) => {
				await held;
				answered = true;
				await route.fallback();
			}
		);
		await openTree(page);
		await page.getByTestId('nearby-toggle').click();
		await page.getByTestId('nearby-row').first().click();
		answer();
		await expect.poll(() => answered).toBe(true);
		await page.waitForTimeout(300);
		await expect(page.getByTestId('tree-sheet')).toBeVisible();
		await expect(page.getByTestId('tree-sheet')).not.toContainText('Da primeira');
	});
});

test.describe('feedback from the menu', () => {
	const openForm = async (page: Page) => {
		await page.goto('/');
		await page.getByTestId('menu-open').click();
		await page.getByTestId('feedback').click();
		await expect(page.getByTestId('panel-back')).toBeFocused();
	};

	test('sends what kind it is and the message', async ({ page }) => {
		const db = await fakeApi(page);
		await openForm(page);
		await page.getByTestId('feedback-problem').check();
		await page.getByTestId('send-note').fill('O mapa não abre');
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toHaveText('Obrigado. Lemos tudo.');
		expect(db.sent).toEqual([{ type: 'problem', note: 'O mapa não abre', lang: 'pt' }]);
	});

	test('needs to know what it is about', async ({ page }) => {
		const db = await fakeApi(page);
		await openForm(page);
		await page.getByTestId('send-note').fill('Olá');
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toHaveText('Escolha uma opção primeiro.');
		await expect(page.getByTestId('feedback-idea')).toBeFocused();
		expect(db.sent).toEqual([]);
	});

	test('needs a message', async ({ page }) => {
		const db = await fakeApi(page);
		await openForm(page);
		await page.getByTestId('feedback-idea').check();
		await page.getByTestId('send-note').fill('  \n ');
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toHaveText('Escreva uma mensagem primeiro.');
		await expect(page.getByTestId('send-note')).toBeFocused();
		expect(db.sent).toEqual([]);
	});

	test('offers email too', async ({ page }) => {
		await openForm(page);
		await expect(page.getByTestId('feedback-email')).toHaveAttribute('href', /^mailto:ola@rotadafruta\.org\?subject=/);
	});

	test('keyboard stays inside, Escape and swipes do not lose the menu', async ({ page }) => {
		await openForm(page);
		const menu = page.getByTestId('menu');
		await page.getByTestId('send-note').fill('Rascunho');
		for (let i = 0; i < 8; i++) {
			await page.keyboard.press('Tab');
			expect(await menu.evaluate((d) => d.contains(document.activeElement))).toBe(true);
		}
		await menu.evaluate((el) => {
			const at = (clientX: number) => [new Touch({ identifier: 1, target: el, clientX, clientY: 50 })];
			const touch = (type: string, x: number) =>
				el.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: at(x), changedTouches: at(x) }));
			touch('touchstart', 300);
			touch('touchend', 100);
		});
		await page.waitForTimeout(300);
		await expect(page.getByTestId('send-note')).toHaveValue('Rascunho');
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('send-form')).toHaveCount(0);
		await expect(page.getByTestId('feedback')).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
	});

	test('About explains what is kept', async ({ page }) => {
		await page.goto('/en');
		await page.getByTestId('menu-open').click();
		await page.getByTestId('about-open').click();
		await expect(page.getByTestId('about')).toContainText("You don't need an account.");
		await expect(page.getByTestId('about')).toContainText('email ola@rotadafruta.org.');
	});
});

test.describe('nothing gets lost', () => {
	test('the email link in the menu keeps the message', async ({ page }) => {
		await fakeApi(page, { post: { status: 429, body: { error: 'daily_limit' } } });
		await page.goto('/');
		await page.getByTestId('menu-open').click();
		await page.getByTestId('feedback').click();
		await page.getByTestId('feedback-idea').check();
		await page.getByTestId('send-note').fill('Uma ideia longa');
		await page.getByTestId('send-submit').click();
		await page.getByTestId('send-result').getByRole('link').click();
		await page.getByTestId('feedback-email').click();
		await page.waitForTimeout(300);
		await expect(page.getByTestId('send-note')).toHaveValue('Uma ideia longa');
	});

	test('going back waits until a report is sent or refused', async ({ page }) => {
		await fakeApi(page, { post: { status: 500, delay: 2500 } });
		await openTree(page);
		await openProblems(page);
		await page.getByTestId('report-gone').click();
		await page.getByTestId('send-note').fill('Foi cortada');
		await page.getByTestId('send-submit').click();
		await page.getByTestId('send-back').click();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('send-result')).toContainText('Não foi possível enviar');
		await expect(page.getByTestId('send-note')).toHaveValue('Foi cortada');
		await page.getByTestId('send-back').click();
		await expect(page.getByTestId('send-form')).toHaveCount(0);
	});

	test('going back in the menu waits too', async ({ page }) => {
		await fakeApi(page, { post: { status: 500, delay: 2500 } });
		await page.goto('/');
		await page.getByTestId('menu-open').click();
		await page.getByTestId('feedback').click();
		await page.getByTestId('feedback-idea').check();
		await page.getByTestId('send-note').fill('Uma ideia');
		await page.getByTestId('send-submit').click();
		await page.getByTestId('panel-back').click();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('send-result')).toContainText('Não foi possível enviar');
		await expect(page.getByTestId('send-note')).toHaveValue('Uma ideia');
	});

	test('Escape closes the nearby list first, not the draft with it', async ({ page }) => {
		await page.setViewportSize({ width: 1200, height: 800 });
		await openTree(page);
		await openProblems(page);
		await page.getByTestId('report-gone').click();
		await page.getByTestId('send-note').fill('Rascunho');
		await page.getByTestId('nearby-toggle').click();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('nearby-toggle')).toHaveAttribute('aria-expanded', 'false');
		await expect(page.getByTestId('send-note')).toHaveValue('Rascunho');
	});
});

test('coming back does not redraw the map when the database is down', async ({ page }) => {
	// Every redraw hands the trees to the map's worker.
	await page.addInitScript(() => {
		const w = window as unknown as { __toWorker: number };
		w.__toWorker = 0;
		const post = Worker.prototype.postMessage;
		Worker.prototype.postMessage = function (...args: unknown[]) {
			w.__toWorker++;
			return (post as (...a: unknown[]) => void).apply(this, args);
		};
	});
	let asked = 0;
	await page.route(API, (route) => (asked++, route.abort()));
	await page.goto('/');
	await expect(page.getByTestId('visible-count')).toHaveText(/^[1-9]\d* árvores/);
	const messages = () => page.evaluate(() => (window as unknown as { __toWorker: number }).__toWorker);
	// Wait for the map to settle.
	let last = -1;
	await expect
		.poll(
			async () => {
				const n = await messages();
				const settled = n === last && n > 0;
				last = n;
				return settled;
			},
			{ intervals: [700] }
		)
		.toBe(true);
	const before = asked;
	await comeBack(page);
	await expect.poll(() => asked).toBeGreaterThan(before); // it does try again
	await page.waitForTimeout(500);
	expect(await messages()).toBe(last);
});

test('a refreshed report shows on the map, and stops counting after 14 days', async ({ page }) => {
	const db = await fakeApi(page);
	await openTree(page);
	const sheet = page.getByTestId('tree-sheet');
	await expect(sheet).toContainText('Na época');
	const later = new Date(NOW.getTime() + 61 * 60_000);
	db.rows = [
		{ type: 'picked', tree_id: await firstOlive(page), created_at: new Date(later.getTime() - 60_000).toISOString() }
	];
	await page.clock.setFixedTime(later);
	await comeBack(page);
	await expect(sheet).toContainText('Já colhida');
	await page.route(API, (route) => route.abort());
	await page.clock.setFixedTime(new Date(later.getTime() + 15 * 86_400_000)); // November 30
	await comeBack(page);
	await expect(sheet).toContainText('Na época');
});

test.describe('it is another fruit', () => {
	const open = async (page: Page) => {
		await openTree(page);
		await openProblems(page);
		await page.getByTestId('report-wrong_species').click();
	};

	test('search the list and pick the right one', async ({ page }) => {
		const db = await fakeApi(page);
		await open(page);
		const fruits = page.getByTestId('fruit-list').getByRole('radio');
		expect(await fruits.count()).toBeGreaterThan(20);
		// Not the fruit the map shows.
		await expect(page.getByTestId('fruit-olive')).toHaveCount(0);
		await page.getByTestId('fruit-search').fill('nespera');
		await expect(page.getByTestId('fruit-fig')).toHaveCount(0);
		await page.getByTestId('fruit-search').press('Enter'); // must not send the form
		await page.getByTestId('fruit-loquat').check();
		// Still there, and chosen, when the search changes.
		await page.getByTestId('fruit-search').fill('figo');
		await expect(page.getByTestId('fruit-loquat')).toBeChecked();
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toContainText('Obrigado');
		expect(db.sent).toEqual([
			{
				type: 'wrong_species',
				tree_id: await firstOlive(page),
				species: 'olive',
				actual_species: 'loquat',
				lang: 'pt'
			}
		]);
	});

	test('can be sent without knowing which', async ({ page }) => {
		const db = await fakeApi(page);
		await open(page);
		await expect(page.getByTestId('fruit-unknown')).toBeChecked();
		await page.getByTestId('fruit-search').fill('xyz');
		await expect(page.getByTestId('fruit-list')).toContainText('Não está na lista.');
		await page.getByTestId('send-note').fill('Parece um lodão');
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toContainText('Obrigado');
		expect(db.sent[0]).toMatchObject({ type: 'wrong_species', note: 'Parece um lodão' });
		expect(db.sent[0]).not.toHaveProperty('actual_species');
	});
});

test.describe('the bot check', () => {
	const bot = (page: Page, how: string) => page.addInitScript((h) => Object.assign(window, { __bot: h }), how);

	test('loads only when a form opens', async ({ page }) => {
		const asked: string[] = [];
		page.on('request', (r) => {
			if (r.url().includes('challenges.cloudflare.com')) asked.push(r.url());
		});
		await openTree(page);
		await page.waitForTimeout(300);
		expect(asked).toEqual([]);
		await page.getByTestId('report-ripe').click();
		await expect.poll(() => asked).toEqual(['https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit']);
		await page.getByTestId('send-back').click();
		await openProblems(page);
		await page.getByTestId('report-gone').click();
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toContainText('Obrigado');
		expect(asked).toHaveLength(1);
	});

	test('asks for the box, keeps the text, and sends after the tick', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 640 });
		await bot(page, 'box');
		const db = await fakeApi(page);
		await openTree(page);
		await openProblems(page);
		await page.getByTestId('report-gone').click();
		await page.getByTestId('send-note').fill('Foi cortada');
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toHaveText(
			'Marque a caixa para confirmar que é uma pessoa e envie de novo.'
		);
		expect(db.sent).toEqual([]);
		const sheet = page.getByTestId('tree-sheet');
		expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
		await page.getByTestId('bot-box').click();
		await expect(page.getByTestId('send-note')).toHaveValue('Foi cortada');
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toContainText('Obrigado');
		expect(db.sent).toHaveLength(1);
	});

	test('refused: sends nothing, says so, and the next try can pass', async ({ page }) => {
		await bot(page, 'refuse');
		const db = await fakeApi(page);
		await openTree(page);
		await openProblems(page);
		await page.getByTestId('report-gone').click();
		await page.getByTestId('send-note').fill('Foi cortada');
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toContainText('Não conseguimos confirmar que é uma pessoa');
		await expect(page.getByTestId('send-note')).toHaveValue('Foi cortada');
		expect(db.sent).toEqual([]);
		await page.evaluate(() => Object.assign(window, { __bot: '' }));
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toContainText('Obrigado');
	});

	test('blocked by the browser: says so, and the next try loads it again', async ({ page }) => {
		const db = await fakeApi(page);
		let block = true;
		await page.route('https://challenges.cloudflare.com/**', (route) => (block ? route.abort() : route.fallback()));
		await openTree(page);
		await openProblems(page);
		await page.getByTestId('report-gone').click();
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toContainText('Não conseguimos confirmar que é uma pessoa');
		block = false;
		await page.getByTestId('send-submit').click();
		await expect(page.getByTestId('send-result')).toContainText('Obrigado');
		expect(db.sent).toHaveLength(1);
	});
});

test('the installed app never answers for the API', async ({ page, context }) => {
	await page.goto('/');
	await page.waitForFunction(() => navigator.serviceWorker.controller);
	await context.route(API, (route) => route.abort());
	const answer = await page.evaluate(() =>
		fetch('/api/reviews?tree_id=a').then(
			(r) => r.headers.get('content-type'),
			() => 'failed'
		)
	);
	expect(answer).toBe('failed');
});
