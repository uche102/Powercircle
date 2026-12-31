export type Appliance = {
  id: string;
  name: string;
  watts: number;
  hoursPerDay: number;
  quantity: number;
  backup: boolean;
};

export const starterAppliances: Appliance[] = [
  { id: 'bulbs', name: 'LED bulbs (example)', watts: 10, hoursPerDay: 6, quantity: 4, backup: true },
  { id: 'fans', name: 'Standing fan (example)', watts: 75, hoursPerDay: 8, quantity: 2, backup: true },
  { id: 'television', name: 'Television (example)', watts: 100, hoursPerDay: 5, quantity: 1, backup: true },
  { id: 'fridge', name: 'Refrigerator (example)', watts: 150, hoursPerDay: 8, quantity: 1, backup: false },
];

export function estimateEnergy(appliances: Appliance[], tariffNGN: number) {
  const dailyKWh = appliances.reduce((sum, item) => sum + item.watts * item.hoursPerDay * item.quantity / 1000, 0);
  const backupItems = appliances.filter((item) => item.backup);
  const backupDailyKWh = backupItems.reduce((sum, item) => sum + item.watts * item.hoursPerDay * item.quantity / 1000, 0);
  const backupPeakWatts = backupItems.reduce((sum, item) => sum + item.watts * item.quantity, 0);
  const monthlyKWh = dailyKWh * 30;
  const backupBatteryKWh = backupDailyKWh / (0.8 * 0.9);
  const solarArrayWatts = dailyKWh * 1000 / (4.5 * 0.75);

  return {
    dailyKWh,
    monthlyKWh,
    monthlyCostNGN: monthlyKWh * Math.max(0, tariffNGN),
    backupDailyKWh,
    backupPeakWatts,
    backupBatteryKWh,
    solarArrayWatts,
  };
}

export function measuredEnergy(startKWh: number, endKWh: number, days: number) {
  if (days <= 0 || startKWh < 0 || endKWh < startKWh) return null;
  const totalKWh = endKWh - startKWh;
  return { totalKWh, dailyKWh: totalKWh / days, monthlyKWh: totalKWh / days * 30 };
}
