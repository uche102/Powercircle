# Private provider verification documents

Provider verification uploads use a **private Supabase Storage bucket**. Documents are not published in provider listings and are served through authenticated provider API routes only.

## Configure Supabase Storage

1. In the Supabase project used by the PowerCircle backend, create a bucket named `provider-verification-documents` (or set `SUPABASE_VERIFICATION_BUCKET` to another bucket name).
2. Keep the bucket **private**. Do not enable public object URLs or public read policies. Do not add client-side write/read policies for `anon` or `authenticated`; the app accesses the bucket only from the backend.
3. Set these variables in the backend deployment secret manager (and local backend `.env` when developing):
   - `SUPABASE_URL` — project URL.
   - `SUPABASE_SERVICE_ROLE_KEY` — service-role secret. Backend-only; never put it in frontend variables, source control, or chat.
   - `SUPABASE_VERIFICATION_BUCKET` — optional if using the default bucket name above.
4. Restart/redeploy the backend. Without the URL and service-role key, the upload endpoint returns a configuration error; account registration and the rest of the marketplace remain available.

## Provider upload behavior

Providers can submit CAC registration, a NERC licence/permit where applicable, company identity/authorization, proof of business address, or other supporting documents from **Provider workspace → Profile & verification**. PDF, JPG, and PNG files are accepted, up to 10 MB each. File signatures are checked by the API. Objects are stored under a provider-specific path and can only be fetched by that authenticated provider through the API. The service-role credential is never returned to the browser.

A document submission sets the provider status to **Pending verification**. Before submission the public site shows **Not verified**; it will not show a real provider as **Verified (platform)** unless a private document was actually uploaded and submitted, and an authorized reviewer approved it. This status is informational: it does not block requests or Testnet transfers. Available listings with a valid listed plan can accept a Testnet transfer at the provider's validated configured wallet, regardless of review status. Submitting files does not itself approve a provider, prove a licence is current, or mean that PowerCircle independently verified a regulatory claim. Platform review is separate from regulator licensing. Do not upload wallet secrets, recovery phrases, or unnecessary customer/personal data.

## Restricted internal review

Authorized reviewers can sign in at `/internal/signin` and use `/internal/review` to see the newest pending submission per real provider, privately download its documents, and record a verification decision with a review note. The API requires an authenticated `ADMIN` role for the queue, document downloads, and decision endpoints. These routes are not linked from public navigation, and public registration still only creates consumer/provider accounts. Reviewer accounts are not publicly sign-up-able and there is no first-admin setup page: a trusted database operator must provision reviewer access through the organization's controlled account procedure. Until at least one authorized reviewer is provisioned, provider submissions remain pending.
