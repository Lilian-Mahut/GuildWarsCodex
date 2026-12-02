import '../../vendor/polygon-clipping/polygon-clipping.js';
import { fetchJson } from './http.js';
import { getName, onLanguageChange, t } from './i18n.js';

export const contourTypes = {
    region: { zoom: 1, color: '#ffffff', label: 'contours.regions' },
    zone: { zooms: [2, 3, 4], color: '#ffffff', label: 'contours.zones' },
    mission: { zooms: [2, 3, 4], color: '#ffffff', label: 'contours.missions', pane: 'gw-mission-contours' }
};

export const contourKey = ({ realm, category, id }) => JSON.stringify([realm, category, id]);
export function zoneRegionId(world, { realm, category, id }) {
    return category === 'zone' ? world.regionAssignments?.[realm]?.[id] : undefined;
}

export function contourColorRegionId(world, contour) {
    if (contour.category !== 'mission') return zoneRegionId(world, contour);
    const realm = world.realms.find(item => item.id === contour.realm);
    if (realm?.missionsWithRegionColor?.includes(contour.id)) {
        return world.regionAssignments?.[contour.realm]?.[contour.id];
    }
}

export function contourColor(world, contoursByKey, contour) {
    const regionId = contourColorRegionId(world, contour);
    if (regionId) {
        const regionKey = contourKey({ realm: contour.realm, category: 'region', id: regionId });
        return contoursByKey.get(regionKey)?.color ?? contourTypes.region.color;
    }
    return contour.color ?? contourTypes[contour.category].color;
}

export const loadContours = () => fetchJson('data/contours.json');

export function regionContourGeometry(world, contours, place, manualPoints) {
    if (place.category !== 'region') return null;
    const realm = world.realms.find(item => item.id === place.realm);
    const zoneIds = realm?.regionContourZones?.[place.id];
    if (!zoneIds && !manualPoints) return null;

    const assignments = world.regionAssignments?.[place.realm];
    const rings = [];
    for (const contour of contours) {
        if (contour.realm !== place.realm) continue;
        const isZone = contour.category === 'zone'
            && (zoneIds?.includes(contour.id) || assignments?.[contour.id] === place.id);
        const isMission = contour.category === 'mission' && assignments?.[contour.id] === place.id;
        if (isZone || isMission) rings.push([contour.points]);
    }
    if (!zoneIds) {
        if (!rings.length) return null;
        rings.unshift([manualPoints]);
    }
    return rings.length ? globalThis.polygonClipping.union(...rings) : [];
}

export function addContourLayers(map, world, contours, { control, revealOnHover = false } = {}) {
    const pane = map.createPane('gw-contours');
    pane.style.zIndex = '390';
    map.createPane('gw-mission-contours').style.zIndex = '391';
    const layers = {};
    control ??= L.control.layers({}, {}, { position: 'topright' }).addTo(map);
    const active = {};
    const tooltipNames = new Map();
    const namedPlaces = new Map();
    for (const realm of world.realms) {
        for (const category of ['zone', 'mission']) {
            for (const item of realm.categories[category]?.items ?? []) {
                namedPlaces.set(contourKey({ realm: realm.id, category, id: item.id }), item);
            }
        }
    }

    for (const [category, style] of Object.entries(contourTypes)) {
        active[category] = L.layerGroup();
        layers[category] = L.layerGroup();
        control.addOverlay(active[category], t(style.label));
        if (revealOnHover || category === 'mission') active[category].addTo(map);
    }

    function updateZoom() {
        for (const [category, style] of Object.entries(contourTypes)) {
            const group = active[category];
            const layer = layers[category];
            const zoom = map.getZoom();
            const visibleAtZoom = style.zooms?.includes(zoom) ?? zoom === style.zoom;
            if (visibleAtZoom) group.addLayer(layer);
            else group.removeLayer(layer);
        }
    }

    function setContours(items) {
        Object.values(layers).forEach(layer => layer.clearLayers());
        tooltipNames.clear();
        const contoursByKey = new Map(items.map(contour => [contourKey(contour), contour]));
        for (const contour of items) {
            const style = contourTypes[contour.category];
            if (!style) continue;
            const hoverOnly = revealOnHover || contour.category === 'mission';
            const resting = { weight: 1.5, opacity: hoverOnly ? 0 : 1, fillOpacity: hoverOnly ? 0 : 0.10 };
            const highlighted = { weight: 3, opacity: 1, fillOpacity: 0.20 };
            const unproject = point => map.unproject(point, world.maxZoom);
            const regionGeometry = regionContourGeometry(world, items, contour, contour.points);
            const geometry = regionGeometry === null
                ? contour.points.map(unproject)
                : regionGeometry.map(polygon => polygon.map(ring => ring.map(unproject)));
            if (!geometry.length) continue;
            const polygon = L.polygon(geometry, {
                pane: style.pane ?? 'gw-contours', color: contourColor(world, contoursByKey, contour), ...resting
            });
            const item = namedPlaces.get(contourKey(contour));
            if (item) {
                const name = document.createElement('span');
                const updateName = () => { name.textContent = getName(contour.realm, item); };
                updateName();
                tooltipNames.set(name, updateName);
                polygon.bindTooltip(name, {
                    sticky: true, offset: [12, 0],
                    className: 'gw-map-tooltip'
                });
            }

            const zoneBorders = L.layerGroup();
            if (contour.category === 'region') {
                const configuredZones = world.realms.find(realm => realm.id === contour.realm)?.regionContourZones?.[contour.id];
                for (const zone of items) {
                    if (zone.realm !== contour.realm || zone.category !== 'zone') continue;
                    if (zoneRegionId(world, zone) !== contour.id && !configuredZones?.includes(zone.id)) continue;
                    L.polygon(zone.points.map(unproject), {
                        pane: 'gw-contours', color: contourColor(world, contoursByKey, contour),
                        weight: 1, fill: false, interactive: false
                    }).addTo(zoneBorders);
                }
            }
            const highlight = () => {
                polygon.setStyle(highlighted);
                if (contour.category === 'region') zoneBorders.addTo(map);
            };
            polygon.on('mouseover', highlight);
            polygon.on('mouseout remove', () => {
                polygon.setStyle(resting);
                zoneBorders.remove();
            });
            if (revealOnHover && contour.category === 'region') polygon.on('click', highlight);
            polygon.addTo(layers[contour.category]);
        }
    }

    onLanguageChange(() => {
        for (const updateName of tooltipNames.values()) updateName();
        for (const [category, style] of Object.entries(contourTypes)) {
            control.removeLayer(active[category]);
            control.addOverlay(active[category], t(style.label));
        }
    });
    map.on('zoomend', updateZoom);
    setContours(contours);
    updateZoom();
    return {
        setContours,
        show(category) { active[category].addTo(map); }
    };
}
