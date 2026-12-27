import { expect, test } from 'vitest';
import { treeFromQuery, treePath, withTree } from './tree-link.ts';

test('a tree link survives the trip there and back, in both languages', () => {
	expect(treePath('porto:812', 'pt')).toBe('/?arvore=porto:812');
	expect(treePath('porto:812', 'en')).toBe('/en?arvore=porto:812');
	for (const id of ['porto:812', '12ec11e7-1b72', 'a&b=c d'])
		expect(treeFromQuery(new URL(treePath(id, 'pt'), 'https://x.test').search)).toBe(id);
});

test('nothing usable in the address gives no tree', () => {
	for (const search of ['', '?arvore=', '?fruta=figo', `?arvore=${'x'.repeat(101)}`])
		expect(treeFromQuery(search)).toBeNull();
});

test('the address follows the open tree and keeps the rest', () => {
	expect(withTree('?fruta=figo&arvore=a', 'porto:1')).toBe('?fruta=figo&arvore=porto:1');
	expect(withTree('?arvore=a&epoca=0', null)).toBe('?epoca=0');
	expect(withTree('?arvore=a', null)).toBe('');
	expect(withTree('', 'a')).toBe('?arvore=a');
});
