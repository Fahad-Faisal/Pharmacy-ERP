import { MapsService } from '../../src/infrastructure/maps/maps.service';

describe('MapsService (Dhaka / Gazipur Distance)', () => {
  it('computes accurate Haversine distance between DMCH Dhaka and Gazipur Sadar', () => {
    const maps = new MapsService();
    const dmch = { latitude: 23.7259, longitude: 90.3976 };
    const gazipur = { latitude: 23.9999, longitude: 90.4203 };
    const km = maps.distanceKm(dmch, gazipur);
    expect(km).toBeGreaterThan(28);
    expect(km).toBeLessThan(34);
  });
});
