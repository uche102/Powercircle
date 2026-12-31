import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './lib/auth';
import { VarialWalletProvider } from './lib/varialWalletContext';
import LandingPage from './pages/LandingPage';
import EnergyPlannerPage from './pages/EnergyPlannerPage';
import AboutPage from './pages/AboutPage';
import SignInPage from './pages/SignInPage';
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

const plannerRedirect = <Navigate to="/energy-planner" replace />;

export default function App() {
  return <BrowserRouter><AuthProvider><VarialWalletProvider><ScrollToTop /><CardMotionController /><Routes>
    <Route path="/" element={<LandingPage />} />
    <Route path="/energy-planner" element={<EnergyPlannerPage />} />
    <Route path="/about" element={<AboutPage />} />
    <Route path="/internal/signin" element={<SignInPage />} />
    <Route path="/internal/review" element={<InternalVerificationReviewPage />} />
    <Route path="/signin" element={plannerRedirect} />
    <Route path="/register" element={plannerRedirect} />
    <Route path="/provider-owner/setup" element={plannerRedirect} />
    <Route path="/marketplace" element={plannerRedirect} />
    <Route path="/discover" element={plannerRedirect} />
    <Route path="/providers/:id" element={plannerRedirect} />
    <Route path="/payments" element={plannerRedirect} />
    <Route path="/provider/payments" element={plannerRedirect} />
    <Route path="/provider/*" element={plannerRedirect} />
    <Route path="/dashboard" element={plannerRedirect} />
    <Route path="/requests/*" element={plannerRedirect} />
    <Route path="/subscriptions" element={plannerRedirect} />
    <Route path="/settings" element={plannerRedirect} />
    <Route path="*" element={<NotFoundPage />} />
  </Routes></VarialWalletProvider></AuthProvider></BrowserRouter>;
}
