// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProviderVerificationDocument } from '../lib/types';
import { ProviderVerificationDocuments } from './ProviderVerificationDocuments';

const mocks = vi.hoisted(() => ({ api: vi.fn(), apiUpload: vi.fn(), apiDownload: vi.fn() }));
vi.mock('../lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/api')>()), ...mocks }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  mocks.api.mockReset();
  mocks.apiUpload.mockReset();
  mocks.apiDownload.mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('provider verification document submission', () => {
  it('shows Not verified instead of an empty initial pending record before any documents are submitted', async () => {
    await act(async () => root.render(<ProviderVerificationDocuments records={[{
      id: 'initial-empty-record', providerId: 'provider-1', status: 'Pending verification',
      note: 'Awaiting platform document review.', documents: [], demo: false, createdAt: new Date().toISOString(),
    }]} onSubmitted={vi.fn()} />));

    expect(container.textContent).toContain('Not verified');
    expect(container.textContent).toContain('No verification documents have been uploaded and submitted');
    expect(container.textContent).not.toContain('Pending verification');
    expect(container.textContent).not.toContain('Awaiting platform document review.');
  });

  it('shows pending review only for a record with submitted document evidence', async () => {
    const document: ProviderVerificationDocument = {
      id: 'd0c8a35d-d307-412a-a01e-9a36e6d97651', name: 'CAC certificate.pdf', category: 'CAC registration',
      contentType: 'application/pdf', size: 100, storagePath: 'provider-1/d0c8a35d-d307-412a-a01e-9a36e6d97651.pdf', uploadedAt: new Date().toISOString(),
    };
    await act(async () => root.render(<ProviderVerificationDocuments records={[{
      id: 'submitted-record', providerId: 'provider-1', status: 'Pending verification',
      note: 'Provider documents submitted; awaiting platform review.', documents: [document], demo: false, createdAt: new Date().toISOString(),
    }]} onSubmitted={vi.fn()} />));

    expect(container.textContent).toContain('Pending verification');
    expect(container.textContent).toContain('CAC certificate.pdf');
  });

  it('uploads selected evidence privately and submits it for platform review', async () => {
    const document: ProviderVerificationDocument = {
      id: 'd0c8a35d-d307-412a-a01e-9a36e6d97651', name: 'CAC certificate.pdf', category: 'CAC registration',
      contentType: 'application/pdf', size: 100, storagePath: 'provider-1/d0c8a35d-d307-412a-a01e-9a36e6d97651.pdf', uploadedAt: new Date().toISOString(),
    };
    mocks.apiUpload.mockResolvedValue({ document });
    mocks.api.mockResolvedValue({ record: { status: 'Pending verification' } });
    const onSubmitted = vi.fn();
    await act(async () => root.render(<ProviderVerificationDocuments records={[]} onSubmitted={onSubmitted} />));

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-1.7'], 'CAC certificate.pdf', { type: 'application/pdf' });
    Object.defineProperty(fileInput, 'files', { configurable: true, value: [file] });
    await act(async () => fileInput.dispatchEvent(new Event('change', { bubbles: true })));
    expect(container.textContent).toContain('CAC certificate.pdf');

    const submitButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.includes('Submit for platform review'))!;
    await act(async () => {
      submitButton.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(mocks.apiUpload).toHaveBeenCalledWith('/provider/me/verification/documents', file, 'CAC registration');
    expect(mocks.api).toHaveBeenCalledWith('/provider/me/verification', expect.objectContaining({ method: 'POST' }));
    expect(onSubmitted).toHaveBeenCalledOnce();
    expect(container.textContent).toContain('Documents submitted securely. Your provider status is pending platform review.');
  });
});
