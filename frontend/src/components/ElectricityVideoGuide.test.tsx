// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ElectricityVideoGuide } from './ElectricityVideoGuide';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('ElectricityVideoGuide', () => {
  it('shows a route-relevant short and loads the external player only after play', async () => {
    await act(async () => root.render(<MemoryRouter initialEntries={['/marketplace']}><ElectricityVideoGuide /></MemoryRouter>));
    expect(container.textContent).toContain('How Do Solar Panels Make Electricity?');
    expect(container.querySelector('iframe')).toBeNull();

    const play = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Play short video');
    expect(play).toBeTruthy();
    await act(async () => (play as HTMLButtonElement).click());
    expect(container.querySelector('iframe')?.getAttribute('src')).toContain('youtube-nocookie.com/embed/xIg05yoWKIQ');
  });

  it('selects an electricity-network explainer for the about page', async () => {
    await act(async () => root.render(<MemoryRouter initialEntries={['/about']}><ElectricityVideoGuide /></MemoryRouter>));
    expect(container.textContent).toContain('How the Electrical Grid Really Works');
  });
});
