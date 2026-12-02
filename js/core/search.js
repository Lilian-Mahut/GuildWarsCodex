import { getName, onLanguageChange, t } from './i18n.js';
import { isVisible } from './zoom-rules.js?v=zoom-one-markers';

const greenLabelCategories = new Set(['realm', 'region', 'zone', 'town', 'outpost']);

const normalize = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function initSearch(map, world, highlightPlaceLabel) {
    const menu = document.getElementById('map-search-menu');
    const toggle = document.getElementById('map-search-toggle');
    const compact = document.getElementById('map-search-compact');
    const form = document.getElementById('map-search');
    const input = form.elements.query;
    const results = document.getElementById('map-search-results');
    const status = document.getElementById('map-search-status');
    const places = world.realms.flatMap(realm =>
        Object.entries(realm.categories).flatMap(([category, definition]) =>
            (definition.items ?? [])
                .filter(item => item && Number.isFinite(item.x) && Number.isFinite(item.y))
                .map(item => ({ realm, category, item, rule: { ...world.layers[category], ...definition.rule } }))
        )
    );
    const resultPane = map.createPane('gw-search-result');
    resultPane.style.zIndex = '620';
    resultPane.style.pointerEvents = 'none';
    const resultMarker = L.marker([0, 0], {
        pane: 'gw-search-result',
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
            className: 'gw-search-result-marker',
            html: '<span class="gw-search-star" aria-hidden="true"></span>',
            iconSize: [24, 24],
            iconAnchor: [12, 12]
        })
    });
    let matches = [];

    function clearResults() {
        matches = [];
        results.replaceChildren();
        results.hidden = true;
        status.textContent = '';
    }

    function setExpanded(expanded, returnFocus = false) {
        toggle.setAttribute('aria-expanded', String(expanded));
        compact.setAttribute('aria-expanded', String(expanded));
        compact.hidden = expanded;
        form.hidden = !expanded;
        if (expanded) {
            input.focus();
        } else {
            clearResults();
            if (returnFocus) compact.focus();
        }
    }

    function locate({ item, rule, category }) {
        const zooms = Array.from({ length: world.maxZoom - world.minZoom + 1 },
            (_, index) => world.minZoom + index)
            .filter(zoom => isVisible(zoom, rule, item));
        const preferred = Math.max(map.getZoom(), 4);
        const zoom = zooms.reduce((best, candidate) =>
            Math.abs(candidate - preferred) < Math.abs(best - preferred) ? candidate : best,
        zooms[0] ?? preferred);
        const position = map.unproject([item.x, item.y], world.maxZoom);
        resultMarker.setLatLng(position).addTo(map);
        highlightPlaceLabel(greenLabelCategories.has(category) ? item : undefined);
        map.setView(position, zoom);
        setExpanded(false, true);
    }

    function render() {
        clearResults();
        const query = normalize(input.value);
        if (!query) return;
        const words = query.split(' ');
        matches = places.flatMap(place => {
            const name = getName(place.realm.id, place.item);
            const names = [name, place.item.name].map(normalize);
            if (!names.some(text => words.every(word => text.includes(word)))) return [];
            const rank = names.includes(query) ? 0 : names.some(text => text.startsWith(query)) ? 1 : 2;
            return [{ ...place, name, rank }];
        }).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)).slice(0, 8);

        if (!matches.length) {
            status.textContent = t('search.empty');
            return;
        }

        for (const match of matches) {
            const row = document.createElement('li');
            const button = document.createElement('button');
            const details = document.createElement('small');
            button.type = 'button';
            button.textContent = match.name;
            const realmName = getName(match.realm.id, { id: '_realm', name: match.realm.name });
            details.textContent = match.category === 'realm'
                ? t('category.realm') : realmName + ' · ' + t('category.' + match.category);
            button.append(details);
            button.addEventListener('click', () => locate(match));
            row.append(button);
            results.append(row);
        }
        results.hidden = false;
    }

    function translate() {
        input.placeholder = t('search.placeholder');
        for (const control of [input, toggle, compact]) {
            control.setAttribute('aria-label', input.placeholder);
        }
        if (form.contains(document.activeElement)) render();
    }

    input.addEventListener('input', render);
    input.addEventListener('focus', render);
    form.addEventListener('submit', event => {
        event.preventDefault();
        if (matches.length) locate(matches[0]);
    });
    toggle.addEventListener('click', () => setExpanded(form.hidden, !form.hidden));
    compact.addEventListener('click', () => setExpanded(true));
    menu.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || form.hidden) return;
        event.preventDefault();
        setExpanded(false, true);
    });
    document.addEventListener('click', () => {
        resultMarker.remove();
        highlightPlaceLabel();
    }, { capture: true });
    document.addEventListener('pointerdown', event => {
        if (!form.hidden && !menu.contains(event.target)) setExpanded(false);
    });
    onLanguageChange(translate);
    translate();
    menu.hidden = false;
}
