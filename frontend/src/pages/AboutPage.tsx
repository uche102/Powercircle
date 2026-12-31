import { Link } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { PageHeader } from '../components/ui';

const principles = [
  { title: 'Understand and plan', text: 'Start with common appliance estimates or enter wattage, hours and quantity yourself. Use the plan to see which entries may be worth checking against your routine.' },
  { title: 'Try, measure and improve', text: 'Adjust a plan to explore what-if changes, then compare with whole-home meter readings when available. Update your plan as your appliances or habits change.' },
  { title: 'Estimates, not live monitoring', text: 'Preset values are rough starting points. They do not measure individual appliances; that requires a meter or smart plug. A changed estimate does not guarantee savings.' },
  { title: 'Private, with no assumed tariff', text: 'Your appliance plan is saved in this browser, with no account required. Enter your own rate if you know it; the planner does not fetch tariffs or take payments.' },
  { title: 'Optional Stellar Testnet proof', text: 'If you choose to connect VARIAL, PowerCircle can record a salted hash of your plan on Stellar Testnet. Plan details stay local; your wallet address and transaction are public. This is not a payment.' },
];

export default function AboutPage() {
  return <Layout><div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
    <PageHeader eyebrow="About PowerCircle" title="A household energy loop you can return to." description="Understand what your home may use, try a practical plan, compare with whole-home readings when you can, then update your picture. Start without signing in or paying." />
    <div className="grid gap-6 md:grid-cols-3">{principles.map((item) => <section key={item.title} className="card p-6"><div className="grid h-10 w-10 place-items-center rounded-xl bg-forest-50 text-forest-700" aria-hidden="true">ϟ</div><h2 className="mt-4 text-xl font-bold text-forest-900">{item.title}</h2><p className="mt-2 text-sm leading-6 text-slate-500">{item.text}</p></section>)}</div>
    <section className="mt-10 rounded-3xl bg-forest-900 p-7 text-white sm:p-9"><p className="text-xs font-bold uppercase tracking-widest text-electric-400">Use it as a starting point</p><h2 className="mt-3 text-2xl font-extrabold">Plan with your own household information.</h2><p className="mt-4 max-w-3xl text-sm leading-7 text-emerald-50/70">Solar and battery figures are rough planning estimates based on stated assumptions. Real performance depends on equipment, location, weather, shading, surge loads and installation. Confirm equipment choices with a qualified installer.</p><Link to="/energy-planner" className="btn-electric mt-6 inline-flex">Open the energy planner →</Link></section>
    <p className="mt-8 text-center text-sm text-slate-500">Provider discovery and payment features are currently paused while PowerCircle focuses on household energy planning.</p>
  </div></Layout>;
}
