// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../components/Layout', () => ({ Layout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

import { VarialWalletProvider } from '../lib/varialWalletContext';
import EnergyPlannerPage from './EnergyPlannerPage';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('EnergyPlannerPage', () => {
  it('is available without signing in and shows sample estimates', async () => {
    await act(async () => root.render(<VarialWalletProvider><MemoryRouter><EnergyPlannerPage /></MemoryRouter></VarialWalletProvider>));
    expect(container.textContent).toContain('no account required');
    expect(container.textContent).toContain('What do you use at home?');
    expect(container.textContent).toContain('You do not need to know watts.');
    expect(container.textContent).toContain('Your household energy loop');
    expect(container.textContent).toContain('A useful next step');
    expect(container.textContent).toContain('Review your Electric hotplate / cooker (example) estimate');
    expect(container.textContent).toContain('Anchor a private proof of your plan');
    expect(container.textContent).toContain('Connect VARIAL on Testnet');
    expect(container.textContent).toContain('0.00001 XLM');
    expect(container.textContent).toContain('Estimated daily use');
    expect(container.textContent).toContain('Solar starting point');
    expect(container.textContent).not.toContain('Sign in to continue');
    expect(container.querySelectorAll('input[aria-label="Email"]')).toHaveLength(0);
  });

  it('migrates untouched custom placeholders from the old 100 W default so they are not misleading', async () => {
    localStorage.setItem('powercircle-energy-plan-v1', JSON.stringify({
      tariff: 0,
      appliances: [
        { id: 'old-new', name: 'New appliance', watts: 100, hoursPerDay: 1, quantity: 1, backup: false },
        { id: 'old-my', name: 'My appliance', watts: 100, hoursPerDay: 1, quantity: 1, backup: false, helper: 'If you do not know the wattage, choose a common appliance estimate above or check the label.' },
      ],
    }));
    await act(async () => root.render(<VarialWalletProvider><MemoryRouter><EnergyPlannerPage /></MemoryRouter></VarialWalletProvider>));
    const saved = JSON.parse(localStorage.getItem('powercircle-energy-plan-v1') || '{}');
    expect(saved.appliances).toHaveLength(2);
    expect(saved.appliances[0]).toMatchObject({ name: '', watts: 0 });
    expect(saved.appliances[1]).toMatchObject({ name: '', watts: 0 });
    expect(container.textContent).toContain('Enter watts to estimate');
  });

  it('adds a common appliance with an editable typical wattage for users who do not know the rating', async () => {
    await act(async () => root.render(<VarialWalletProvider><MemoryRouter><EnergyPlannerPage /></MemoryRouter></VarialWalletProvider>));
    const picker = container.querySelector<HTMLSelectElement>('#common-appliance')!;
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
      setValue.call(picker, 'Electric hotplate / cooker');
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const addButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.includes('Add selected')) as HTMLButtonElement;
    await act(async () => addButton.click());

    const plan = JSON.parse(localStorage.getItem('powercircle-energy-plan-v1') || '{}');
    const added = plan.appliances.find((item: { name: string }) => item.name === 'Electric hotplate / cooker');
    expect(added).toMatchObject({ watts: 1500, hoursPerDay: 1, quantity: 1, backup: false });
    expect(container.textContent).toContain('Very rough estimate for one electric hotplate while heating.');
    expect((container.querySelector(`#appliance-watts-${added.id}`) as HTMLInputElement).value).toBe('1500');
  });

  it('starts a custom appliance blank, focuses its name, and explains how to find watts', async () => {
    await act(async () => root.render(<VarialWalletProvider><MemoryRouter><EnergyPlannerPage /></MemoryRouter></VarialWalletProvider>));
    const addButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'Add custom')!;
    await act(async () => addButton.click());

    const saved = JSON.parse(localStorage.getItem('powercircle-energy-plan-v1') || '{}');
    const custom = saved.appliances[saved.appliances.length - 1];
    const name = container.querySelector<HTMLInputElement>(`#appliance-name-${custom.id}`)!;
    const watts = container.querySelector<HTMLInputElement>(`#appliance-watts-${custom.id}`)!;
    expect(document.activeElement).toBe(name);
    expect(name.value).toBe('');
    expect(name.placeholder).toContain('Water pump');
    expect(watts.value).toBe('');
    expect(custom).toMatchObject({ name: '', watts: 0, hoursPerDay: 1, quantity: 1, backup: false });
    expect(container.textContent).toContain('Check the appliance rating sticker or plate, or its manual.');
    expect(container.textContent).toContain('A custom appliance starts with watts blank, so it is not counted until you enter a value.');
    expect(container.textContent).toContain('Enter watts to estimate');
  });

  it('keeps the appliance plan on this device and calculates meter readings', async () => {
    await act(async () => root.render(<VarialWalletProvider><MemoryRouter><EnergyPlannerPage /></MemoryRouter></VarialWalletProvider>));
    await act(async () => {
      const start = container.querySelector<HTMLInputElement>('#meter-start')!;
      const end = container.querySelector<HTMLInputElement>('#meter-end')!;
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setValue.call(start, '100');
      start.dispatchEvent(new Event('input', { bubbles: true }));
      setValue.call(end, '160');
      end.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.textContent).toContain('60 kWh · 2 kWh/day');
    const saved = JSON.parse(localStorage.getItem('powercircle-energy-plan-v1') || '{}');
    expect(saved.appliances.length).toBeGreaterThan(0);
    expect(saved.tariff).toBe(0);
  });
});
