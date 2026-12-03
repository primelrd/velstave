import { ArrowRight, Zap, Infinity as InfinityIcon, ShieldCheck, Mic, Grid3x3, SlidersHorizontal, Download, Play, Gauge, Keyboard } from 'lucide-react';
import SiteLayout from './Layout.jsx';
import { Link } from '../router.jsx';
import { previewDrums, previewSynth } from './preview.js';

function StudioMock() {
  const lanes = [
    { color: '#2dd4bf', blocks: [[2, 30], [34, 30], [66, 30]], kind: 'steps' },
    { color: '#38bdf8', blocks: [[2, 46], [50, 46]], kind: 'notes' },
    { color: '#a78bfa', blocks: [[18, 60]], kind: 'wave' },
    { color: '#f59e0b', blocks: [[2, 22], [50, 34]], kind: 'wave' },
  ];
  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-deck shadow-[0_30px_80px_-20px_rgba(15,118,110,0.45)]" aria-hidden="true">
      <div className="flex items-center gap-2 border-b border-line bg-panel px-4 py-2.5">
        <span className="h-2.5 w-2.5 rounded-full bg-rec/80" />
        <span className="h-2.5 w-2.5 rounded-full bg-amber/80" />
        <span className="h-2.5 w-2.5 rounded-full bg-teal/80" />
        <div className="mx-auto flex items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-teal text-ink"><Play size={12} fill="currentColor" /></span>
          <span className="rounded-md border border-line bg-ink px-3 py-1 font-mono text-xs text-teal">3.2.40</span>
          <span className="rounded-md border border-line bg-ink px-2 py-1 font-mono text-xs text-mute">110 BPM</span>
        </div>
      </div>
      <div className="relative">
        {lanes.map((lane, i) => (
          <div key={i} className="flex h-14 border-b border-line-soft">
            <div className="flex w-24 shrink-0 items-center gap-2 border-r border-line bg-panel px-3 sm:w-32">
              <span className="h-2 w-2 rounded-full" style={{ background: lane.color }} />
              <span className="h-1.5 w-12 rounded bg-line" />
            </div>
            <div className="relative flex-1">
              {lane.blocks.map(([l, w], j) => (
                <div key={j} className="absolute top-1.5 bottom-1.5 overflow-hidden rounded-md border border-black/30" style={{ left: `${l}%`, width: `${w}%`, background: `${lane.color}33` }}>
                  <div className="h-2" style={{ background: `${lane.color}bb` }} />
                  {lane.kind === 'wave' && (
                    <svg className="h-[calc(100%-8px)] w-full" preserveAspectRatio="none" viewBox="0 0 100 20">
                      <path d={Array.from({ length: 50 }, (_, k) => `M${k * 2} ${10 - Math.abs(Math.sin(k * 1.7 + j) * 8)} V${10 + Math.abs(Math.sin(k * 1.3 + i) * 8)}`).join(' ')} stroke={lane.color} strokeWidth="1" />
                    </svg>
                  )}
                  {lane.kind === 'steps' && (
                    <div className="flex h-[calc(100%-8px)] items-center gap-[6%] px-[4%]">
                      {Array.from({ length: 8 }, (_, k) => (
                        <span key={k} className="h-3 flex-1 rounded-sm" style={{ background: lane.color, opacity: k % 2 ? 0.4 : 0.9 }} />
                      ))}
                    </div>
                  )}
                  {lane.kind === 'notes' && (
                    <div className="relative h-[calc(100%-8px)]">
                      {[[5, 60], [25, 30], [45, 70], [65, 40], [82, 20]].map(([x, y], k) => (
                        <span key={k} className="absolute h-1.5 w-[14%] rounded-sm" style={{ left: `${x}%`, top: `${y}%`, background: lane.color }} />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
        <div className="absolute bottom-0 top-0 w-px bg-teal shadow-[0_0_8px_#2dd4bf]" style={{ left: '58%' }} />
      </div>
      <div className="flex items-end gap-3 bg-panel px-4 py-3">
        {[0.7, 0.45, 0.85, 0.6, 0.35, 0.75].map((h, i) => (
          <div key={i} className="flex flex-1 flex-col items-center gap-1">
            <div className="flex h-14 w-full items-end gap-1">
              <div className="flex h-full w-1/2 flex-col justify-end rounded-sm bg-line">
                <div className="rounded-sm bg-gradient-to-t from-teal-strong to-teal" style={{ height: `${h * 100}%` }} />
              </div>
              <div className="w-1/2 rounded-sm bg-raised" />
            </div>
            <span className="h-1 w-6 rounded bg-line" />
          </div>
        ))}
      </div>
    </div>
  );
}

const SOUNDS = [
  { name: 'Four on the floor', kind: 'Drum kit', color: '#2dd4bf', play: () => previewDrums([['kick', 0], ['hat', 1], ['kick', 2], ['clap', 2], ['hat', 3], ['kick', 4], ['hat', 5], ['kick', 6], ['clap', 6], ['openhat', 7]]) },
  { name: 'Boom bap', kind: 'Drum kit', color: '#f59e0b', play: () => previewDrums([['kick', 0], ['hat', 1], ['snare', 2], ['hat', 3], ['kick', 3.5], ['kick', 4], ['hat', 5], ['snare', 6], ['perc', 7]]) },
  { name: 'Velvet pad', kind: 'Synth preset', color: '#a78bfa', play: () => previewSynth('Velvet Pad', [[57, 0, 1.4], [60, 0, 1.4], [64, 0, 1.4]]) },
  { name: 'Clean pluck', kind: 'Synth preset', color: '#38bdf8', play: () => previewSynth('Clean Pluck', [[69, 0, 0.15], [72, 0.15, 0.15], [76, 0.3, 0.15], [79, 0.45, 0.3]]) },
  { name: 'Warm sub bass', kind: 'Synth preset', color: '#fb7185', play: () => previewSynth('Warm Sub Bass', [[33, 0, 0.4], [33, 0.5, 0.2], [36, 0.8, 0.5]]) },
];

const SHORTCUTS = [
  ['Space', 'Play / pause'],
  ['Enter', 'Stop (twice: back to the start)'],
  ['R', 'Record onto the armed track'],
  ['C', 'Cycle the loop range on or off'],
  ['S', 'Split the selected clip at the playhead'],
  ['Ctrl + D', 'Duplicate the selected clip'],
  ['Delete', 'Delete the selected clip or note'],
  ['Ctrl + Z / Ctrl + Shift + Z', 'Undo / redo'],
  ['Ctrl + S', 'Save the project file'],
  ['Ctrl + O', 'Open a project file'],
  ['A – K (with Keys on)', 'Play notes; Z / X change octave'],
];

export default function Home() {
  return (
    <SiteLayout>
      {/* hero */}
      <section className="relative overflow-hidden bg-ink pb-20 pt-32 text-white md:pb-28 md:pt-40">
        <div className="pointer-events-none absolute -right-40 -top-40 h-[620px] w-[620px] rounded-full bg-teal/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-60 left-10 h-[420px] w-[420px] rounded-full bg-sky-500/10 blur-3xl" />
        <div className="relative mx-auto grid max-w-[1312px] items-center gap-14 px-4 md:px-8 lg:grid-cols-[1fr_1.15fr] xl:px-0">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-teal/40 bg-teal/10 px-3 py-1 text-xs font-semibold text-teal">
              Free · Private · Works offline
            </span>
            <h1 className="mt-6 text-[32px] font-bold leading-[1.1] tracking-tight md:text-5xl xl:text-[64px]">
              Your whole studio,<br className="hidden sm:block" /> on your own computer.
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-white/75 md:text-lg">
              Velstave is a desktop music studio. Record, sequence, mix and export full songs with multi-track audio, a piano roll, a step sequencer, real effects and a WAV bounce. No account, no uploads, no paywall.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/download" className="inline-flex items-center gap-2 rounded-full bg-teal px-6 py-3 text-base font-bold text-ink hover:bg-teal-strong">
                <Download size={18} /> Download Velstave
              </Link>
              <Link to="/download#help" className="inline-flex items-center gap-2 rounded-full border border-white/25 px-6 py-3 text-base font-semibold text-white hover:border-white/60">
                How it works <ArrowRight size={18} />
              </Link>
            </div>
          </div>
          <StudioMock />
        </div>
      </section>

      {/* facts strip */}
      <section className="bg-paper">
        <div className="mx-auto grid max-w-[1312px] grid-cols-2 gap-px px-4 py-10 md:grid-cols-4 md:px-8 xl:px-0">
          {[
            ['0', 'accounts to create'],
            ['0', 'bytes uploaded'],
            ['100%', 'of features free'],
            ['∞', 'tracks per song'],
          ].map(([big, small]) => (
            <div key={small} className="px-2 py-3 text-center">
              <div className="text-3xl font-bold text-teal-deep md:text-[40px]">{big}</div>
              <div className="mt-1 text-sm text-[#4a5568]">{small}</div>
            </div>
          ))}
        </div>
      </section>

      {/* creation for all */}
      <section id="how" className="mx-auto max-w-[1312px] px-4 pt-[120px] text-center md:px-8 xl:px-0">
        <h2 className="text-[32px] font-bold tracking-tight md:text-[40px]">Everything you need to finish a song.</h2>
        <p className="mx-auto mt-4 max-w-[640px] text-base leading-relaxed text-[#4a5568] md:text-lg">
          Start with a beat, play a bassline on your keyboard, sing over it, then mix and bounce. Every tool is manual and does exactly what you tell it to.
        </p>
        <div className="mx-auto mt-14 grid max-w-[1100px] gap-4 text-left sm:grid-cols-2 lg:grid-cols-4">
          {[
            [Mic, 'Record', 'Capture your mic or interface straight onto audio tracks, with a count-in and live monitoring.'],
            [Grid3x3, 'Sequence', 'Draw notes in the piano roll or program a 16-step drum pattern. Play from your keys or a MIDI keyboard.'],
            [SlidersHorizontal, 'Mix', 'Faders, pan, mute, solo, meters, an effects chain on every track, and volume and pan automation.'],
            [Download, 'Export', 'Bounce the finished song to a real WAV file, rendered offline with every effect and fade.'],
          ].map(([Icon, title, text]) => (
            <div key={title} className="rounded-2xl border border-[#e2e8f0] bg-white p-6 shadow-[0_0_4px_#0000000f,0_4px_8px_#0000000f]">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-teal/15 text-teal-deep"><Icon size={22} /></span>
              <h3 className="mt-4 text-xl font-bold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#4a5568]">{text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* three pillars */}
      <section className="mx-auto max-w-[1312px] px-4 py-20 md:px-8 xl:px-0">
        <div className="grid gap-12 text-center md:grid-cols-3">
          {[
            [Zap, 'Fast', 'Opens straight into the studio. No sign-in, no loading screens, no waiting for a server.'],
            [InfinityIcon, 'Unlimited', 'As many tracks, clips and songs as your computer can handle. No caps, no tiers.'],
            [ShieldCheck, 'Private', 'Songs and recordings are saved as files on your computer. They never leave your machine.'],
          ].map(([Icon, title, text]) => (
            <div key={title} className="mx-auto max-w-sm">
              <Icon size={44} strokeWidth={1.6} className="mx-auto text-teal-deep" />
              <h3 className="mt-5 text-2xl font-bold">{title}</h3>
              <p className="mt-3 text-base leading-relaxed text-[#4a5568]">{text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* mastering teaser */}
      <section className="bg-paper py-20 md:py-[120px]">
        <div className="mx-auto grid max-w-[1312px] items-center gap-12 px-4 md:px-8 lg:grid-cols-2 xl:px-0">
          <div>
            <span className="inline-flex items-center gap-2 text-sm font-bold text-teal-deep"><Gauge size={18} /> Velstave Mastering</span>
            <h2 className="mt-4 text-[32px] font-bold leading-tight tracking-tight md:text-[40px]">Finish your track with your own ears.</h2>
            <p className="mt-4 max-w-[552px] text-base leading-relaxed text-[#4a5568] md:text-lg">
              Load a mix, shape it with a three-band EQ, glue compressor, stereo width and a brick-wall limiter, compare before and after, and download the result. You set every knob.
            </p>
            <Link to="/mastering" className="mt-8 inline-flex items-center gap-2 rounded-full bg-slate-ink px-6 py-3 text-base font-bold text-white hover:bg-black">
              Try mastering <ArrowRight size={18} />
            </Link>
          </div>
          <div className="rounded-2xl bg-deck p-5 text-white shadow-2xl">
            <div className="flex items-center justify-between text-sm">
              <span className="inline-flex items-center gap-2 font-semibold"><span className="grid h-7 w-7 place-items-center rounded-full bg-teal text-ink"><Play size={12} fill="currentColor" /></span> my-mix.wav</span>
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs">Before / <b className="text-teal">After</b></span>
            </div>
            <svg className="mt-5 h-28 w-full" viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden="true">
              {Array.from({ length: 100 }, (_, k) => {
                const a = 4 + Math.abs(Math.sin(k * 0.37) * 10 + Math.sin(k * 1.9) * 5);
                return <rect key={k} x={k * 2} y={20 - a} width="1.2" height={a * 2} fill="#2dd4bf" opacity={0.9} />;
              })}
            </svg>
            <div className="mt-5 grid grid-cols-4 gap-2">
              {['Low', 'Mid', 'High', 'Ceiling'].map((l, i) => (
                <div key={l} className="rounded-lg border border-line bg-panel p-3 text-center">
                  <div className="mx-auto h-10 w-10 rounded-full border-4 border-line" style={{ borderTopColor: '#2dd4bf', transform: `rotate(${i * 50 - 40}deg)` }} />
                  <div className="mt-2 text-[11px] text-mute">{l}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* sounds */}
      <section id="sounds" className="bg-black py-20 text-white md:py-20">
        <div className="mx-auto max-w-[1312px] px-4 md:px-8 xl:px-0">
          <div className="mx-auto max-w-[640px] text-center">
            <h2 className="text-[32px] font-bold leading-tight tracking-tight md:text-[40px]">Sounds made on the spot.</h2>
            <p className="mt-4 text-base text-white/70 md:text-lg">
              Every drum and synth is synthesized live with the Web Audio API — no sample packs to buy or download. Click a card to hear it.
            </p>
          </div>
          <div className="mt-12 grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-5">
            {SOUNDS.map((s) => (
              <button
                type="button"
                key={s.name}
                onClick={s.play}
                className="group text-left"
                aria-label={`Play the ${s.name} preview`}
              >
                <div className="relative aspect-square overflow-hidden rounded-xl" style={{ background: `radial-gradient(circle at 30% 25%, ${s.color}, #0c1424 75%)` }}>
                  <svg className="absolute inset-x-0 bottom-0 h-1/2 w-full opacity-60" viewBox="0 0 100 50" preserveAspectRatio="none" aria-hidden="true">
                    <path d={`M0 25 ${Array.from({ length: 20 }, (_, k) => `Q ${k * 5 + 2.5} ${k % 2 ? 5 : 45} ${k * 5 + 5} 25`).join(' ')}`} stroke="#fff" strokeWidth="1.2" fill="none" />
                  </svg>
                  <span className="absolute bottom-3 right-3 grid h-11 w-11 place-items-center rounded-full bg-white text-ink shadow-lg transition-transform group-hover:scale-110">
                    <Play size={18} fill="currentColor" className="translate-x-[1px]" />
                  </span>
                </div>
                <div className="mt-3 text-sm font-bold">{s.name}</div>
                <div className="text-xs text-white/55">{s.kind}</div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* shortcuts */}
      <section id="shortcuts" className="mx-auto max-w-[1312px] px-4 py-20 md:px-8 md:py-[120px] xl:px-0">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr]">
          <div>
            <Keyboard size={40} strokeWidth={1.6} className="text-teal-deep" />
            <h2 className="mt-4 text-[32px] font-bold leading-tight tracking-tight md:text-[40px]">Keyboard shortcuts</h2>
            <p className="mt-4 max-w-md text-base leading-relaxed text-[#4a5568] md:text-lg">The studio is built to keep your hands on the keys. These work whenever you're not typing in a text box.</p>
          </div>
          <dl className="grid gap-2 sm:grid-cols-2">
            {SHORTCUTS.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-3 rounded-xl border border-[#e2e8f0] px-4 py-3">
                <dt className="text-sm text-[#4a5568]">{v}</dt>
                <dd className="shrink-0 rounded-md bg-paper px-2 py-1 font-mono text-xs font-semibold">{k}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* join */}
      <section className="relative overflow-hidden bg-deck py-24 text-center text-white md:py-[120px]">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(45,212,191,0.25),transparent_60%)]" />
        <div className="relative mx-auto max-w-[640px] px-4">
          <h2 className="text-[32px] font-bold leading-tight tracking-tight md:text-[40px]">Your next song starts in one click.</h2>
          <p className="mt-4 text-base text-white/70 md:text-lg">Install Velstave, pick the starter beat, press play, then make it yours.</p>
          <Link to="/download" className="mt-8 inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-base font-bold text-ink hover:bg-paper">
            <Download size={18} /> Download Velstave
          </Link>
        </div>
      </section>
    </SiteLayout>
  );
}
