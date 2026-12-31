import { getPublicEnv } from '@/lib/config/env';

export interface DhakaAreaPreset {
  id: string;
  label: string;
  district: 'Dhaka' | 'Gazipur';
  latitude: number;
  longitude: number;
}

/**
 * Manual area fallback presets for Dhaka & Gazipur operational regions.
 * Ensures pickup discovery & delivery zone checks work reliably even when
 * external geocoding/tile providers are unavailable or disabled.
 */
export const BANGLADESH_AREA_PRESETS: readonly DhakaAreaPreset[] = [
  { id: 'dhaka-dmch', label: 'Dhaka Medical / Shahbagh', district: 'Dhaka', latitude: 23.7261, longitude: 90.3976 },
  { id: 'dhaka-dhanmondi', label: 'Dhanmondi', district: 'Dhaka', latitude: 23.7465, longitude: 90.376 },
  { id: 'dhaka-mirpur', label: 'Mirpur 10', district: 'Dhaka', latitude: 23.8069, longitude: 90.3687 },
  { id: 'dhaka-uttara', label: 'Uttara Sector 7', district: 'Dhaka', latitude: 23.8698, longitude: 90.4005 },
  { id: 'dhaka-mohakhali', label: 'Mohakhali', district: 'Dhaka', latitude: 23.7781, longitude: 90.4054 },
  { id: 'dhaka-motijheel', label: 'Motijheel', district: 'Dhaka', latitude: 23.733, longitude: 90.4172 },
  { id: 'gazipur-tongi', label: 'Tongi, Gazipur', district: 'Gazipur', latitude: 23.8979, longitude: 90.4023 },
  { id: 'gazipur-sadar', label: 'Gazipur Sadar / Joydebpur', district: 'Gazipur', latitude: 23.9999, longitude: 90.4203 },
];

export function getActiveMapProvider(): 'manual' | 'osm' | 'barikoi' {
  return getPublicEnv().mapsProvider;
}

export function isValidBangladeshCoordinate(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 20.5 && lat <= 26.8 && lng >= 88.0 && lng <= 92.8;
}
