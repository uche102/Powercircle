import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './lib/auth';
import { VarialWalletProvider } from './lib/varialWalletContext';
import LandingPage from './pages/LandingPage';
import MarketplacePage from './pages/MarketplacePage';
import EnergyPlannerPage from './pages/EnergyPlannerPage';
import ProviderDetailsPage from './pages/ProviderDetailsPage';
import AboutPage from './pages/AboutPage';
import SignInPage from './pages/SignInPage';
import RegisterPage from './pages/RegisterPage';
import ProviderOwnerSetupPage from './pages/ProviderOwnerSetupPage';
import ConsumerDashboardPage from './pages/ConsumerDashboardPage';
import RequestsPage from './pages/RequestsPage';
import RequestDetailsPage from './pages/RequestDetailsPage';
import SubscriptionsPage from './pages/SubscriptionsPage';
import PaymentsPage from './pages/PaymentsPage';
import SettingsPage from './pages/SettingsPage';
import ProviderDashboardPage from './pages/ProviderDashboardPage';
import ProviderProfilePage from './pages/ProviderProfilePage';
import ProviderServicesPage from './pages/ProviderServicesPage';
import ProviderRequestsPage from './pages/ProviderRequestsPage';
import InternalVerificationReviewPage from './pages/InternalVerificationReviewPage';
import NotFoundPage from './pages/NotFoundPage';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

function CardMotionController() {
  useEffect(() => {
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!finePointer || reducedMotion) return;
    let activeCard: HTMLElement | null = null;
    const reset = () => {
      activeCard?.style.removeProperty('--card-tilt-x');
      activeCard?.style.removeProperty('--card-tilt-y');
      activeCard?.style.removeProperty('--glow-x');
      activeCard?.style.removeProperty('--glow-y');
      activeCard = null;
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || !(event.target instanceof Element)) return;
      const card = event.target.closest<HTMLElement>('.card, [data-ui-card]');
      if (!card) { reset(); return; }
      if (activeCard && activeCard !== card) reset();
      activeCard = card;
      const bounds = card.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / Math.max(bounds.width, 1)));
      const y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / Math.max(bounds.height, 1)));
      card.style.setProperty('--card-tilt-x', `${(0.5 - y) * 5}deg`);
      card.style.setProperty('--card-tilt-y', `${(x - 0.5) * 6}deg`);
      card.style.setProperty('--glow-x', `${x * 100}%`);
      card.style.setProperty('--glow-y', `${y * 100}%`);
    };
    document.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('blur', reset);
    return () => {
      document.removeEventListener('pointermove', move);
      window.removeEventListener('blur', reset);
      reset();
    };
  }, []);
  return null;
}

export default function App() {
  return <BrowserRouter><AuthProvider><VarialWalletProvider><ScrollToTop /><CardMotionController /><Routes>
    <Route path="/" element={<LandingPage />} />
    <Route path="/energy-planner" element={<EnergyPlannerPage />} />
    <Route path="/marketplace" element={<MarketplacePage />} />
    <Route path="/discover" element={<MarketplacePage />} />
    <Route path="/providers/:id" element={<ProviderDetailsPage />} />
    <Route path="/about" element={<AboutPage />} />
    <Route path="/signin" element={<SignInPage />} />
    <Route path="/internal/signin" element={<SignInPage />} />
    <Route path="/internal/review" element={<InternalVerificationReviewPage />} />
    <Route path="/register" element={<RegisterPage />} />
    <Route path="/provider-owner/setup" element={<ProviderOwnerSetupPage />} />
    <Route path="/dashboard" element={<ConsumerDashboardPage />} />
    <Route path="/requests" element={<RequestsPage />} />
    <Route path="/requests/:id" element={<RequestDetailsPage />} />
    <Route path="/subscriptions" element={<SubscriptionsPage role="consumer" />} />
    <Route path="/payments" element={<PaymentsPage role="consumer" />} />
    <Route path="/settings" element={<SettingsPage />} />
    <Route path="/provider" element={<ProviderDashboardPage />} />
    <Route path="/provider/profile" element={<ProviderProfilePage />} />
    <Route path="/provider/services" element={<ProviderServicesPage />} />
    <Route path="/provider/requests" element={<ProviderRequestsPage />} />
    <Route path="/provider/subscriptions" element={<SubscriptionsPage role="provider" />} />
    <Route path="/provider/payments" element={<PaymentsPage role="provider" />} />
    <Route path="*" element={<NotFoundPage />} />
  </Routes></VarialWalletProvider></AuthProvider></BrowserRouter>;
}
