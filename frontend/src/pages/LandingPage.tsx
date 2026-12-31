import { Link } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { InteractiveEnergyOrb } from '../components/InteractiveEnergyOrb';

const features = [
  { number: '01', title: 'Understand', text: 'Add the appliances you use. If you do not know their wattage, start with a familiar, clearly labeled estimate.' },
  { number: '02', title: 'Plan', text: 'See an estimate of household use and identify which entries are worth checking against your routine.' },
  { number: '03', title: 'Try', text: 'Adjust hours or quantity to explore a what-if plan. A changed estimate is not a promise of savings.' },
  { number: '04', title: 'Measure', text: 'When available, compare the plan with two readings from your household meter. Meter readings are for the whole home.' },
  { number: '05', title: 'Improve', text: 'Update your plan as your habits or appliance details change, and repeat the loop.' },
];

export default function LandingPage() {
  return <Layout>
    <section className="relative overflow-hidden bg-forest-900 text-white">
      <div className="absolute -right-32 -top-32 h-96 w-96 rounded-full border-[60px] border-electric-500/10" />
      <div className="absolute bottom-0 left-1/3 h-64 w-64 rounded-full bg-electric-500/10 blur-3xl" />
      <div className="relative mx-auto grid max-w-7xl gap-12 px-4 py-14 sm:px-6 lg:grid-cols-[1.1fr_.9fr] lg:items-center lg:px-8 lg:py-20">
        <div>
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-electric-500/30 bg-electric-500/10 px-3 py-1.5 text-xs font-semibold text-electric-400"><span className="h-2 w-2 rounded-full bg-electric-400" />Free household energy tool</div>
          <h1 className="max-w-3xl text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-6xl">Make sense of home power.<br /><span className="text-electric-400">Keep improving your plan.</span></h1>
          <p className="mt-6 max-w-xl text-base leading-7 text-emerald-50/75 sm:text-lg">PowerCircle helps you understand what your household may use, try practical what-if plans, and compare with whole-home meter readings when available. Then adjust and repeat.</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link to="/energy-planner" className="btn-electric !px-6 !py-3">Open the energy planner <span>→</span></Link>
            <Link to="/about" className="inline-flex items-center justify-center rounded-xl border border-white/20 px-6 py-3 text-sm font-semibold text-white hover:bg-white/10">How it works</Link>
          </div>
          <p className="mt-4 text-xs text-emerald-100/60">No login needed for planning · Optional Testnet proof · No payments</p>
        </div>
        <div className="relative mx-auto min-h-[360px] w-full max-w-lg sm:min-h-[420px]">
          <InteractiveEnergyOrb className="absolute inset-x-0 top-0 h-[360px] sm:h-[420px]" />
          <div className="energy-panel absolute inset-x-2 bottom-0 z-10 rounded-3xl p-5 sm:inset-x-5 sm:p-6">
            <div className="flex items-center justify-between gap-4">
              <div><p className="energy-kicker text-xs font-bold uppercase tracking-widest">Your PowerCircle loop</p><p className="mt-1 text-xs text-slate-500">Understand · plan · measure · improve</p></div>
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-electric-500/15 text-xl text-forest-700" aria-hidden="true">ϟ</span>
            </div>
            <div className="mt-5 space-y-3">
              {[['Understand', 'List the appliances you use'], ['Plan and try', 'Explore changes to hours and quantity'], ['Measure', 'Compare whole-home meter readings'], ['Improve', 'Update your plan and repeat']].map(([title, description]) => <div key={title} className="energy-plan-row flex items-center gap-3 rounded-2xl p-3 text-slate-900 sm:p-4"><span className="h-2 w-2 rounded-full bg-electric-500" /><div><p className="text-sm font-bold">{title}</p><p className="mt-0.5 text-xs text-slate-500">{description}</p></div></div>)}
            </div>
            <Link to="/energy-planner" className="mt-5 flex items-center justify-between border-t border-white/10 pt-4 text-sm font-bold text-forest-700">Start with your own numbers <span className="text-electric-600">→</span></Link>
          </div>
        </div>
      </div>
    </section>
    <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
      <div className="max-w-2xl"><p className="text-xs font-bold uppercase tracking-[0.18em] text-electric-600">The PowerCircle loop</p><h2 className="mt-3 text-3xl font-extrabold tracking-tight text-forest-900 sm:text-4xl">A simple cycle for managing home energy.</h2><p className="mt-4 text-sm leading-7 text-slate-500">Start with what you know, explore a plan, compare with your whole-home meter when possible, then update your picture. Estimates are not live appliance measurements, live tariffs, guaranteed supply, or professional equipment sizing.</p></div>
      <div className="mt-9 grid gap-5 sm:grid-cols-2 xl:grid-cols-5">{features.map((feature) => <article key={feature.number} data-ui-card className="rounded-2xl border border-slate-200 bg-white p-6"><span className="text-sm font-black text-electric-600">{feature.number}</span><h3 className="mt-4 text-lg font-bold text-forest-900">{feature.title}</h3><p className="mt-2 text-sm leading-6 text-slate-500">{feature.text}</p></article>)}</div>
      <div className="mt-10 rounded-3xl bg-forest-50 p-6 sm:flex sm:items-center sm:justify-between sm:gap-8 sm:p-8"><div><h2 className="text-xl font-extrabold text-forest-900">Start with what you know.</h2><p className="mt-2 text-sm leading-6 text-slate-600">Add appliances, enter your own tariff if you have it, and compare against meter readings when available.</p></div><Link to="/energy-planner" className="btn-primary mt-5 inline-flex shrink-0 sm:mt-0">Use the free planner →</Link></div>
    </section>
  </Layout>;
}
