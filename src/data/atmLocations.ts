export interface AtmExchangePoint {
  id: string;
  city: 'makkah' | 'madinah';
  name: string;
  type: 'atm' | 'exchange' | 'both';
  areaKey: string;
  notesKey: string;
  latitude: number;
  longitude: number;
  approx: true;
}

export const ATM_EXCHANGE_POINTS: AtmExchangePoint[] = [
  {
    id: 'makkah_clock_tower_banks',
    city: 'makkah',
    name: 'Al Rajhi Bank / SNB / Riyad Bank (Abraj Al Bait)',
    type: 'both',
    areaKey: 'atmAreaClockTower',
    notesKey: 'atmNotesClockTower',
    latitude: 21.4189,
    longitude: 39.8256,
    approx: true,
  },
  {
    id: 'makkah_jabal_omar_atm',
    city: 'makkah',
    name: 'Alinma Bank & SNB ATMs (Jabal Omar / Ibrahim Al Khalil)',
    type: 'atm',
    areaKey: 'atmAreaJabalOmar',
    notesKey: 'atmNotesJabalOmar',
    latitude: 21.4214,
    longitude: 39.8208,
    approx: true,
  },
  {
    id: 'makkah_ajyad_exchange',
    city: 'makkah',
    name: 'Enjaz / Tahweel Al Rajhi (Ajyad Street Area)',
    type: 'exchange',
    areaKey: 'atmAreaAjyad',
    notesKey: 'atmNotesExchangeCounter',
    latitude: 21.4196,
    longitude: 39.8281,
    approx: true,
  },
  {
    id: 'madinah_central_north_banks',
    city: 'madinah',
    name: 'Al Rajhi Bank & SNB ATMs (North Central Area)',
    type: 'both',
    areaKey: 'atmAreaMadinahNorth',
    notesKey: 'atmNotesMadinahCentral',
    latitude: 24.4702,
    longitude: 39.6108,
    approx: true,
  },
  {
    id: 'madinah_taiba_commercial_exchange',
    city: 'madinah',
    name: 'Licensed Money Exchange & Bank ATMs (Taiba / King Fahd Gate Area)',
    type: 'both',
    areaKey: 'atmAreaTaiba',
    notesKey: 'atmNotesExchangeCounter',
    latitude: 24.4694,
    longitude: 39.6095,
    approx: true,
  },
];
