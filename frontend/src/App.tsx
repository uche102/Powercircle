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

const plannerRedirect = <Navigate to="/energy-planner" replace />;

export default function App() {
  return <BrowserRouter><AuthProvider><VarialWalletProvider><ScrollToTop /><Routes>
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
