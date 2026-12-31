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
