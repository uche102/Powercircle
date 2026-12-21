import { Link } from 'react-router-dom';
import { Layout } from '../components/Layout';

export default function NotFoundPage() {
  return <Layout><div className="mx-auto flex min-h-[60vh] max-w-2xl flex-col items-center justify-center px-4 text-center"><p className="text-7xl font-black text-forest-100">404</p><h1 className="mt-4 text-3xl font-extrabold text-forest-900">This page is outside the circle.</h1><p className="mt-3 text-sm leading-6 text-slate-500">The link may be old, or the page may not exist. Return to the marketplace to continue.</p><Link to="/marketplace" className="btn-primary mt-6">Back to marketplace</Link></div></Layout>;
}
