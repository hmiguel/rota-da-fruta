import { DEFAULT_FILTERS, toggleSpecies, type Filters } from './filters.ts';
import type { BBox } from './geo.ts';

export const app = $state({
	filters: { ...DEFAULT_FILTERS } as Filters,
	/** Fruits switched off in settings, on this device. */
	hidden: [] as string[],
	selectedTreeId: null as string | null,
	menuOpen: false,
	/** The menu screen to open on, when something other than the menu button opens it. */
	menuAt: null as 'etiquette' | null,
	/** The first-visit explanation of the site and the map. */
	welcomeOpen: false,
	searchOpen: false,
	nearbyOpen: false,
	/** Where the map should go next (a tree picked from a list), or null. */
	focus: null as [number, number] | null,
	/** An area the map should frame next (a place picked in the search), or null. */
	view: null as BBox | null
});

/** The dialog on top takes Escape first. */
export const topLayer = () =>
	app.welcomeOpen ? 'welcome' : app.menuOpen ? 'menu' : app.searchOpen ? 'search' : app.nearbyOpen ? 'nearby' : null;

/** What the map shows: the filters, without the fruits switched off in settings. */
export const shown = (): Filters => ({ ...app.filters, hidden: app.hidden });

/**
 * Adds or removes a fruit. Choosing one that isn't in season turns the season switch off,
 * otherwise the map would show nothing for the fruit just picked.
 */
export function chooseFruit(id: string, pickableNow: boolean): void {
	const adding = !app.filters.species.includes(id);
	app.filters = {
		species: toggleSpecies(app.filters.species, id),
		onlyPickable: app.filters.onlyPickable && (!adding || pickableNow)
	};
	app.selectedTreeId = null;
}
