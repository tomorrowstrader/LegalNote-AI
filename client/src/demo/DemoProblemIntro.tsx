import {
  Phone,
  FileCheck,
  AlertCircle,
  Shield,
  FileQuestion,
  Brain,
  ArrowRight,
  CheckCircle,
  Scale,
  Users,
  FileText,
} from "lucide-react";

import type { ComponentType } from "react";

/**
 * The problem cards that open the showroom walkthrough. They run as the
 * first steps of the tour itself (see DemoTour), over the live dashboard,
 * rather than as separate plain pages before the showroom loads.
 */
export interface IntroCard {
  headline: string;
  subtext: string;
  visual?: ComponentType;
  cta?: string;
}

const SLIDES = [
  {
    id: 1,
    headline: "Every undocumented client interaction is a regulatory exposure.",
    subtext:
      "SRA expectations are that the advice you give is properly recorded. If you can't produce the record when it's asked for, the file is hard to defend.",
  },
  {
    id: 2,
    headline: "When a client challenges your advice, what is your evidence?",
    subtext:
      "A PI claim without a timestamped, auditable attendance note is very difficult to defend. Your insurer will ask for the advice trail before anything else.",
  },
  {
    id: 3,
    headline:
      "Writing up after every meeting takes real effort.",
    subtext:
      "For neurodivergent solicitors, and for anyone carrying a full caseload, writing up after every meeting is a well-known barrier. Taking it off their plate is good practice.",
  },
  {
    id: 4,
    headline:
      "Compliance gaps, defensibility gaps and staff welfare gaps, all from the same missing document.",
    subtext:
      "One missing note can leave the client, the solicitor and the firm without a record when it matters.",
  },
  {
    id: 5,
    headline: "Every session documented. Every record attributable.",
    subtext: "A short walkthrough of a demo matter in your practice area.",
  },
];

function Slide1Visual() {
  const rows = [
    { label: "Initial consultation, 12 Jan", documented: true },
    { label: "Follow-up call, 19 Jan", documented: true },
    { label: "Counsel advice, 26 Jan", documented: true },
    { label: "Client update, 2 Feb", documented: true },
    { label: "Settlement discussion, 9 Feb", documented: false },
  ];
  return (
    <div className="flex flex-col gap-2 w-full max-w-sm mx-auto">
      {rows.map((row, i) => (
        <div key={i} className="flex items-center gap-3 px-3 py-2 rounded-md bg-white/5">
          <Phone className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
          <span className="text-xs text-muted-foreground flex-1 truncate">{row.label}</span>
          {row.documented ? (
            <div className="flex items-center gap-1.5">
              <FileCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-xs text-emerald-400">Documented</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-red-400" />
              <span className="text-xs text-red-400">No record</span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Slide2Visual() {
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex items-end gap-6">
        <div className="relative">
          <Shield className="w-16 h-16 text-muted-foreground/40" />
          <div className="absolute bottom-0 left-0 right-0 h-1/2 bg-red-500/20 rounded-b-full" />
          <AlertCircle className="absolute -bottom-1 -right-1 w-5 h-5 text-red-400" />
        </div>
        <FileQuestion className="w-10 h-10 text-muted-foreground/40" />
      </div>
      <div className="flex gap-2 flex-wrap justify-center">
        {["SRA inspection", "PI claim", "Court disclosure"].map((label) => (
          <span
            key={label}
            className="px-2.5 py-1 rounded-md text-xs font-medium bg-red-500/15 text-red-400 border border-red-500/20"
          >
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

function Slide3Visual() {
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex items-center gap-4">
        <div className="flex flex-col items-center gap-1">
          <Brain className="w-12 h-12 text-muted-foreground/50" />
          <span className="text-xs text-muted-foreground">Manual effort</span>
        </div>
        <ArrowRight className="w-6 h-6 text-muted-foreground/40" />
        <div className="flex flex-col items-center gap-1">
          <CheckCircle className="w-12 h-12 text-emerald-400/80" />
          <span className="text-xs text-emerald-400">Note ready</span>
        </div>
      </div>
      <p className="text-xs text-muted-foreground/60 text-center max-w-xs">
        From the meeting to a note you review and adopt
      </p>
    </div>
  );
}

function Slide4Visual() {
  const pillars = [
    { icon: Scale, label: "SRA" },
    { icon: Shield, label: "PI Insurer" },
    { icon: Users, label: "Your Team" },
  ];
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex gap-6">
        {pillars.map(({ icon: Icon, label }) => (
          <div key={label} className="flex flex-col items-center gap-1.5">
            <div className="relative">
              <Icon className="w-8 h-8 text-muted-foreground/50" />
              <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-amber-500 flex items-center justify-center">
                <AlertCircle className="w-2.5 h-2.5 text-amber-950" />
              </span>
            </div>
            <span className="text-xs text-muted-foreground">{label}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-col items-center gap-1">
        <div className="w-px h-5 bg-muted-foreground/20" />
        <FileText className="w-8 h-8 text-muted-foreground/50" />
        <span className="text-xs text-muted-foreground">Missing attendance note</span>
      </div>
    </div>
  );
}

export const INTRO_CARDS: IntroCard[] = SLIDES.map((slide, i) => ({
  headline: slide.headline,
  subtext: slide.subtext,
  visual: [Slide1Visual, Slide2Visual, Slide3Visual, Slide4Visual][i],
  cta: i === SLIDES.length - 1 ? "Show me how" : undefined,
}));
