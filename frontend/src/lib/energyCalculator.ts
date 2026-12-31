export type Appliance = {
  id: string;
  name: string;
  watts: number;
  hoursPerDay: number;
  quantity: number;
  backup: boolean;
  helper?: string;
};

export type AppliancePreset = Omit<Appliance, 'id'>;

export const commonAppliancePresets: AppliancePreset[] = [
  { name: 'LED bulb', watts: 10, hoursPerDay: 6, quantity: 1, backup: true, helper: 'Typical small LED bulb. Check the bulb label if available.' },
  { name: 'Standing fan', watts: 75, hoursPerDay: 8, quantity: 1, backup: true, helper: 'Rough starting estimate; fan size and speed affect use.' },
  { name: 'Television', watts: 100, hoursPerDay: 5, quantity: 1, backup: true, helper: 'Rough estimate; screen size and type make a difference.' },
  { name: 'Refrigerator', watts: 150, hoursPerDay: 8, quantity: 1, backup: false, helper: 'Use equivalent full-power hours, not 24 hours; actual use varies by fridge and conditions.' },
  { name: 'Electric hotplate / cooker', watts: 1500, hoursPerDay: 1, quantity: 1, backup: false, helper: 'Very rough estimate for one electric hotplate while heating. Cookers vary widely; gas cooking is not represented by this estimate.' },
  { name: 'Electric kettle', watts: 1500, hoursPerDay: 0.25, quantity: 1, backup: false, helper: 'About 15 minutes of total heating time per day; kettle ratings vary.' },
  { name: 'Iron', watts: 1000, hoursPerDay: 0.5, quantity: 1, backup: false, helper: 'Rough estimate for about 30 minutes of use per day.' },
  { name: 'Laptop', watts: 60, hoursPerDay: 5, quantity: 1, backup: true, helper: 'Rough estimate; charger and workload affect use.' },
  { name: 'Air conditioner', watts: 1000, hoursPerDay: 6, quantity: 1, backup: false, helper: 'Very rough starting estimate; AC capacity, inverter type and room conditions make a large difference.' },
  { name: 'Wi-Fi router', watts: 10, hoursPerDay: 24, quantity: 1, backup: true, helper: 'Rough estimate for a small home router.' },
  { name: 'Washing machine', watts: 500, hoursPerDay: 1, quantity: 1, backup: false, helper: 'Rough estimate for one hour of use; heating cycles can use much more.' },
  { name: 'Microwave', watts: 1000, hoursPerDay: 0.25, quantity: 1, backup: false, helper: 'About 15 minutes of use per day; check the appliance rating.' },
];

export const starterAppliances: Appliance[] = [
  { id: 'bulbs', name: 'LED bulbs (example)', watts: 10, hoursPerDay: 6, quantity: 4, backup: true, helper: 'Typical small LED bulb estimate; change the quantity to match your home.' },
  { id: 'fan', name: 'Standing fan (example)', watts: 75, hoursPerDay: 8, quantity: 2, backup: true, helper: 'Rough starting estimate; fan size and speed affect use.' },
  { id: 'television', name: 'Television (example)', watts: 100, hoursPerDay: 5, quantity: 1, backup: true, helper: 'Rough estimate; screen size and type make a difference.' },
  { id: 'fridge', name: 'Refrigerator (example)', watts: 150, hoursPerDay: 8, quantity: 1, backup: false, helper: 'Uses equivalent full-power hours, not 24 hours; actual use varies.' },
  { id: 'cooker', name: 'Electric hotplate / cooker (example)', watts: 1500, hoursPerDay: 1, quantity: 1, backup: false, helper: 'Very rough estimate for one electric hotplate while heating; use your appliance label if available.' },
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
