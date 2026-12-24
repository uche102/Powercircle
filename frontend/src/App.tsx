import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './lib/auth';
import { VarialWalletProvider } from './lib/varialWalletContext';
import LandingPage from './pages/LandingPage';
import MarketplacePage from './pages/MarketplacePage';
import ProviderDetailsPage from './pages/ProviderDetailsPage';
import AboutPage from './pages/AboutPage';
import SignInPage from './pages/SignInPage';
import RegisterPage from './pages/RegisterPage';
import ProviderOwnerSetupPage from './pages/ProviderOwnerSetupPage';
import AdminSetupPage from './pages/AdminSetupPage';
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
import AdminDashboardPage from './pages/AdminDashboardPage';
import AdminVerificationPage from './pages/AdminVerificationPage';
import AdminProvidersPage from './pages/AdminProvidersPage';
import AdminComplaintsPage from './pages/AdminComplaintsPage';
import AdminMonitoringPage from './pages/AdminMonitoringPage';
import NotFoundPage from './pages/NotFoundPage';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

export default function App() {
  return <BrowserRouter><AuthProvider><VarialWalletProvider><ScrollToTop /><Routes>
    <Route path="/" element={<LandingPage />} />
    <Route path="/marketplace" element={<MarketplacePage />} />
    <Route path="/discover" element={<MarketplacePage />} />
    <Route path="/providers/:id" element={<ProviderDetailsPage />} />
    <Route path="/about" element={<AboutPage />} />
    <Route path="/signin" element={<SignInPage />} />
    <Route path="/register" element={<RegisterPage />} />
    <Route path="/provider-owner/setup" element={<ProviderOwnerSetupPage />} />
    <Route path="/admin/setup" element={<AdminSetupPage />} />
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
    <Route path="/admin" element={<AdminDashboardPage />} />
    <Route path="/admin/verification" element={<AdminVerificationPage />} />
    <Route path="/admin/providers" element={<AdminProvidersPage />} />
    <Route path="/admin/complaints" element={<AdminComplaintsPage />} />
    <Route path="/admin/monitoring" element={<AdminMonitoringPage />} />
    <Route path="*" element={<NotFoundPage />} />
  </Routes></VarialWalletProvider></AuthProvider></BrowserRouter>;
}
