import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { PageHeader } from '../components/ui';
import { EnergyPlanAnchor } from '../components/EnergyPlanAnchor';
import { commonAppliancePresets, estimateEnergy, measuredEnergy, starterAppliances, type Appliance } from '../lib/energyCalculator';

const STORAGE_KEY = 'powercircle-energy-plan-v1';
const naira = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 });
const number = new Intl.NumberFormat('en-NG', { maximumFractionDigits: 1 });

type SavedPlan = { appliances: Appliance[]; tariff: number };
function readPlan(): SavedPlan {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedPlan;
      if (Array.isArray(parsed.appliances) && typeof parsed.tariff === 'number') {
        const appliances = parsed.appliances.map((item) => {
          const defaultValues = item.watts === 100 && item.hoursPerDay === 1 && item.quantity === 1 && !item.backup;
          const untouchedLegacyCustom = item.name === 'New appliance' && defaultValues && !item.helper;
          const legacyMyAppliance = item.name === 'My appliance' && defaultValues && item.helper?.startsWith('If you do not know the wattage, choose a common appliance estimate above');
          if (untouchedLegacyCustom || legacyMyAppliance) {
            return { ...item, name: '', watts: 0, helper: 'Add the appliance name and its wattage when you find it. Until then, this item is not included in the energy estimate.' };
          }
          return item;
        });
        return { appliances, tariff: parsed.tariff };
      }
    }
  } catch { /* Keep the planner available if storage is blocked or contains invalid data. */ }
  return { appliances: starterAppliances, tariff: 0 };
}

function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</p>
    <p className="mt-2 text-2xl font-extrabold tracking-tight text-forest-900 sm:text-3xl">{value}</p>
    <p className="mt-1 text-xs leading-5 text-slate-500">{detail}</p>
  </div>;
}

export default function EnergyPlannerPage() {
  const [saved] = useState(readPlan);
  const [appliances, setAppliances] = useState<Appliance[]>(saved.appliances);
  const [tariff, setTariff] = useState(saved.tariff);
  const [meterStart, setMeterStart] = useState('');
  const [meterEnd, setMeterEnd] = useState('');
  const [meterDays, setMeterDays] = useState('30');
  const [selectedPreset, setSelectedPreset] = useState('');
  const [focusNewApplianceId, setFocusNewApplianceId] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState('');
  const totals = useMemo(() => estimateEnergy(appliances, tariff), [appliances, tariff]);
  const meter = useMemo(() => {
    if (!meterStart || !meterEnd || !meterDays) return null;
    return measuredEnergy(Number(meterStart), Number(meterEnd), Number(meterDays));
  }, [meterStart, meterEnd, meterDays]);
  const focusAppliance = useMemo(() => appliances
    .map((item) => ({ ...item, dailyKWh: item.watts * item.hoursPerDay * item.quantity / 1000 }))
    .filter((item) => item.dailyKWh > 0)
    .sort((a, b) => b.dailyKWh - a.dailyKWh)[0] ?? null, [appliances]);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ appliances, tariff })); } catch { /* Saving is optional; calculations stay in memory. */ }
  }, [appliances, tariff]);

  useEffect(() => {
    if (!focusNewApplianceId) return;
    document.getElementById(`appliance-name-${focusNewApplianceId}`)?.focus();
    setFocusNewApplianceId(null);
  }, [focusNewApplianceId]);

  const updateAppliance = (id: string, patch: Partial<Appliance>) => {
    setAppliances((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  };
  const newId = () => globalThis.crypto?.randomUUID?.() ?? `appliance-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const addSelectedPreset = () => {
    const preset = commonAppliancePresets.find((item) => item.name === selectedPreset);
    if (!preset) return;
    setAppliances((current) => [...current, { ...preset, id: newId() }]);
    setSelectedPreset('');
  };
  const addCustomAppliance = () => {
    const id = newId();
    setAppliances((current) => [...current, {
      id, name: '', watts: 0, hoursPerDay: 1, quantity: 1, backup: false,
      helper: 'Add the appliance name and its wattage when you find it. Until then, this item is not included in the energy estimate.',
    }]);
    setFocusNewApplianceId(id);
  };
  const resetPlan = () => {
    setAppliances(starterAppliances.map((item) => ({ ...item })));
    setTariff(0);
    setSavedMessage('Example plan restored. Change the sample values to match your home.');
    window.setTimeout(() => setSavedMessage(''), 3500);
  };
  return <Layout><div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
    <PageHeader eyebrow="Your household energy loop · no account required" title="Understand your power. Plan what to do next." description="Build a simple picture of your household use, try changes in your plan, then compare with your meter when you can. Come back and adjust as your routine changes." actions={<Link to="/about" className="btn-ghost">How this planner works</Link>} />

    <div className="mb-5 flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500" aria-label="PowerCircle steps">{['Understand', 'Plan', 'Try', 'Measure', 'Improve'].map((step, index) => <span key={step} className="inline-flex items-center gap-2"><span className="rounded-full bg-forest-50 px-3 py-1.5 text-forest-800">{step}</span>{index < 4 && <span aria-hidden="true" className="text-electric-600">→</span>}</span>)}</div>
    <div className="mb-7 rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm leading-6 text-blue-950"><strong>Start with a typical estimate.</strong> Choose common appliances below and we will fill in example watts and daily hours. These are planning estimates, not measurements; appliance models vary, so use the label values when you can. You can change every value later.</div>

    <section className="mb-7 rounded-2xl border border-electric-200 bg-forest-50/70 p-5 sm:flex sm:items-center sm:justify-between sm:gap-6" aria-live="polite">
      <div><p className="text-xs font-bold uppercase tracking-widest text-electric-700">A useful next step</p>{focusAppliance ? <><h2 className="mt-2 text-lg font-extrabold text-forest-900">Review your {focusAppliance.name} estimate</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">It is currently the largest item in your plan at about {number.format(focusAppliance.dailyKWh)} kWh/day. Check whether its hours and quantity look like your routine, or try changing them to see how your estimate changes. This is a planning prompt, not a measured reading or promise of savings.</p></> : <><h2 className="mt-2 text-lg font-extrabold text-forest-900">Add one appliance to begin</h2><p className="mt-1 text-sm leading-6 text-slate-600">Choose a familiar appliance below. You can start with our rough estimate and adjust it later.</p></>}</div>
      <a href="#appliance-list" className="btn-primary mt-4 inline-flex shrink-0 sm:mt-0">{focusAppliance ? 'Review my plan' : 'Add an appliance'} ↓</a>
    </section>

    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Metric label="Estimated daily use" value={`${number.format(totals.dailyKWh)} kWh`} detail="Calculated from the appliance list below." />
      <Metric label="Estimated monthly use" value={`${number.format(totals.monthlyKWh)} kWh`} detail="Daily estimate multiplied by 30 days." />
      <Metric label="Estimated monthly cost" value={tariff > 0 ? naira.format(totals.monthlyCostNGN) : 'Add tariff'} detail={tariff > 0 ? `Using your entered tariff of ${naira.format(tariff)} per kWh.` : 'Enter your own rate below; no tariff is assumed.'} />
      <Metric label="Backup battery starting point" value={`${number.format(totals.backupBatteryKWh)} kWh`} detail={`For selected essential loads, one day of use; 80% usable capacity and 90% inverter efficiency assumed.`} />
    </div>

    <div className="mt-8 grid items-start gap-7 xl:grid-cols-[minmax(0,1.45fr)_minmax(300px,.75fr)]">
      <section id="appliance-list" className="card scroll-mt-24 p-5 sm:p-7" aria-labelledby="appliance-heading">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div><p className="text-xs font-bold uppercase tracking-widest text-electric-600">Your home</p><h2 id="appliance-heading" className="mt-2 text-2xl font-extrabold text-forest-900">What do you use at home?</h2><p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">You do not need to know watts. Pick a common appliance and start with our rough estimate, then change the hours and quantity to match your home.</p></div>
        </div>
        <div className="mt-5 grid gap-3 rounded-2xl border border-electric-200 bg-forest-50/70 p-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
          <div><label className="label" htmlFor="common-appliance">Choose a common appliance</label><select id="common-appliance" className="input" value={selectedPreset} onChange={(event) => setSelectedPreset(event.target.value)}><option value="">Select an appliance…</option>{commonAppliancePresets.map((item) => <option key={item.name} value={item.name}>{item.name} · about {item.watts} W</option>)}</select></div>
          <button type="button" className="btn-primary" onClick={addSelectedPreset} disabled={!selectedPreset}>+ Add selected</button>
          <button type="button" className="btn-ghost" onClick={addCustomAppliance}>Add custom</button>
        </div>
        <p className="mt-2 text-xs leading-5 text-slate-500">Hours/day is how long one item is used; Quantity is how many you have. Preset wattages are rough starting estimates. For a fridge, hours are equivalent full-power time because it switches on and off.</p>
        <details className="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <summary className="cursor-pointer text-sm font-bold text-forest-800">I don’t know the watts — where do I look?</summary>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-slate-600">
            <li>Check the appliance rating sticker or plate, or its manual. Look for a number followed by <strong>W</strong> or the word “watts.”</li>
            <li>If it says <strong>kW</strong>, multiply by 1,000. For example, 0.75 kW is 750 W.</li>
            <li>If you cannot find a rating, choose the closest common appliance above and use its clearly marked rough estimate. You can rename it and edit every value.</li>
          </ol>
          <p className="mt-3 text-xs leading-5 text-slate-500">A custom appliance starts with watts blank, so it is not counted until you enter a value. Do not treat a rough preset as an exact measurement.</p>
        </details>
        <div className="mt-6 space-y-3">
          {appliances.length === 0 && <div className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">No appliances added yet. Add one to start your estimate.</div>}
          {appliances.map((item) => <div key={item.id} className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
              <div className="min-w-0 flex-1"><label className="label" htmlFor={`appliance-name-${item.id}`}>Appliance</label><input id={`appliance-name-${item.id}`} className="input" maxLength={70} placeholder="e.g. Water pump" value={item.name} onChange={(event) => updateAppliance(item.id, { name: event.target.value })} />{item.helper && <p className="mt-1 text-[11px] leading-4 text-slate-500">{item.helper}</p>}</div>
              <div className="grid grid-cols-3 gap-3 lg:w-[390px]">
                <div><label className="label" htmlFor={`appliance-watts-${item.id}`}>Watts</label><input id={`appliance-watts-${item.id}`} className="input" type="number" min="0" max="100000" step="1" inputMode="decimal" placeholder="Enter watts" value={item.watts || ''} onChange={(event) => updateAppliance(item.id, { watts: Math.max(0, Number(event.target.value)) })} /></div>
                <div><label className="label" htmlFor={`appliance-hours-${item.id}`}>Hours/day</label><input id={`appliance-hours-${item.id}`} className="input" type="number" min="0" max="24" step="0.5" inputMode="decimal" value={item.hoursPerDay} onChange={(event) => updateAppliance(item.id, { hoursPerDay: Math.min(24, Math.max(0, Number(event.target.value))) })} /></div>
                <div><label className="label" htmlFor={`appliance-qty-${item.id}`}>Quantity</label><input id={`appliance-qty-${item.id}`} className="input" type="number" min="0" max="500" step="1" inputMode="numeric" value={item.quantity} onChange={(event) => updateAppliance(item.id, { quantity: Math.min(500, Math.max(0, Number(event.target.value))) })} /></div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <label className="flex min-h-10 cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" className="h-4 w-4 accent-forest-700" checked={item.backup} onChange={(event) => updateAppliance(item.id, { backup: event.target.checked })} /> Include as an essential backup load</label>
              <div className="flex items-center gap-4"><span className="text-xs font-semibold text-forest-700">{item.watts > 0 ? `${number.format(item.watts * item.hoursPerDay * item.quantity / 1000)} kWh/day` : 'Enter watts to estimate'}</span><button type="button" className="text-xs font-bold text-red-600 hover:text-red-800" onClick={() => setAppliances((current) => current.filter((appliance) => appliance.id !== item.id))} aria-label={`Remove ${item.name || 'custom appliance'}`}>Remove</button></div>
            </div>
          </div>)}
        </div>
        <div className="mt-6 grid gap-4 rounded-2xl bg-slate-50 p-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <div><label className="label" htmlFor="tariff">Your electricity tariff (₦ per kWh)</label><input id="tariff" className="input" type="number" min="0" max="1000000" step="0.01" inputMode="decimal" value={tariff || ''} placeholder="Enter your rate" onChange={(event) => setTariff(Math.max(0, Number(event.target.value)))} /><p className="mt-2 text-xs leading-5 text-slate-500">Enter the rate that applies to you. PowerCircle does not fetch or assume a current tariff.</p></div>
          <div className="flex flex-wrap items-center gap-3"><span className="text-xs text-slate-500">Your changes save automatically on this device.</span><button type="button" className="btn-ghost" onClick={resetPlan}>Reset to examples</button></div>
        </div>
        {savedMessage && <p className="mt-3 text-sm font-semibold text-forest-700" role="status">{savedMessage}</p>}
      </section>

      <div className="space-y-6">
        <section className="card p-5 sm:p-6" aria-labelledby="solar-heading">
          <p className="text-xs font-bold uppercase tracking-widest text-electric-600">Backup planning</p><h2 id="solar-heading" className="mt-2 text-xl font-extrabold text-forest-900">Solar starting point</h2>
          <div className="mt-5 rounded-2xl bg-forest-50 p-5"><p className="text-xs font-bold uppercase tracking-wide text-forest-700">Estimated solar array</p><p className="mt-2 text-3xl font-extrabold text-forest-900">{number.format(totals.solarArrayWatts)} W</p><p className="mt-2 text-xs leading-5 text-slate-600">Based on all listed daily use, 4.5 peak-sun-hours/day and 75% system efficiency. Real conditions vary by location, season, shading and equipment.</p></div>
          <div className="mt-4 rounded-2xl bg-slate-50 p-4"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Selected essential load</p><p className="mt-1 text-xl font-extrabold text-slate-800">{number.format(totals.backupPeakWatts)} W peak · {number.format(totals.backupDailyKWh)} kWh/day</p><p className="mt-2 text-xs leading-5 text-slate-500">Tick the appliances you want to keep running during backup. This is a rough sizing guide, not an installer quote.</p></div>
          <p className="mt-4 text-xs leading-5 text-amber-800">Starting estimates only. Confirm surge loads, wiring, battery chemistry and local solar conditions with a qualified installer before buying equipment.</p>
        </section>

        <section className="card p-5 sm:p-6" aria-labelledby="meter-heading">
          <p className="text-xs font-bold uppercase tracking-widest text-electric-600">Optional real-world check</p><h2 id="meter-heading" className="mt-2 text-xl font-extrabold text-forest-900">Compare meter readings</h2><p className="mt-2 text-sm leading-6 text-slate-500">Enter two readings from the same meter to see measured household use for that period. This is total home use, not appliance-by-appliance data.</p>
          <div className="mt-4 grid grid-cols-2 gap-3"><div><label className="label" htmlFor="meter-start">Starting kWh</label><input id="meter-start" className="input" type="number" min="0" step="0.1" inputMode="decimal" value={meterStart} onChange={(event) => setMeterStart(event.target.value)} placeholder="e.g. 1200" /></div><div><label className="label" htmlFor="meter-end">Ending kWh</label><input id="meter-end" className="input" type="number" min="0" step="0.1" inputMode="decimal" value={meterEnd} onChange={(event) => setMeterEnd(event.target.value)} placeholder="e.g. 1380" /></div></div>
          <div className="mt-3"><label className="label" htmlFor="meter-days">Days between readings</label><input id="meter-days" className="input" type="number" min="1" max="366" step="1" inputMode="numeric" value={meterDays} onChange={(event) => setMeterDays(event.target.value)} /></div>
          {meter ? <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4" role="status"><p className="text-xs font-bold uppercase tracking-wide text-emerald-800">Measured total for period</p><p className="mt-1 text-lg font-extrabold text-emerald-900">{number.format(meter.totalKWh)} kWh · {number.format(meter.dailyKWh)} kWh/day</p><p className="mt-1 text-xs text-emerald-800">About {number.format(meter.monthlyKWh)} kWh over 30 days, compared with your {number.format(totals.monthlyKWh)} kWh appliance estimate.</p></div> : meterStart && meterEnd ? <p className="mt-3 text-xs font-semibold text-red-700" role="alert">Check that the ending reading is greater than or equal to the starting reading and the period is at least one day.</p> : null}
        </section>
      </div>
    </div>

    <EnergyPlanAnchor plan={{ appliances, tariffNGN: tariff }} />

    <p className="mt-8 text-center text-xs leading-5 text-slate-500">No account required for planning. Your plan saves automatically in this browser and is not sent to PowerCircle. The optional Stellar action publishes only a salted hash. <Link to="/about" className="font-semibold text-forest-700 underline underline-offset-2">About PowerCircle</Link></p>
  </div></Layout>;
}
