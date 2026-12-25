export interface CityAnchor {
  city: string;
  lat: number;
  lng: number;
  defaultAddress: string;
}

export const CITY_ANCHORS: Record<string, CityAnchor> = {
  Bengaluru: {
    city: 'Bengaluru',
    lat: 12.96801,
    lng: 77.5871,
    defaultAddress: '100 Feet Road, Indiranagar, Bengaluru 560038',
  },
  Mumbai: {
    city: 'Mumbai',
    lat: 19.05897,
    lng: 72.87822,
    defaultAddress: 'Hill Road, Bandra West, Mumbai 400050',
  },
  Delhi: {
    city: 'Delhi',
    lat: 28.62248,
    lng: 77.21457,
    defaultAddress: 'Block B, Connaught Place, New Delhi 110001',
  },
  Hyderabad: {
    city: 'Hyderabad',
    lat: 17.38923,
    lng: 78.48036,
    defaultAddress: 'Road No. 12, Banjara Hills, Hyderabad 500034',
  },
  Chennai: {
    city: 'Chennai',
    lat: 13.06893,
    lng: 80.27467,
    defaultAddress: 'Usman Road, T. Nagar, Chennai 600017',
  },
  Pune: {
    city: 'Pune',
    lat: 18.51159,
    lng: 73.87447,
    defaultAddress: 'Lane 7, Koregaon Park, Pune 411001',
  },
};

const CITY_ALIASES: Record<string, string> = {
  bengaluru: 'Bengaluru',
  bangalore: 'Bengaluru',
  blr: 'Bengaluru',
  mumbai: 'Mumbai',
  bombay: 'Mumbai',
  bom: 'Mumbai',
  delhi: 'Delhi',
  'new delhi': 'Delhi',
  del: 'Delhi',
  hyderabad: 'Hyderabad',
  hyd: 'Hyderabad',
  chennai: 'Chennai',
  madras: 'Chennai',
  maa: 'Chennai',
  pune: 'Pune',
  pnq: 'Pune',
};

export function normalizeCity(input?: string | null): string {
  if (!input || !input.trim()) return 'Bengaluru';
  const key = input.trim().toLowerCase();
  return CITY_ALIASES[key] || CITY_ANCHORS[input.trim()]?.city || input.trim();
}

export function getCityAnchor(cityInput?: string | null): CityAnchor {
  const normalized = normalizeCity(cityInput);
  return CITY_ANCHORS[normalized] || CITY_ANCHORS.Bengaluru;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Compute realistic urban delivery travel minutes from Haversine distance.
 * Base dispatch/pickup buffer (4 min) + ~1.8 min/km (~33 km/h effective transit).
 */
export function calculateTravelMinutes(distKm: number): number {
  return Math.max(4, Math.round(4 + distKm * 1.8));
}

export function calculateDeliveryEta(prepMinutes: number, distKm: number): number {
  return prepMinutes + calculateTravelMinutes(distKm);
}
