import { loadWorld } from './core/loader.js?v=region-missions';
import { initI18n, onLanguageChange, t } from './core/i18n.js';
import { initMap } from './core/map.js?v=quiet-console';
import { addMarkers } from './core/markers.js?v=highlight-map-name';
import { addContourLayers, loadContours } from './core/contours.js?v=nolani-region-color';
import { addLanguageControl } from './core/language-control.js';
import { initSearch } from './core/search.js?v=highlight-map-name';

try {
    const world = await loadWorld();

    // La langue est choisie AVANT la création des marqueurs (noms traduits dès l'affichage)
    await initI18n(world.realms.map((r) => r.id));

    const map = initMap(world);
    const control = L.control.layers({}, {}, { position: 'topright' }).addTo(map);
    const highlightPlaceLabel = addMarkers(map, world, control);
    loadContours().then(contours => addContourLayers(map, world, contours, { control, revealOnHover: true })).catch(console.error);
    addLanguageControl(map);
    initSearch(map, world, highlightPlaceLabel);
    const updateTitle = () => { document.title = t('app.title'); };
    updateTitle();
    onLanguageChange(updateTitle);
} catch (err) {
    console.error(err);
}
