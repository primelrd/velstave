import { Check, ArrowRight, ChevronDown, AudioWaveform, Piano, Drum, SlidersHorizontal, Spline, Download, Database, Mic, Gauge } from 'lucide-react';
import SiteLayout from './Layout.jsx';
import { Link } from '../router.jsx';

const FEATURES = [
  [AudioWaveform, 'Unlimited audio tracks', 'Import WAV, MP3 and OGG by dragging them in, see real waveforms, split, trim, loop and fade.'],
  [Mic, 'Microphone recording', 'Record onto any audio track with a one-bar count-in and optional input monitoring.'],
  [Piano, 'Piano roll and synth', 'Draw, move and resize notes; play from your computer keys or a MIDI keyboard into a polyphonic synth.'],
  [Drum, 'Step sequencer', 'A 16 or 32 step drum machine with kick, snare, hats, clap and percussion, all synthesized live.'],
  [SlidersHorizontal, 'Mixer and effects', 'Faders, pan, mute, solo and meters, plus EQ, compressor, overdrive, delay and reverb on every track.'],
  [Spline, 'Automation', 'Draw volume and pan curves right on the timeline.'],
  [Database, 'Offline saving', 'Save songs as .velstave files on your computer, with every recording inside. Autosave keeps a recovery copy.'],
  [Download, 'WAV export', 'Bounce the whole song or the cycle range to a 16-bit WAV file.'],
  [Gauge, 'Mastering', 'A hands-on mastering chain for finished mixes, with before/after comparison.'],
];

const FAQ = [
  ['Is everything really free?', 'Yes. There is one version of Velstave and every feature is in it. There are no tiers, trials, locked presets or upgrade prompts.'],
  ['Do I need an account?', 'No. Open the studio and start making music straight away. There are no profiles, subscriptions or paid features.'],
  ['Where are my songs stored?', 'On your computer. Velstave autosaves inside the app, and Save writes a .velstave project file wherever you choose, including every imported and recorded sound. Nothing is uploaded.'],
  ['Does it use any automatic or generated music?', 'No. Nothing is generated for you and nothing makes decisions on your behalf. Every note, clip, fader and knob does exactly what you set.'],
  ['Which computers are supported?', 'Windows 10 and 11 (64-bit) today. macOS and Linux builds are prepared but not released yet.'],
  ['Does it need the internet?', 'No. Instruments, effects, recording, saving and export all work offline once Velstave is installed.'],
];

export default function Membership() {
  return (
    <SiteLayout>
      <section className="relative overflow-hidden bg-ink pb-20 pt-32 text-white md:pt-40">
        <div className="pointer-events-none absolute right-0 top-10 h-[500px] w-[500px] rounded-full bg-teal/20 blur-3xl" />
        <div className="relative mx-auto max-w-[1312px] px-4 md:px-8 xl:px-0">
          <h1 className="max-w-3xl text-[32px] font-bold leading-[1.1] tracking-tight md:text-5xl xl:text-[64px]">
            Everything is free. <span className="text-teal">For everyone.</span>
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-white/75 md:text-lg">
            No memberships, no tiers, no badges. Every tool in Velstave is included the moment you open it, and it stays that way.
          </p>
          <Link to="/download" className="mt-8 inline-flex items-center gap-2 rounded-full bg-teal px-6 py-3 text-base font-bold text-ink hover:bg-teal-strong">
            Download Velstave <ArrowRight size={18} />
          </Link>
        </div>
      </section>

      <section className="bg-deck py-20 text-white md:py-[120px]">
        <div className="mx-auto max-w-[1312px] px-4 md:px-8 xl:px-0">
          <div className="mx-auto max-w-[640px] text-center">
            <h2 className="text-[32px] font-bold leading-tight tracking-tight md:text-[40px]">What you get</h2>
            <p className="mt-4 text-base text-white/70 md:text-lg">The complete list. There is no second column.</p>
          </div>
          <div className="mt-12 overflow-hidden rounded-2xl border border-line">
            {FEATURES.map(([Icon, title, text], i) => (
              <div key={title} className={`flex items-start gap-4 px-5 py-5 md:items-center md:px-8 ${i % 2 ? 'bg-panel/60' : 'bg-panel'}`}>
                <Icon size={22} className="mt-0.5 shrink-0 text-teal md:mt-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-base font-bold">{title}</div>
                  <div className="mt-1 text-sm text-mute">{text}</div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-teal/15 px-3 py-1 text-xs font-bold text-teal">
                  <Check size={14} /> Included
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[860px] px-4 py-20 md:py-[120px]">
        <h2 className="text-center text-[32px] font-bold tracking-tight md:text-[40px]">Questions</h2>
        <div className="mt-10 divide-y divide-[#4066801f] border-y border-[#4066801f]">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-bold [&::-webkit-details-marker]:hidden">
                {q}
                <ChevronDown size={20} className="shrink-0 text-[#111c2ea3] transition-transform group-open:rotate-180" />
              </summary>
              <p className="mt-3 text-[15px] leading-relaxed text-[#4a5568]">{a}</p>
            </details>
          ))}
        </div>
      </section>
    </SiteLayout>
  );
}
