// Builds the country data snapshot that grounds every simulation.
//   data/countries.json        indicators per ISO3 with source, year and fetch date
//   web/public/countries.geojson  simplified borders for the globe
// Sources (all keyless): World Bank WDI + WGI, IMF World Economic Outlook DataMapper, Natural Earth 50m.
// Run: npm run data
import { writeFileSync, mkdirSync } from 'node:fs';

const UA = { 'User-Agent': 'statecraft/0.1 (personal simulation; data snapshot)' };
const NE_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson';

async function getJson(url: string, tries = 3): Promise<any> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
      return await r.json();
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
    }
  }
}

export interface Datum { value: number; year: string; source: string }

const WB: Record<string, { id: string; source?: number; label: string }> = {
  population: { id: 'SP.POP.TOTL', label: 'Population' },
  gdpUsdWB: { id: 'NY.GDP.MKTP.CD', label: 'GDP (current US$)' },
  gdpPcPpp: { id: 'NY.GDP.PCAP.PP.CD', label: 'GDP per capita, PPP (current intl $)' },
  unemploymentWB: { id: 'SL.UEM.TOTL.ZS', label: 'Unemployment, ILO modelled (%)' },
  milSpendGdp: { id: 'MS.MIL.XPND.GD.ZS', label: 'Military expenditure (% of GDP, SIPRI via WB)' },
  armedForces: { id: 'MS.MIL.TOTL.P1', label: 'Armed forces personnel' },
  tradeGdp: { id: 'NE.TRD.GNFS.ZS', label: 'Trade (% of GDP)' },
  gini: { id: 'SI.POV.GINI', label: 'Gini index' },
  lifeExp: { id: 'SP.DYN.LE00.IN', label: 'Life expectancy at birth' },
  reservesUsd: { id: 'FI.RES.TOTL.CD', label: 'Total reserves incl. gold (US$)' },
  energyImportsPct: { id: 'EG.IMP.CONS.ZS', label: 'Energy imports, net (% of energy use)' },
  wgiStability: { id: 'GOV_WGI_PV.SC', source: 3, label: 'WGI Political Stability score (0-100)' },
  wgiGovEff: { id: 'GOV_WGI_GE.SC', source: 3, label: 'WGI Government Effectiveness score (0-100)' },
  wgiRuleOfLaw: { id: 'GOV_WGI_RL.SC', source: 3, label: 'WGI Rule of Law score (0-100)' },
  wgiCorruption: { id: 'GOV_WGI_CC.SC', source: 3, label: 'WGI Control of Corruption score (0-100)' },
  wgiVoice: { id: 'GOV_WGI_VA.SC', source: 3, label: 'WGI Voice & Accountability score (0-100)' },
};

const IMF: Record<string, { id: string; label: string }> = {
  gdpGrowth: { id: 'NGDP_RPCH', label: 'Real GDP growth (%)' },
  inflation: { id: 'PCPIPCH', label: 'CPI inflation, annual avg (%)' },
  unemployment: { id: 'LUR', label: 'Unemployment rate (%)' },
  debtGdp: { id: 'GGXWDG_NGDP', label: 'General government gross debt (% of GDP)' },
  fiscalBalanceGdp: { id: 'GGXCNL_NGDP', label: 'General government net lending/borrowing (% of GDP)' },
  currentAccountGdp: { id: 'BCA_NGDPD', label: 'Current account balance (% of GDP)' },
  gdpUsdBn: { id: 'NGDPD', label: 'GDP, current prices (US$ bn)' },
};

// Common English names for World Bank's formal-style labels (also used for news search queries).
const NAME_FIX: Record<string, string> = {"Bahamas, The": "The Bahamas", "Congo, Dem. Rep.": "DR Congo", "Congo, Rep.": "Republic of the Congo", "Egypt, Arab Rep.": "Egypt", "Micronesia, Fed. Sts.": "Micronesia", "Gambia, The": "The Gambia", "Hong Kong SAR, China": "Hong Kong", "Iran, Islamic Rep.": "Iran", "Kyrgyz Republic": "Kyrgyzstan", "St. Kitts and Nevis": "Saint Kitts and Nevis", "Korea, Rep.": "South Korea", "Lao PDR": "Laos", "St. Lucia": "Saint Lucia", "Macao SAR, China": "Macao", "St. Martin (French part)": "Saint Martin", "Korea, Dem. People's Rep.": "North Korea", "Russian Federation": "Russia", "Somalia, Fed. Rep.": "Somalia", "Slovak Republic": "Slovakia", "Syrian Arab Republic": "Syria", "St. Vincent and the Grenadines": "Saint Vincent and the Grenadines", "Venezuela, RB": "Venezuela", "Yemen, Rep.": "Yemen", "Viet Nam": "Vietnam", "Turkiye": "Türkiye", "Brunei Darussalam": "Brunei", "West Bank and Gaza": "Palestine", "Cote d'Ivoire": "Côte d'Ivoire", "Cabo Verde": "Cape Verde", "Czechia": "Czechia"};

async function main() {
  const fetchedAt = new Date().toISOString().slice(0, 10);
  const thisYear = new Date().getUTCFullYear();

  // ---- Country universe: World Bank economies (excluding aggregates) + Natural Earth (adds e.g. Taiwan) ----
  const wbList = await getJson('https://api.worldbank.org/v2/country?format=json&per_page=400');
  const countries: Record<string, any> = {};
  for (const c of wbList[1]) {
    if (c.region?.id === 'NA' || !c.id) continue; // aggregates
    countries[c.id] = { iso3: c.id, name: NAME_FIX[c.name] ?? c.name, region: c.region.value, incomeLevel: c.incomeLevel?.value ?? '', capital: c.capitalCity ?? '', lat: Number(c.latitude) || null, lon: Number(c.longitude) || null, data: {} as Record<string, Datum>, projections: {} as Record<string, Record<string, number>> };
  }

  // ---- Natural Earth borders ----
  console.log('natural earth…');
  const ne = await getJson(NE_URL);
  const feats: any[] = [];
  const round = (x: any): any => (Array.isArray(x) ? (typeof x[0] === 'number' ? [Math.round(x[0] * 100) / 100, Math.round(x[1] * 100) / 100] : x.map(round)) : x);
  for (const f of ne.features) {
    const p = f.properties;
    let iso = p.ISO_A3 !== '-99' ? p.ISO_A3 : p.ADM0_A3; // France, Norway, Kosovo carry -99 in ISO_A3
    if (iso === 'KOS') iso = 'XKX';
    if (iso === 'SDS') iso = 'SSD';
    if (!countries[iso]) {
      if (p.TYPE === 'Dependency' || p.TYPE === 'Lease' || p.SOVEREIGNT !== p.ADMIN) continue; // keep sovereign-ish only
      countries[iso] = { iso3: iso, name: p.NAME_LONG ?? p.NAME, region: p.REGION_WB ?? '', incomeLevel: '', capital: '', lat: p.LABEL_Y ?? null, lon: p.LABEL_X ?? null, data: {}, projections: {} };
    }
    feats.push({ type: 'Feature', properties: { iso3: iso, name: countries[iso].name }, geometry: { type: f.geometry.type, coordinates: round(f.geometry.coordinates) } });
  }
  mkdirSync('web/public', { recursive: true });
  writeFileSync('web/public/countries.geojson', JSON.stringify({ type: 'FeatureCollection', features: feats }));
  console.log(`  ${feats.length} border features`);

  // ---- World Bank indicators (most recent non-empty value per country) ----
  for (const [key, ind] of Object.entries(WB)) {
    process.stdout.write(`WB ${ind.id}… `);
    const url = `https://api.worldbank.org/v2/country/all/indicator/${ind.id}?format=json&mrnev=1&per_page=400${ind.source ? `&source=${ind.source}` : ''}`;
    try {
      const j = await getJson(url);
      let n = 0;
      for (const r of j[1] ?? []) {
        const c = countries[r.countryiso3code];
        if (!c || r.value == null) continue;
        c.data[key] = { value: r.value, year: r.date, source: `World Bank ${ind.source === 3 ? 'WGI' : 'WDI'} ${ind.id}` };
        n++;
      }
      console.log(n);
    } catch (e) { console.log('FAILED', (e as Error).message); }
  }

  // ---- IMF WEO (latest actual + projections) ----
  const periods = [thisYear - 1, thisYear, thisYear + 1, thisYear + 2].join(',');
  for (const [key, ind] of Object.entries(IMF)) {
    process.stdout.write(`IMF ${ind.id}… `);
    try {
      const j = await getJson(`https://www.imf.org/external/datamapper/api/v1/${ind.id}?periods=${periods}`);
      const vals = j.values?.[ind.id] ?? {};
      let n = 0;
      for (const [iso, byYear] of Object.entries<Record<string, number>>(vals)) {
        const c = countries[iso === 'UVK' ? 'XKX' : iso];
        if (!c) continue;
        c.projections[key] = byYear;
        const v = byYear[String(thisYear)] ?? byYear[String(thisYear - 1)];
        const yr = byYear[String(thisYear)] != null ? thisYear : thisYear - 1;
        if (v != null) { c.data[key] = { value: v, year: `${yr}${yr >= thisYear ? ' (IMF estimate)' : ''}`, source: `IMF WEO ${ind.id}` }; n++; }
      }
      console.log(n);
    } catch (e) { console.log('FAILED', (e as Error).message); }
  }

  const out = {
    fetchedAt,
    note: 'Snapshot of public indicators. IMF values for the current year are WEO estimates/projections. Each datum carries its source and year.',
    labels: Object.fromEntries([...Object.entries(WB), ...Object.entries(IMF)].map(([k, v]) => [k, v.label])),
    countries,
  };
  writeFileSync('data/countries.json', JSON.stringify(out));
  const withGdp = Object.values(countries).filter((c: any) => c.data.gdpGrowth).length;
  console.log(`wrote ${Object.keys(countries).length} countries (${withGdp} with IMF growth) as of ${fetchedAt}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
