import { Injectable } from '@nestjs/common';

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

@Injectable()
export class MapsService {
  private toRad(deg: number): number {
    return (deg * Math.PI) / 180;
  }

  /**
   * Computes Haversine distance in kilometers between two coordinates.
   * PostgreSQL queries also support PostGIS ST_DWithin / ST_Distance when available.
   */
  distanceKm(a: GeoPoint, b: GeoPoint): number {
    const earthRadiusKm = 6371.0;
    const dLat = this.toRad(b.latitude - a.latitude);
    const dLon = this.toRad(b.longitude - a.longitude);
    const sinLat = Math.sin(dLat / 2);
    const sinLon = Math.sin(dLon / 2);
    const h =
      sinLat * sinLat +
      Math.cos(this.toRad(a.latitude)) * Math.cos(this.toRad(b.latitude)) * sinLon * sinLon;
    return Number((2 * earthRadiusKm * Math.asin(Math.min(1, Math.sqrt(h)))).toFixed(4));
  }
}
