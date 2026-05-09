import type { ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  Binary,
  Braces,
  Database,
  Gauge,
  Layers3,
  Orbit,
  Radar,
  Satellite,
  ShieldCheck,
  TerminalSquare,
  Waves,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Area,
  AreaChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar as RadarShape,
  RadarChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";

// Types & Data
import { FeatureType } from "./types";
import { observations, features, siteAttributes } from "./data";


const featureMeta: Record<FeatureType, { label: string; color: string; risk: number }> = {
  Buried_Boulder: { label: "Buried Boulder", color: "#ef4444", risk: 92 },
  Bedrock: { label: "Shallow Bedrock", color: "#f87171", risk: 72 },
  Water_Ice: { label: "Water Ice", color: "#22c55e", risk: 18 },
  Void: { label: "Possible Void", color: "#3b82f6", risk: 68 },
  Regolith_Discontinuity: { label: "Regolith Break", color: "#60a5fa", risk: 48 },
};

const sqlEvidence = [
  {
    title: "1. Site fitness with joined radar and feature data",
    query: "SELECT s.site_name, AVG(sig.cpr_value) AS avg_cpr, COUNT(f.feature_id) AS detected_features, AVG(f.confidence_score) AS model_confidence FROM Artemis_Site_Assessment s JOIN Radar_Observation r ON r.site_id = s.site_id JOIN Signal_Characteristics sig ON sig.observation_id = r.observation_id LEFT JOIN Subsurface_Feature f ON f.observation_id = r.observation_id GROUP BY s.site_name ORDER BY model_confidence DESC;",
  },
  {
    title: "2. High-risk excavation exclusions",
    query: "SELECT r.observation_id, sp.min_lat, sp.max_lat, f.feature_type, f.estimated_depth_m, f.confidence_score FROM Radar_Observation r JOIN Spatial_Reference sp ON sp.observation_id = r.observation_id JOIN Subsurface_Feature f ON f.observation_id = r.observation_id WHERE f.feature_type IN ('Buried_Boulder','Void') AND f.confidence_score >= 0.80 AND f.estimated_depth_m <= 4.0;",
  },
  {
    title: "3. ISRU opportunity ranked by signal behaviour",
    query: "SELECT s.site_name, AVG(sig.cpr_value) AS cpr, AVG(sig.dielectric_constant) AS dielectric, SUM(CASE WHEN f.feature_type = 'Water_Ice' THEN 1 ELSE 0 END) AS ice_indicators FROM Signal_Characteristics sig JOIN Radar_Observation r ON r.observation_id = sig.observation_id JOIN Artemis_Site_Assessment s ON s.site_id = r.site_id LEFT JOIN Subsurface_Feature f ON f.observation_id = r.observation_id GROUP BY s.site_name HAVING ice_indicators > 0 ORDER BY dielectric ASC, cpr ASC;",
  },
];

// Utility functions

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const clamp = (value: number, min = 0, max = 100) => Math.max(min, Math.min(max, value));
const fmt = (value: number, digits = 1) => value.toFixed(digits);

// Computed site analysis

function computeSiteAnalysis() {
  return siteAttributes.map((site) => {
    const siteObs = observations.filter((obs) => obs.site === site.name);
    const siteFeatures = features.filter((feature) => feature.site === site.name);
    const hazardLoad = siteFeatures.reduce(
      (sum, feature) => sum + featureMeta[feature.type].risk * feature.confidence * (1 + feature.diameter / 8),
      0
    );
    const hazardScore = clamp(hazardLoad / Math.max(siteObs.length, 1));
    const resourceSignal = siteObs.length ? mean(siteObs.map((obs) => obs.resourceProb * 100)) : 35;
    const engineering = mean([site.access, site.illumination, site.comms]);
    const isruScore = clamp(resourceSignal * 0.52 + engineering * 0.28 + (100 - hazardScore) * 0.2);
    const confidence = siteObs.length ? mean(siteObs.map((obs) => obs.snr * 2.9 + obs.cpr * 22)) : 50;
    return {
      ...site,
      observations: siteObs.length,
      features: siteFeatures.length,
      hazardScore: Math.round(hazardScore),
      isruScore: Math.round(isruScore),
      resourceSignal: Math.round(resourceSignal),
      confidence: Math.round(clamp(confidence)),
      boulders: siteFeatures.filter((f) => f.type === "Buried_Boulder").length,
      ice: siteFeatures.filter((f) => f.type === "Water_Ice").length,
    };
  }).sort((a, b) => b.isruScore - a.isruScore);
}

const siteAnalysis = computeSiteAnalysis();

const featureDistribution = Object.entries(featureMeta).map(([type, meta]) => {
  const matching = features.filter((f) => f.type === type);
  return {
    name: meta.label,
    type,
    count: matching.length,
    avgDepth: matching.length ? Number(fmt(mean(matching.map((f) => f.depth)), 2)) : 0,
    avgConfidence: matching.length ? Math.round(mean(matching.map((f) => f.confidence * 100))) : 0,
    risk: meta.risk,
    color: meta.color,
  };
});

const radarTimeline = observations.map((obs) => ({
  orbit: obs.orbit,
  site: obs.site.split(" ")[0],
  cpr: obs.cpr,
  snr: obs.snr,
  incidence: obs.incidence,
  resource: Math.round(obs.resourceProb * 100),
  roughness: Math.round(obs.roughness * 100),
  mode: obs.mode,
}));

const depthBands = [0, 1, 2, 3, 4, 5].map((floor) => {
  const band = features.filter((feature) => feature.depth >= floor && feature.depth < floor + 1);
  return {
    band: `${floor}-${floor + 1}m`,
    hazards: band.filter((f) => ["Buried_Boulder", "Bedrock", "Void"].includes(f.type)).length,
    resources: band.filter((f) => f.type === "Water_Ice").length,
    discontinuities: band.filter((f) => f.type === "Regolith_Discontinuity").length,
    meanConfidence: band.length ? Math.round(mean(band.map((f) => f.confidence * 100))) : 0,
  };
});

const modelRadar = [
  { metric: "Signal Quality", current: 84, threshold: 70 },
  { metric: "Feature Precision", current: 78, threshold: 75 },
  { metric: "Depth Stability", current: 71, threshold: 68 },
  { metric: "ISRU Recall", current: 87, threshold: 72 },
  { metric: "Hazard Recall", current: 91, threshold: 80 },
  { metric: "Spatial Coverage", current: 76, threshold: 65 },
];

const riskMatrix = siteAnalysis.map((site) => ({
  site: site.name,
  hazard: site.hazardScore,
  isru: site.isruScore,
  confidence: site.confidence,
  observations: site.observations,
}));

// Shared tooltip style for all Recharts components

const tooltipStyle = {
  background: "rgba(0,0,0,0.92)",
  border: "1px solid rgba(255,255,255,0.16)",
  color: "#e4e4e7",
  borderRadius: 0,
  fontFamily: "IBM Plex Mono, monospace",
  fontSize: 12,
};

// Reusable stat card component

function StatCard({
  label,
  value,
  caption,
  tone,
  icon: Icon,
}: {
  label: string;
  value: string;
  caption: string;
  tone: "blue" | "red" | "green";
  icon: typeof Radar;
}) {
  const toneClass =
    tone === "red"
      ? "text-red-400 border-red-500/30 bg-red-500/5"
      : tone === "green"
      ? "text-green-400 border-green-500/30 bg-green-500/5"
      : "text-blue-400 border-blue-500/30 bg-blue-500/5";

  return (
    <section className="group relative overflow-hidden border border-white/10 bg-black/70 p-5 shadow-[0_0_40px_rgba(0,0,0,0.55)] transition duration-300 hover:border-white/20">
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent" />
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.24em] text-zinc-500">{label}</p>
          <p className={`mt-4 font-mono text-3xl font-semibold ${tone === "red" ? "text-red-400" : tone === "green" ? "text-green-400" : "text-blue-400"}`}>
            {value}
          </p>
        </div>
        <div className={`border p-2 ${toneClass}`}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <p className="mt-3 text-xs leading-5 text-zinc-500">{caption}</p>
    </section>
  );
}

// Reusable panel wrapper with grid background

function Panel({
  title,
  eyebrow,
  children,
  className = "",
}: {
  title: string;
  eyebrow: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`relative overflow-hidden border border-white/10 bg-zinc-950/90 p-5 shadow-[0_24px_80px_rgba(0,0,0,0.45)] ${className}`}>
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.025)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.025)_1px,transparent_1px)] bg-[size:28px_28px]" />
      <div className="relative mb-5 flex items-start justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.28em] text-blue-400">{eyebrow}</p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-zinc-100">{title}</h2>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-600">LSIP//LIVE</span>
      </div>
      <div className="relative">{children}</div>
    </section>
  );
}

// Main dashboard component

export default function Dashboard() {
  const bestSite = siteAnalysis[0];
  const highRiskFeatures = features.filter(
    (feature) => feature.confidence >= 0.8 && ["Buried_Boulder", "Bedrock", "Void"].includes(feature.type)
  );
  const avgCpr = mean(observations.map((obs) => obs.cpr));
  const avgSNR = mean(observations.map((obs) => obs.snr));

  return (
    <main className="min-h-screen bg-black text-zinc-100 selection:bg-blue-500/30 selection:text-white">
      {/* Background gradients */}
      <div className="fixed inset-0 opacity-50 [background:radial-gradient(circle_at_20%_0%,rgba(37,99,235,0.18),transparent_35%),radial-gradient(circle_at_82%_18%,rgba(22,163,74,0.12),transparent_28%),radial-gradient(circle_at_70%_85%,rgba(220,38,38,0.13),transparent_30%),#000]" />
      <div className="fixed inset-0 opacity-[0.07] [background-image:linear-gradient(90deg,#fff_1px,transparent_1px),linear-gradient(#fff_1px,transparent_1px)] [background-size:48px_48px]" />

      <div className="relative mx-auto grid max-w-[1600px] grid-cols-1 xl:grid-cols-[86px_1fr]">

        {/* Vertical sidebar */}
        <aside className="hidden min-h-screen border-r border-white/10 bg-black/80 px-4 py-7 xl:block">
          <div className="flex h-full flex-col items-center justify-between">
            <div className="space-y-7">
              <div className="grid h-12 w-12 place-items-center border border-blue-500/40 bg-blue-500/10 text-blue-300 shadow-[0_0_30px_rgba(37,99,235,0.25)]">
                <Radar className="h-6 w-6" />
              </div>
              {[Satellite, Database, Layers3, Gauge, TerminalSquare].map((Icon, index) => (
                <div key={index} className="grid h-10 w-10 place-items-center border border-white/10 text-zinc-500 transition hover:border-blue-500/40 hover:text-blue-300">
                  <Icon className="h-4 w-4" />
                </div>
              ))}
            </div>
            <div className="rotate-180 font-mono text-[10px] uppercase tracking-[0.36em] text-zinc-700 [writing-mode:vertical-rl]">
              LSIP v1.0
            </div>
          </div>
        </aside>

        <div>
          {/* Header */}
          <header className="relative overflow-hidden border-b border-white/10 bg-black">
            <div className="absolute inset-0 bg-gradient-to-r from-black via-black/85 to-black/20" />
            <div className="relative px-5 py-8 sm:px-8 lg:px-10 lg:py-12">
              <nav className="mb-16 flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 place-items-center border border-blue-500/50 bg-blue-500/10 text-blue-300">
                    <Orbit className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-zinc-500">Artemis Mission Support</p>
                    <p className="text-sm font-semibold text-zinc-200">Lunar Subsurface Intelligence Platform</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-400">
                  <span className="border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-blue-300">{observations.length} RF passes</span>
                  <span className="border border-red-500/30 bg-red-500/10 px-3 py-2 text-red-300">{highRiskFeatures.length} high-risk returns</span>
                  <span className="border border-green-500/30 bg-green-500/10 px-3 py-2 text-green-300">{bestSite.name}</span>
                </div>
              </nav>

              <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-end">
                <div>
                  <p className="mb-4 font-mono text-xs uppercase tracking-[0.34em] text-blue-300">
                    RF Radar / CNN Feature Detection / ISRU Decision Intelligence
                  </p>
                  <h1 className="max-w-5xl text-5xl font-semibold leading-[0.95] tracking-[-0.06em] text-white sm:text-7xl lg:text-8xl">
                    LRO Mini-RF subsurface data processing and risk assessment.
                  </h1>
                  <p className="mt-6 max-w-3xl text-base leading-8 text-zinc-300 sm:text-lg">
                    Converts LRO Mini-RF radar observations into excavation risk, subsurface feature confidence, water-ice opportunity and site-selection intelligence for Artemis planning.
                  </p>
                </div>

                {/* Best site decision card */}
                <div className="border border-white/10 bg-black/70 p-5 backdrop-blur">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <span className="font-mono text-[10px] uppercase tracking-[0.26em] text-zinc-500">Decision Output</span>
                    <ShieldCheck className="h-4 w-4 text-green-400" />
                  </div>
                  <div className="mt-5 grid grid-cols-3 gap-3 text-center">
                    <div className="border border-green-500/20 bg-green-500/5 p-4">
                      <p className="font-mono text-2xl text-green-400">{bestSite.isruScore}</p>
                      <p className="mt-1 text-[10px] uppercase tracking-[0.18em] text-zinc-500">ISRU</p>
                    </div>
                    <div className="border border-red-500/20 bg-red-500/5 p-4">
                      <p className="font-mono text-2xl text-red-400">{bestSite.hazardScore}</p>
                      <p className="mt-1 text-[10px] uppercase tracking-[0.18em] text-zinc-500">Hazard</p>
                    </div>
                    <div className="border border-blue-500/20 bg-blue-500/5 p-4">
                      <p className="font-mono text-2xl text-blue-400">{bestSite.confidence}</p>
                      <p className="mt-1 text-[10px] uppercase tracking-[0.18em] text-zinc-500">Confidence</p>
                    </div>
                  </div>
                  <p className="mt-5 font-mono text-sm text-zinc-300">
                    Recommended priority: <span className="text-green-300">{bestSite.name}</span>
                  </p>
                </div>
              </div>
            </div>
          </header>

          {/* Stat cards row */}
          <section className="grid gap-px border-b border-white/10 bg-white/10 p-px sm:grid-cols-2 xl:grid-cols-4">
            <StatCard icon={Satellite} tone="blue" label="Observation coverage" value={`${observations.length}`} caption="Mini-RF style passes normalised into relational radar observations." />
            <StatCard icon={AlertTriangle} tone="red" label="Critical exclusions" value={`${highRiskFeatures.length}`} caption="Confidence-weighted boulder, void and shallow-bedrock returns requiring engineering review." />
            <StatCard icon={Waves} tone="blue" label="Mean CPR / SNR" value={`${fmt(avgCpr, 2)} / ${fmt(avgSNR, 1)}`} caption="Signal quality summary used to separate rough hazards from resource signatures." />
            <StatCard icon={ShieldCheck} tone="green" label="Best ISRU score" value={`${bestSite.isruScore}/100`} caption="Malapert Massif was selected due to the co-location of high water-ice probability with favorable illumination and low hazard density." />
          </section>

          <div className="space-y-6 px-5 py-6 sm:px-8 lg:px-10">

            {/* Row 1: Signal timeline + ML radar */}
            <div className="grid gap-6 xl:grid-cols-[1.28fr_0.72fr]">
              <Panel title="Signal behaviour by orbital pass" eyebrow="Radar analysis">
                <div style={{ width: "100%", height: 360 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={radarTimeline} margin={{ top: 12, right: 10, left: -18, bottom: 0 }}>
                      <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                      <XAxis dataKey="orbit" stroke="#71717a" tick={{ fill: "#a1a1aa", fontSize: 11, fontFamily: "IBM Plex Mono" }} />
                      <YAxis yAxisId="left" stroke="#71717a" tick={{ fill: "#a1a1aa", fontSize: 11, fontFamily: "IBM Plex Mono" }} />
                      <YAxis yAxisId="right" orientation="right" stroke="#71717a" tick={{ fill: "#a1a1aa", fontSize: 11, fontFamily: "IBM Plex Mono" }} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Legend wrapperStyle={{ color: "#a1a1aa", fontFamily: "IBM Plex Mono", fontSize: 11 }} />
                      <ReferenceArea yAxisId="left" y1={0.62} y2={0.8} fill="#ef4444" fillOpacity={0.08} />
                      <Area yAxisId="right" type="monotone" dataKey="resource" name="ISRU probability" fill="#22c55e" fillOpacity={0.14} stroke="#22c55e" strokeWidth={2} />
                      <Bar yAxisId="right" dataKey="roughness" name="roughness index" fill="#ef4444" opacity={0.28} />
                      <Line yAxisId="left" type="monotone" dataKey="cpr" name="CPR" stroke="#3b82f6" strokeWidth={3} dot={{ r: 3, fill: "#3b82f6" }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel title="System validation metrics" eyebrow="ML pipeline QA">
                <div style={{ width: "100%", height: 360 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={modelRadar} margin={{ top: 8, right: 28, bottom: 8, left: 28 }}>
                      <PolarGrid stroke="rgba(255,255,255,0.12)" />
                      <PolarAngleAxis dataKey="metric" tick={{ fill: "#a1a1aa", fontSize: 10, fontFamily: "IBM Plex Mono" }} />
                      <PolarRadiusAxis angle={90} domain={[0, 100]} tick={{ fill: "#71717a", fontSize: 10 }} />
                      <RadarShape name="Current model" dataKey="current" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.18} strokeWidth={2} />
                      <RadarShape name="Mission threshold" dataKey="threshold" stroke="#22c55e" fill="#22c55e" fillOpacity={0.08} strokeDasharray="4 4" />
                      <Tooltip contentStyle={tooltipStyle} />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            </div>

            {/* Row 2: Feature detection map + depth profile */}
            <div className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]">
              <Panel title="Subsurface feature detection" eyebrow="CNN detections" className="min-h-[520px]">
                {/* Synthetic subsurface scan with feature overlay dots */}
                <div className="relative overflow-hidden border border-white/10 bg-zinc-900" style={{ height: 420 }}>
                  <div className="absolute inset-0 bg-gradient-to-br from-zinc-900 via-zinc-800 to-zinc-900" />
                  <div className="absolute inset-0 opacity-20 [background-image:linear-gradient(rgba(59,130,246,0.3)_1px,transparent_1px),linear-gradient(90deg,rgba(59,130,246,0.3)_1px,transparent_1px)] [background-size:20px_20px]" />
                  {features.slice(0, 12).map((feature) => {
                    const meta = featureMeta[feature.type];
                    return (
                      <div key={feature.id} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${feature.x}%`, top: `${100 - feature.y}%` }}>
                        <span className="absolute -inset-3 animate-ping border" style={{ borderColor: meta.color, opacity: feature.confidence / 2 }} />
                        <span className="block h-3 w-3 border" style={{ backgroundColor: meta.color, borderColor: meta.color, boxShadow: `0 0 18px ${meta.color}` }} />
                      </div>
                    );
                  })}
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {featureDistribution.map((item) => (
                    <div key={item.type} className="flex items-center justify-between border border-white/10 bg-black/50 px-3 py-2">
                      <span className="flex items-center gap-2 text-xs text-zinc-400">
                        <i className="h-2 w-2 inline-block" style={{ backgroundColor: item.color }} />
                        {item.name}
                      </span>
                      <span className="font-mono text-xs text-zinc-300">n={item.count} · {item.avgConfidence}%</span>
                    </div>
                  ))}
                </div>
              </Panel>

              <Panel title="Depth-resolved hazard and resource profile" eyebrow="Regolith depth profile">
                <div style={{ width: "100%", height: 270 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={depthBands} margin={{ top: 10, right: 8, left: -18, bottom: 0 }}>
                      <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                      <XAxis dataKey="band" stroke="#71717a" tick={{ fill: "#a1a1aa", fontSize: 11, fontFamily: "IBM Plex Mono" }} />
                      <YAxis stroke="#71717a" tick={{ fill: "#a1a1aa", fontSize: 11, fontFamily: "IBM Plex Mono" }} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Legend wrapperStyle={{ color: "#a1a1aa", fontFamily: "IBM Plex Mono", fontSize: 11 }} />
                      <Bar dataKey="hazards" name="hazard returns" stackId="a" fill="#ef4444" />
                      <Bar dataKey="resources" name="water-ice returns" stackId="a" fill="#22c55e" />
                      <Bar dataKey="discontinuities" name="regolith breaks" stackId="a" fill="#3b82f6" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <div className="border border-white/10 bg-black/70 p-4">
                    <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-zinc-500">Operational Implications</p>
                    <p className="mt-2 text-sm leading-6 text-zinc-300">
                      Risk concentrates between 2–5 m where plume-surface interaction and excavation contact are operationally relevant. Water-ice detections cluster in shallower bands.
                    </p>
                  </div>
                  <div className="border border-white/10 bg-black/70 p-4">
                    <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-zinc-500">Exclusion Logic</p>
                    <p className="mt-2 text-sm leading-6 text-zinc-300">
                      Exclude features with confidence ≥ 80%, depth ≤ 4 m and type in boulder, void or shallow bedrock. Promote sites only when resource signal exceeds hazard load.
                    </p>
                  </div>
                </div>
              </Panel>
            </div>

            {/* Row 3: Scatter decision plane + site list */}
            <Panel title="Site selection: hazard load vs ISRU value" eyebrow="Mission planner decision plane">
              <div className="grid gap-6 xl:grid-cols-[1fr_430px]">
                <div style={{ width: "100%", height: 420 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{ top: 16, right: 16, bottom: 10, left: -10 }}>
                      <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                      <XAxis type="number" dataKey="hazard" name="Hazard score" domain={[0, 100]} stroke="#71717a" tick={{ fill: "#a1a1aa", fontSize: 11, fontFamily: "IBM Plex Mono" }} label={{ value: "Hazard Score", position: "insideBottom", offset: -4, fill: "#71717a", fontSize: 11 }} />
                      <YAxis type="number" dataKey="isru" name="ISRU score" domain={[0, 100]} stroke="#71717a" tick={{ fill: "#a1a1aa", fontSize: 11, fontFamily: "IBM Plex Mono" }} label={{ value: "ISRU Score", angle: -90, position: "insideLeft", fill: "#71717a", fontSize: 11 }} />
                      <ZAxis type="number" dataKey="confidence" range={[90, 560]} />
                      <Tooltip cursor={{ strokeDasharray: "3 3" }} contentStyle={tooltipStyle} />
                      <ReferenceLine x={55} stroke="#ef4444" strokeDasharray="4 4" label={{ value: "Risk threshold", fill: "#ef4444", fontSize: 10 }} />
                      <ReferenceLine y={70} stroke="#22c55e" strokeDasharray="4 4" label={{ value: "ISRU target", fill: "#22c55e", fontSize: 10 }} />
                      <Scatter name="Candidate sites" data={riskMatrix} fill="#3b82f6">
                        {riskMatrix.map((entry) => (
                          <Cell key={entry.site} fill={entry.hazard > 60 ? "#ef4444" : entry.isru > 70 ? "#22c55e" : "#3b82f6"} />
                        ))}
                      </Scatter>
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-2">
                  {siteAnalysis.map((site, index) => (
                    <div key={site.name} className="grid grid-cols-[32px_1fr_68px_68px] items-center gap-3 border border-white/10 bg-black/60 p-3">
                      <span className="font-mono text-xs text-zinc-600">{String(index + 1).padStart(2, "0")}</span>
                      <div>
                        <p className="text-sm font-medium text-zinc-200">{site.name}</p>
                        <p className="font-mono text-[10px] text-zinc-600">lat {site.lat} · lon {site.lon}</p>
                      </div>
                      <span className="font-mono text-xs text-green-400">I {site.isruScore}</span>
                      <span className="font-mono text-xs text-red-400">H {site.hazardScore}</span>
                    </div>
                  ))}
                </div>
              </div>
            </Panel>

            {/* Row 4: Feature statistics + SQL evidence */}
            <div className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
              <Panel title="Feature type statistics" eyebrow="Distribution diagnostics">
                <div style={{ width: "100%", height: 360 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={featureDistribution} layout="vertical" margin={{ top: 10, right: 16, left: 38, bottom: 0 }}>
                      <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                      <XAxis type="number" stroke="#71717a" tick={{ fill: "#a1a1aa", fontSize: 11, fontFamily: "IBM Plex Mono" }} />
                      <YAxis type="category" dataKey="name" width={120} stroke="#71717a" tick={{ fill: "#a1a1aa", fontSize: 10, fontFamily: "IBM Plex Mono" }} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Bar dataKey="count" name="count" fill="#3b82f6" barSize={16}>
                        {featureDistribution.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Bar>
                      <Line type="monotone" dataKey="avgConfidence" name="avg confidence %" stroke="#22c55e" strokeWidth={2} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel title="Relational data model and SQL evidence" eyebrow="Database implementation">
                <div className="grid gap-4 lg:grid-cols-[0.85fr_1.15fr]">
                  <div className="space-y-3">
                    {["Radar_Observation", "Spatial_Reference", "Signal_Characteristics", "Subsurface_Feature", "Artemis_Site_Assessment"].map((entity, index) => (
                      <div key={entity} className="border border-white/10 bg-black/60 p-4">
                        <p className="flex items-center gap-2 font-mono text-xs text-blue-300">
                          <Database className="h-3.5 w-3.5" />
                          {entity}
                        </p>
                        <p className="mt-2 text-xs leading-5 text-zinc-500">
                          {index === 0
                            ? "Central pass metadata keyed by observation ID."
                            : index === 1
                            ? "Coordinate bounds support site coverage searches."
                            : index === 2
                            ? "CPR, intensity, dielectric and SNR for model features."
                            : index === 3
                            ? "CNN-derived subsurface anomalies and confidence."
                            : "Aggregated decision outputs for mission planners."}
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-3">
                    {sqlEvidence.map((item) => (
                      <div key={item.title} className="border border-white/10 bg-black/80 p-4">
                        <p className="mb-2 flex items-center gap-2 font-mono text-xs text-green-300">
                          <Braces className="h-3.5 w-3.5" />
                          {item.title}
                        </p>
                        <pre className="max-h-32 overflow-auto whitespace-pre-wrap text-[10px] leading-5 text-zinc-500">
                          <code>{item.query}</code>
                        </pre>
                      </div>
                    ))}
                  </div>
                </div>
              </Panel>
            </div>

            {/* Row 5: Technical analysis notes */}
            <Panel title="Technical assumptions and analysis approach" eyebrow="Methodology notes">
              <div className="grid gap-4 md:grid-cols-3">
                <div className="border border-blue-500/20 bg-blue-500/[0.04] p-5">
                  <Activity className="mb-4 h-5 w-5 text-blue-300" />
                  <h3 className="font-semibold text-zinc-100">Signal-derived metrics</h3>
                  <p className="mt-2 text-sm leading-6 text-zinc-400">
                    CPR, SNR, dielectric response, frequency mode and incidence angle are compared across observations rather than relying only on feature counts.
                  </p>
                </div>
                <div className="border border-red-500/20 bg-red-500/[0.04] p-5">
                  <AlertTriangle className="mb-4 h-5 w-5 text-red-300" />
                  <h3 className="font-semibold text-zinc-100">Hazard scoring logic</h3>
                  <p className="mt-2 text-sm leading-6 text-zinc-400">
                    Feature type, confidence, depth and diameter are combined into an engineering exclusion signal for excavation planning.
                  </p>
                </div>
                <div className="border border-green-500/20 bg-green-500/[0.04] p-5">
                  <Binary className="mb-4 h-5 w-5 text-green-300" />
                  <h3 className="font-semibold text-zinc-100">Strategic site selection logic</h3>
                  <p className="mt-2 text-sm leading-6 text-zinc-400">
                    Site ranking combines ISRU probability, illumination, communication access, model confidence and hazard penalty into one composite score.
                  </p>
                </div>
              </div>
            </Panel>

            {/* Footer */}
            <footer className="border-t border-white/10 pt-4 font-mono text-[10px] uppercase tracking-widest text-zinc-600 flex flex-wrap justify-between gap-2">
              <span>Data: NASA PDS · LRO Mini-RF · LROMRF_1001</span>
              <span>IOT552U · Artemis ISRU Site Intelligence</span>
            </footer>

          </div>
        </div>
      </div>
    </main>
  );
}
