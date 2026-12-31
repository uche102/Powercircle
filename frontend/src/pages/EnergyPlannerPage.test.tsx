// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../components/Layout', () => ({ Layout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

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
    await act(async () => root.render(<MemoryRouter><EnergyPlannerPage /></MemoryRouter>));
    expect(container.textContent).toContain('no account required');
    expect(container.textContent).toContain('Appliance list');
    expect(container.textContent).toContain('Estimated daily use');
    expect(container.textContent).toContain('Solar starting point');
    expect(container.textContent).not.toContain('Sign in to continue');
    expect(container.querySelectorAll('input[aria-label="Email"]')).toHaveLength(0);
  });

  it('keeps the appliance plan on this device and calculates meter readings', async () => {
    await act(async () => root.render(<MemoryRouter><EnergyPlannerPage /></MemoryRouter>));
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
