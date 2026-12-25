import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

type Video = {
  id: string;
  title: string;
  topic: string;
  note: string;
};

const videos: Record<string, Video> = {
  solar: {
    id: 'xIg05yoWKIQ',
    title: 'How Do Solar Panels Make Electricity?',
    topic: 'Solar power · quick explainer',
    note: 'A short animation about turning sunlight into usable electricity.',
  },
  battery: {
    id: 'o_KgpABBWzI',
    title: 'How Do Batteries Work?',
    topic: 'Battery storage · quick explainer',
    note: 'A one-minute introduction to how batteries store and release energy.',
  },
  grid: {
    id: 'Lz6WgIP9250',
    title: 'How the Electrical Grid Really Works',
    topic: 'Electricity networks · quick explainer',
    note: 'A short look at the network that moves electricity to communities.',
  },
};

function chooseVideo(pathname: string): Video {
  if (pathname === '/' || pathname.startsWith('/marketplace') || pathname.startsWith('/providers/')) return videos.solar;
  if (pathname === '/about' || pathname.startsWith('/requests') || pathname.includes('subscriptions')) return videos.grid;
  return videos.battery;
}

export function ElectricityVideoGuide() {
  const { pathname } = useLocation();
  const video = chooseVideo(pathname);
  const [playing, setPlaying] = useState(false);

  return <section aria-label="Electricity video guide" className="mx-auto my-10 max-w-7xl px-4 sm:px-6 lg:px-8">
    <div className="overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-forest-900 via-forest-900 to-slate-900 text-white shadow-lg shadow-slate-950/10">
      <div className="grid items-center gap-6 p-5 sm:p-7 md:grid-cols-[minmax(0,1fr)_minmax(280px,0.85fr)] lg:gap-10 lg:p-9">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-electric-400">PowerCircle · short energy guide</p>
          <h2 className="mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl">{video.title}</h2>
          <p className="mt-2 text-sm font-semibold text-emerald-100/80">{video.topic}</p>
          <p className="mt-3 max-w-xl text-sm leading-6 text-emerald-50/70">{video.note} A little energy know-how makes it easier to compare electricity options.</p>
          <p className="mt-4 text-xs text-emerald-50/50">External video hosted on YouTube. It loads only when you choose to play.</p>
        </div>
        <div className="relative aspect-video overflow-hidden rounded-2xl border border-white/15 bg-[radial-gradient(ellipse_at_70%_25%,rgba(89,199,124,.3),transparent_42%),linear-gradient(135deg,#102b1d,#101a20)]">
          {playing ? <iframe className="absolute inset-0 h-full w-full" src={`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0`} title={video.title} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen /> : <div className="absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
            <div aria-hidden="true" className="mb-3 grid h-14 w-14 place-items-center rounded-full border border-electric-300/50 bg-electric-400/15 text-electric-500 shadow-[0_0_35px_rgba(89,199,124,.2)]"><svg viewBox="0 0 24 24" className="h-7 w-7 fill-current"><path d="M8 5.8c0-.8.9-1.3 1.6-.9l9.1 5.2a1 1 0 0 1 0 1.8l-9.1 5.2a1.05 1.05 0 0 1-1.6-.9V5.8Z" /></svg></div>
            <button type="button" onClick={() => setPlaying(true)} className="rounded-full bg-electric-400 px-5 py-2.5 text-sm font-bold text-forest-950 transition hover:bg-electric-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Play short video</button>
            <a className="mt-3 text-xs font-semibold text-emerald-100/70 underline decoration-white/30 underline-offset-4 hover:text-white" href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noreferrer">Open on YouTube</a>
          </div>}
        </div>
      </div>
    </div>
  </section>;
}
