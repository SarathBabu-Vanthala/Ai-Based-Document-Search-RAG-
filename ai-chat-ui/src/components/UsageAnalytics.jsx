import { useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  FileText,
  Layers,
  MessageSquare,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';

// WunderUI-inspired chart palette: Sky Blue, Soft Violet, Rose Pink
const TYPE_COLORS = {
  PDF: '#18a0e2',   // crisp sky blue
  DOCX: '#8b5cf6',  // soft violet
  TXT: '#ec4899',   // subtle rose pink
  IMG: '#10b981',   // mint emerald for PNG/JPG
};

function computeUsageLevel(score) {
  if (score >= 80) return { label: 'Power Researcher', note: 'Deep active knowledge base' };
  if (score >= 50) return { label: 'Active Explorer', note: 'Growing multi-doc insights' };
  if (score >= 22) return { label: 'Builder', note: 'Library indexed & ready' };
  return { label: 'Getting Started', note: 'Upload docs & ask questions' };
}

function getLast7Days() {
  const days = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const label = d.toLocaleDateString(undefined, { weekday: 'short' });
    days.push({
      key,
      label,
      fullDate: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      queries: 0,
      answers: 0,
    });
  }
  return days;
}

function toLocalDayKey(isoString) {
  if (!isoString) return null;
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function UsageAnalytics({ documents = [], chats = [], health = null }) {
  const [hoveredDay, setHoveredDay] = useState(null);

  const metrics = useMemo(() => {
    const readyDocs = documents.filter((d) => d.status === 'ready');
    const totalChunks = readyDocs.reduce((acc, d) => acc + (d.chunk_count || 0), 0);
    const totalPages = readyDocs.reduce((acc, d) => acc + (d.page_count || 0), 0);

    let totalQueries = 0;
    let totalAnswers = 0;
    let groundedAnswers = 0;

    const days = getLast7Days();
    const dayMap = new Map(days.map((d) => [d.key, d]));

    for (const chat of chats) {
      const chatDayFallback = toLocalDayKey(chat.createdAt);
      for (const msg of chat.messages || []) {
        const dayKey = toLocalDayKey(msg.createdAt) || chatDayFallback;
        const bucket = dayKey ? dayMap.get(dayKey) : null;
        if (msg.role === 'user') {
          totalQueries += 1;
          if (bucket) bucket.queries += 1;
        } else if (msg.role === 'assistant' && msg.content) {
          totalAnswers += 1;
          if (msg.grounded !== false && Array.isArray(msg.sources) && msg.sources.length > 0) {
            groundedAnswers += 1;
          }
          if (bucket) bucket.answers += 1;
        }
      }
    }

    const citationRate = totalAnswers > 0 ? Math.round((groundedAnswers / totalAnswers) * 100) : 0;

    const typeCounts = { PDF: 0, DOCX: 0, TXT: 0, IMG: 0 };
    for (const d of readyDocs) {
      const ext = (d.file_type || d.filename?.split('.').pop() || '').toUpperCase();
      if (ext === 'PNG' || ext === 'JPG' || ext === 'JPEG') typeCounts.IMG += 1;
      else if (ext in typeCounts) typeCounts[ext] += 1;
      else typeCounts.TXT += 1;
    }

    const topDocs = [...readyDocs]
      .sort((a, b) => (b.chunk_count || 0) - (a.chunk_count || 0))
      .slice(0, 5)
      .map((d) => {
        const rawExt = (d.file_type || 'TXT').toUpperCase();
        return {
          name: d.filename || d.name || 'Document',
          chunks: d.chunk_count || 0,
          type: rawExt === 'PNG' || rawExt === 'JPG' || rawExt === 'JPEG' ? 'IMG' : rawExt,
        };
      });

    const docScore = Math.min(30, readyDocs.length * 6);
    const chunkScore = Math.min(20, totalChunks * 1.2);
    const queryScore = Math.min(35, totalQueries * 3.5);
    const citeScore = totalAnswers > 0 ? Math.round((citationRate / 100) * 15) : 0;
    const usageScore = Math.min(100, Math.round(docScore + chunkScore + queryScore + citeScore));

    return {
      readyCount: readyDocs.length,
      totalDocs: documents.length,
      totalChunks,
      totalPages,
      totalQueries,
      totalAnswers,
      groundedAnswers,
      citationRate,
      days,
      typeCounts,
      topDocs,
      usageScore,
      tier: computeUsageLevel(usageScore),
    };
  }, [documents, chats]);

  const maxDayValue = Math.max(4, ...metrics.days.map((d) => Math.max(d.queries, d.answers)));
  const maxDocChunks = Math.max(1, ...metrics.topDocs.map((d) => d.chunks));

  // Lollipop bar chart coordinates (WunderUI style)
  const chartW = 560;
  const chartH = 166;
  const padL = 30;
  const padR = 16;
  const padT = 20;
  const padB = 28;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;
  const xAt = (i) => padL + ((i + 0.5) / 7) * innerW;
  const yAt = (val) => padT + innerH - (val / maxDayValue) * innerH;

  // Dual trend line coordinates for Questions (violet) & Answers (pink)
  const trendW = 560;
  const trendH = 112;
  const txAt = (i) => 28 + (i / 6) * (trendW - 44);
  const tyAt = (val) => 14 + (trendH - 36) - (val / maxDayValue) * (trendH - 36);
  const qLine = metrics.days.map((d, i) => `${i === 0 ? 'M' : 'L'} ${txAt(i).toFixed(1)} ${tyAt(d.queries).toFixed(1)}`).join(' ');
  const aLine = metrics.days.map((d, i) => `${i === 0 ? 'M' : 'L'} ${txAt(i).toFixed(1)} ${tyAt(d.answers).toFixed(1)}`).join(' ');

  // Donut segments
  const donutTotal = metrics.typeCounts.PDF + metrics.typeCounts.DOCX + metrics.typeCounts.TXT + metrics.typeCounts.IMG;
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const donutSegments = Object.entries(metrics.typeCounts)
    .filter(([, count]) => count > 0)
    .reduce((acc, [type, count]) => {
      const prevOffset = acc.length ? acc[acc.length - 1].nextOffset : 0;
      const len = donutTotal > 0 ? (count / donutTotal) * circumference : 0;
      acc.push({
        type,
        count,
        len,
        offset: prevOffset,
        nextOffset: prevOffset + len,
        color: TYPE_COLORS[type] || '#18a0e2',
      });
      return acc;
    }, []);

  const kpis = [
    { label: 'Indexed Docs', value: metrics.readyCount, sub: `${metrics.totalPages} page(s)`, icon: FileText, tint: 'bg-accent-soft text-accent' },
    { label: 'Vector Chunks', value: metrics.totalChunks, sub: health?.index?.is_semantic_neural ? 'Neural BGE' : 'Hybrid index', icon: Layers, tint: 'bg-violet-500/10 text-violet-600 dark:text-violet-400' },
    { label: 'Questions Asked', value: metrics.totalQueries, sub: `${chats.length} chat(s)`, icon: MessageSquare, tint: 'bg-pink-500/10 text-pink-600 dark:text-pink-400' },
    { label: 'Cited Rate', value: metrics.totalAnswers > 0 ? `${metrics.citationRate}%` : '—', sub: `${metrics.groundedAnswers} grounded`, icon: ShieldCheck, tint: 'bg-ground-soft text-ground' },
  ];

  return (
    <section
      aria-label="Workspace Usage Analytics"
      className="enter-rise stagger-5 mt-12 w-full rounded-3xl border border-line bg-surface p-5 shadow-panel sm:p-7"
    >
      {/* Header + Usage Level pill */}
      <div className="flex flex-col justify-between gap-4 border-b border-line pb-5 sm:flex-row sm:items-center">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-[11px] font-semibold text-accent">
            <BarChart3 size={12} />
            Live Usage Analytics
          </div>
          <h2 className="mt-2 font-display text-xl font-bold tracking-tight text-ink">
            Knowledge base &amp; activity overview
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Computed live from your indexed documents and conversation history.
          </p>
        </div>

        <div className="min-w-[240px] rounded-2xl border border-line bg-canvas p-3.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
              <TrendingUp size={13} className="text-accent" />
              {metrics.tier.label}
            </span>
            <span className="rounded-full bg-ground-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-ground">
              {metrics.usageScore}/100
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-subtle">
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{
                width: `${Math.max(4, metrics.usageScore)}%`,
                background: 'linear-gradient(90deg, #18a0e2 0%, #8b5cf6 60%, #10b981 100%)',
              }}
            />
          </div>
          <p className="mt-1.5 text-[11px] text-ink-muted">{metrics.tier.note}</p>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="rounded-2xl border border-line bg-surface p-4 shadow-soft transition hover:border-line-strong"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-ink-muted">{item.label}</span>
                <div className={`flex h-8 w-8 items-center justify-center rounded-xl ${item.tint}`}>
                  <Icon size={15} />
                </div>
              </div>
              <div className="mt-2.5 font-display text-2xl font-bold tracking-tight text-ink">
                {item.value}
              </div>
              <div className="mt-0.5 text-[11px] text-ink-muted">{item.sub}</div>
            </div>
          );
        })}
      </div>

      {/* WunderUI Lollipop Activity Chart */}
      <div className="mt-5 rounded-2xl border border-line bg-surface p-4 shadow-soft sm:p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-ink">7-Day Query Volume</h3>
            <p className="text-[11px] text-ink-muted">
              {hoveredDay
                ? `${hoveredDay.fullDate} · ${hoveredDay.queries} question(s), ${hoveredDay.answers} answer(s)`
                : 'Hover any column to inspect daily usage'}
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-accent" /> Questions
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-sky-200 dark:bg-sky-800" /> Answers
            </span>
          </div>
        </div>

        <svg viewBox={`0 0 ${chartW} ${chartH}`} className="h-44 w-full" role="img" aria-label="7-day query volume lollipop chart">
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = padT + innerH * (1 - frac);
            return (
              <g key={frac}>
                <line
                  x1={padL}
                  y1={y}
                  x2={chartW - padR}
                  y2={y}
                  stroke="currentColor"
                  className="text-ink-muted/15"
                />
                <text x={padL - 8} y={y + 3} textAnchor="end" className="fill-current text-[9px] text-ink-muted">
                  {Math.round(maxDayValue * frac)}
                </text>
              </g>
            );
          })}

          {metrics.days.map((d, i) => {
            const cx = xAt(i);
            const qy = yAt(d.queries);
            const aH = (d.answers / maxDayValue) * innerH;
            const isHovered = hoveredDay?.key === d.key;

            return (
              <g
                key={d.key}
                onMouseEnter={() => setHoveredDay(d)}
                onMouseLeave={() => setHoveredDay(null)}
                className="cursor-pointer"
              >
                {/* Soft sky-blue column hover highlight (WunderUI style) */}
                <rect
                  x={cx - 26}
                  y={padT - 6}
                  width={52}
                  height={innerH + 10}
                  rx={10}
                  fill="#18a0e2"
                  fillOpacity={isHovered ? 0.08 : 0}
                  className="transition-all duration-150"
                />

                {/* Soft ice-blue answer background bar */}
                <rect
                  x={cx - 9}
                  y={padT + innerH - aH}
                  width={18}
                  height={Math.max(0, aH)}
                  rx={5}
                  fill="#bae6fd"
                  fillOpacity={isHovered ? 0.9 : 0.65}
                  className="transition-all duration-200"
                />

                {/* Lollipop stem for Questions */}
                <line
                  x1={cx}
                  y1={padT + innerH}
                  x2={cx}
                  y2={qy}
                  stroke="#18a0e2"
                  strokeWidth={isHovered ? 3.5 : 2.5}
                  strokeLinecap="round"
                  className="transition-all duration-200"
                />

                {/* Lollipop dot cap */}
                <circle
                  cx={cx}
                  cy={qy}
                  r={isHovered ? 5.5 : 4}
                  fill="#18a0e2"
                  stroke="#ffffff"
                  strokeWidth="2"
                  className="transition-all duration-150"
                />

                <text
                  x={cx}
                  y={chartH - 7}
                  textAnchor="middle"
                  className={`fill-current text-[10px] ${isHovered ? 'font-semibold text-ink' : 'text-ink-muted'}`}
                >
                  {d.label}
                </text>
              </g>
            );
          })}
        </svg>

        {metrics.totalQueries === 0 && (
          <p className="mt-1 text-center text-[11px] text-ink-muted">
            No questions recorded yet — ask something in chat to populate the 7-day trend.
          </p>
        )}
      </div>

      {/* Bottom 2-column charts: Dual Trend (Violet/Pink) + Library Bars/Donut (Sky Blue) */}
      <div className="mt-4 grid gap-4 lg:grid-cols-12">
        {/* Dual trend line (matching WunderUI Payments card) */}
        <div className="rounded-2xl border border-line bg-surface p-4 shadow-soft lg:col-span-6">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-ink">Engagement Trend</h3>
              {metrics.totalAnswers > 0 && (
                <span className="rounded-full bg-ground-soft px-2 py-0.5 font-mono text-[10px] font-semibold text-ground">
                  {metrics.citationRate}% cited
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 text-[10px] text-ink-muted">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-violet-500" /> Queries
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-pink-500" /> Replies
              </span>
            </div>
          </div>

          <svg viewBox={`0 0 ${trendW} ${trendH}`} className="h-32 w-full" role="img" aria-label="Engagement dual trend chart">
            {[0, 0.5, 1].map((frac) => {
              const y = 14 + (trendH - 36) * (1 - frac);
              return (
                <line
                  key={frac}
                  x1={28}
                  y1={y}
                  x2={trendW - 16}
                  y2={y}
                  stroke="currentColor"
                  className="text-ink-muted/15"
                />
              );
            })}
            <path d={qLine} fill="none" stroke="#8b5cf6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            <path d={aLine} fill="none" stroke="#ec4899" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            {metrics.days.map((d, i) => (
              <text key={`tl-${d.key}`} x={txAt(i)} y={trendH - 6} textAnchor="middle" className="fill-current text-[10px] text-ink-muted">
                {d.label}
              </text>
            ))}
          </svg>
        </div>

        {/* Library Composition Donut + Chunk Bars (matching WunderUI Gross Income card) */}
        <div className="rounded-2xl border border-line bg-surface p-4 shadow-soft lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-ink">Library Composition</h3>
              <p className="text-[11px] text-ink-muted">File types &amp; chunk distribution</p>
            </div>
          </div>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="relative h-24 w-24 shrink-0 self-center">
              <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" role="img" aria-label="Document file type distribution">
                <circle cx="50" cy="50" r={radius} fill="none" stroke="currentColor" strokeWidth="12" className="text-subtle" />
                {donutSegments.map((seg) => (
                  <circle
                    key={seg.type}
                    cx="50"
                    cy="50"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="12"
                    strokeDasharray={`${seg.len} ${circumference - seg.len}`}
                    strokeDashoffset={-seg.offset}
                  />
                ))}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-display text-lg font-bold leading-none text-ink">{metrics.readyCount}</span>
                <span className="mt-0.5 text-[9px] uppercase tracking-wider text-ink-muted">Docs</span>
              </div>
            </div>

            <div className="flex-1 space-y-2">
              {metrics.topDocs.length === 0 ? (
                <div className="flex items-center gap-2 py-2 text-xs text-ink-muted">
                  <BookOpen size={14} /> Upload documents to view chunk distribution.
                </div>
              ) : (
                metrics.topDocs.map((doc) => (
                  <div key={doc.name} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-ink-secondary">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: TYPE_COLORS[doc.type] || '#18a0e2' }} />
                        <span className="truncate" title={doc.name}>{doc.name}</span>
                      </span>
                      <span className="shrink-0 font-mono text-ink-muted">{doc.chunks} ch</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.max(8, (doc.chunks / maxDocChunks) * 100)}%`,
                          backgroundColor: TYPE_COLORS[doc.type] || '#18a0e2',
                        }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
