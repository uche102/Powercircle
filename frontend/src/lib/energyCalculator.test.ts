import { describe, expect, it } from 'vitest';
import { estimateEnergy, measuredEnergy, type Appliance } from './energyCalculator';

const appliances: Appliance[] = [
  { id: 'lamp', name: 'Lamp', watts: 10, hoursPerDay: 5, quantity: 2, backup: true },
  { id: 'fridge', name: 'Fridge', watts: 100, hoursPerDay: 8, quantity: 1, backup: false },
];

describe('household energy estimates', () => {
  it('calculates daily and monthly appliance use and user-entered tariff cost', () => {
    const result = estimateEnergy(appliances, 200);
    expect(result.dailyKWh).toBeCloseTo(0.9);
    expect(result.monthlyKWh).toBeCloseTo(27);
    expect(result.monthlyCostNGN).toBeCloseTo(5400);
    expect(result.backupDailyKWh).toBeCloseTo(0.1);
    expect(result.backupPeakWatts).toBe(20);
  });

  it('sizes a rough solar array and battery with documented losses', () => {
    const result = estimateEnergy(appliances, 0);
    expect(result.solarArrayWatts).toBeCloseTo(266.67, 1);
    expect(result.backupBatteryKWh).toBeCloseTo(0.139, 2);
  });

  it('converts meter readings to measured period, daily, and monthly use', () => {
    expect(measuredEnergy(100, 145, 15)).toEqual({ totalKWh: 45, dailyKWh: 3, monthlyKWh: 90 });
    expect(measuredEnergy(145, 100, 15)).toBeNull();
    expect(measuredEnergy(100, 145, 0)).toBeNull();
  });
});
