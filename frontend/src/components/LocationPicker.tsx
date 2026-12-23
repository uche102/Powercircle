import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { NigerianLocation } from '../lib/types';

export function LocationPicker({ state, city, onChange, label = 'Your location', idPrefix = 'location', stateOnly = false }: { state: string; city: string; onChange: (state: string, city: string) => void; label?: string; idPrefix?: string; stateOnly?: boolean }) {
  const [locations, setLocations] = useState<NigerianLocation[]>([]);
  useEffect(() => { api<{ locations: NigerianLocation[] }>('/locations').then((result) => setLocations(result.locations)).catch(() => setLocations([])); }, []);
  const selected = locations.find((item) => item.state === state);
  return <div className={`grid gap-3 ${stateOnly ? '' : 'sm:grid-cols-2'}`}><div><label className="label" htmlFor={`${idPrefix}-state`}>{label} · State</label><select id={`${idPrefix}-state`} className="input" value={state} onChange={(event) => { const next = locations.find((item) => item.state === event.target.value); onChange(event.target.value, stateOnly ? '' : next?.cities[0] || ''); }}><option value="">Select a state</option>{locations.map((item) => <option key={item.state} value={item.state}>{item.state}</option>)}</select></div>{!stateOnly && <div><label className="label" htmlFor={`${idPrefix}-city`}>City</label><select id={`${idPrefix}-city`} className="input" value={city} disabled={!state} onChange={(event) => onChange(state, event.target.value)}><option value="">{state ? 'Select a city' : 'Select a state first'}</option>{selected?.cities.map((item) => <option key={item} value={item}>{item}</option>)}</select></div>}</div>;
}
