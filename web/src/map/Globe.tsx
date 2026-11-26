import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

export interface GlobeProps {
  colors: Record<string, string>; // iso3 -> fill colour
  defaultColor: string;
  outline?: string | null; // iso3 drawn with a gold outline (the ruler)
  touched?: string[]; // countries affected by the latest turn (dashed outline)
  selected?: string | null;
  flyTo?: { lon: number; lat: number; zoom?: number } | null;
  onSelect?: (iso3: string | null) => void;
  tooltip?: (iso3: string, name: string) => string;
}

const STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {},
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#081221' } }],
};

export function Globe(p: GlobeProps) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const propsRef = useRef(p);
  propsRef.current = p;
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);

  useEffect(() => {
    const map = new maplibregl.Map({
      container: host.current!, style: STYLE, center: [15, 25], zoom: 1.5, minZoom: 0.8, maxZoom: 7,
      attributionControl: { compact: true, customAttribution: 'Borders: Natural Earth' }, renderWorldCopies: false, fadeDuration: 0,
    });
    mapRef.current = map;
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(host.current!);
    map.on('style.load', () => {
      try { map.setProjection({ type: 'globe' }); } catch { /* falls back to mercator */ }
      try {
        map.setSky({ 'sky-color': '#0b1c33', 'horizon-color': '#1a3a5c', 'fog-color': '#081221', 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.9, 5, 0.4, 7, 0] });
      } catch { /* cosmetic */ }
      map.addSource('countries', { type: 'geojson', data: '/countries.geojson', promoteId: 'iso3' });
      map.addLayer({ id: 'country-fill', type: 'fill', source: 'countries', paint: { 'fill-color': propsRef.current.defaultColor, 'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 1, 0.88] } });
      map.addLayer({ id: 'country-line', type: 'line', source: 'countries', paint: { 'line-color': '#0b1626', 'line-width': 0.6 } });
      map.addLayer({ id: 'country-touched', type: 'line', source: 'countries', filter: ['in', ['get', 'iso3'], ['literal', []]], paint: { 'line-color': '#ffd98a', 'line-width': 1.4, 'line-dasharray': [2, 1.5] } });
      map.addLayer({ id: 'country-selected', type: 'line', source: 'countries', filter: ['==', ['get', 'iso3'], ''], paint: { 'line-color': '#ffffff', 'line-width': 1.6 } });
      map.addLayer({ id: 'country-ruler', type: 'line', source: 'countries', filter: ['==', ['get', 'iso3'], ''], paint: { 'line-color': '#f2c14e', 'line-width': 2.2 } });
      setReady(true);
    });
    let hovered: string | null = null;
    map.on('mousemove', 'country-fill', (e) => {
      const f = e.features?.[0];
      if (!f) return;
      const iso = String(f.properties.iso3);
      if (hovered !== iso) {
        if (hovered) map.setFeatureState({ source: 'countries', id: hovered }, { hover: false });
        hovered = iso;
        map.setFeatureState({ source: 'countries', id: iso }, { hover: true });
      }
      map.getCanvas().style.cursor = 'pointer';
      const t = propsRef.current.tooltip?.(iso, String(f.properties.name)) ?? String(f.properties.name);
      setTip({ x: e.point.x, y: e.point.y, text: t });
    });
    map.on('mouseleave', 'country-fill', () => {
      if (hovered) map.setFeatureState({ source: 'countries', id: hovered }, { hover: false });
      hovered = null;
      map.getCanvas().style.cursor = '';
      setTip(null);
    });
    map.on('click', (e) => {
      const f = map.queryRenderedFeatures(e.point, { layers: ['country-fill'] })[0];
      propsRef.current.onSelect?.(f ? String(f.properties.iso3) : null);
    });
    return () => { ro.disconnect(); map.remove(); };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const entries = Object.entries(p.colors);
    const expr: unknown = entries.length ? ['match', ['get', 'iso3'], ...entries.flat(), p.defaultColor] : p.defaultColor;
    map.setPaintProperty('country-fill', 'fill-color', expr as never);
    map.setFilter('country-ruler', ['==', ['get', 'iso3'], p.outline ?? '']);
    map.setFilter('country-selected', ['==', ['get', 'iso3'], p.selected ?? '']);
    map.setFilter('country-touched', ['in', ['get', 'iso3'], ['literal', p.touched ?? []]]);
  }, [ready, p.colors, p.defaultColor, p.outline, p.selected, p.touched]);

  useEffect(() => {
    if (p.flyTo && mapRef.current) mapRef.current.flyTo({ center: [p.flyTo.lon, p.flyTo.lat], zoom: p.flyTo.zoom ?? 2.6, speed: 1.2, essential: true });
  }, [p.flyTo]);

  return (
    <div className="globe">
      <div ref={host} className="globe-canvas" />
      {tip && <div className="globe-tip" style={{ left: tip.x + 14, top: tip.y + 10 }}>{tip.text}</div>}
    </div>
  );
}
