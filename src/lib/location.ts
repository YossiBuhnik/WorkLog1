/**
 * A location typed into a form: a street address, "lat, lng" coordinates, or a link
 * pasted from Waze / Google Maps ("Share" → "Copy link").
 * Turns it into navigation links that open the Waze / Google Maps app on a phone.
 */

export interface LocationLinks {
  waze?: string;
  google?: string;
  /** The pasted link itself, when we could not read a place out of it (e.g. a maps.app.goo.gl short link) */
  link?: string;
}

const GEOHASH = '0123456789bcdefghjkmnpqrstuvwxyz';

/** Waze share links (waze.com/ul/h<geohash>) carry the place as a geohash */
const decodeGeohash = (hash: string): [number, number] | null => {
  let lat: [number, number] = [-90, 90];
  let lng: [number, number] = [-180, 180];
  let even = true;
  for (const ch of hash.toLowerCase()) {
    const value = GEOHASH.indexOf(ch);
    if (value < 0) return null;
    for (let bit = 4; bit >= 0; bit--) {
      const range = even ? lng : lat;
      const mid = (range[0] + range[1]) / 2;
      if ((value >> bit) & 1) range[0] = mid; else range[1] = mid;
      even = !even;
    }
  }
  return [(lat[0] + lat[1]) / 2, (lng[0] + lng[1]) / 2];
};

const COORDS = /(-?\d{1,2}\.\d+)\s*(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i;

const validCoords = (lat: number, lng: number) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

const fromCoords = (lat: number, lng: number): LocationLinks => {
  const ll = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  return {
    waze: `https://waze.com/ul?ll=${ll}&navigate=yes`,
    google: `https://www.google.com/maps/search/?api=1&query=${ll}`,
  };
};

const fromAddress = (address: string): LocationLinks => {
  const q = encodeURIComponent(address);
  return {
    waze: `https://waze.com/ul?q=${q}&navigate=yes`,
    google: `https://www.google.com/maps/search/?api=1&query=${q}`,
  };
};

/** Only http(s) links are ever turned into clickable links */
const asUrl = (text: string): URL | null => {
  const match = text.match(/https?:\/\/\S+/i);
  if (!match) return null;
  try {
    const url = new URL(match[0]);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
};

export const locationLinks = (raw: string | undefined | null): LocationLinks | null => {
  const text = (raw || '').trim();
  if (!text) return null;

  const url = asUrl(text);
  if (!url) {
    const m = text.match(COORDS);
    if (m && validCoords(+m[1], +m[2]) && text.replace(m[0], '').trim().length === 0) return fromCoords(+m[1], +m[2]);
    return fromAddress(text);
  }

  const href = decodeURIComponent(url.href);
  // Waze: waze.com/ul/h<geohash>
  const geo = url.hostname.endsWith('waze.com') ? url.pathname.match(/\/ul\/h([0-9a-z]+)/i) : null;
  if (geo) {
    const c = decodeGeohash(geo[1]);
    if (c) return fromCoords(c[0], c[1]);
  }
  // Coordinates anywhere in the link: ll=..., q=..., @lat,lng
  const m = href.match(COORDS);
  if (m && validCoords(+m[1], +m[2])) return fromCoords(+m[1], +m[2]);
  // Google search link with a text query
  const q = url.searchParams.get('q') || url.searchParams.get('query');
  if (q) return fromAddress(q);
  // Short links (maps.app.goo.gl, ...) - open them as they are; if a place name came with
  // the link (Google's "Share" text does that), Waze can still search for it
  const name = locationLabel(text);
  return name ? { waze: fromAddress(name).waze, link: url.href } : { link: url.href };
};

/** The text to show for a location: the pasted text without a long link */
export const locationLabel = (raw: string): string => {
  const text = raw.trim();
  const url = asUrl(text);
  if (!url) return text;
  return text
    .replace(/https?:\/\/\S+/i, '')
    .replace(/^use waze to drive to\s*/i, '') // Waze's English share text
    .trim()
    .replace(/[:\s]+$/, '');
};
