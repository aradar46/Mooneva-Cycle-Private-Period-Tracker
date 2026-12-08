import React, { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { DailyLog, Cycle, PeriodRecord, AppSettings, MOOD_OPTIONS } from '../types';
import { toLocalISOString, diffInDays, addDays } from '../utils/dateUtils';
import { CUSTOM_MOOD_COLORS, isCustomMood, isCustomSymptom } from '../services/logic/logNames';
import { averageCycleLength, averagePeriodLength, getEligibleCycles, getPregnancySpans, isCycleOutlier } from '../services/logic/cycle';
import { isAdaptiveActive } from '../services/logic/settingsInterlocks';

/** The heatmaps run to the longest cycle in range, never past this. 45 is where
 *  `isCycleEligibleForAverage` stops calling a cycle normal; beyond it the days belong to a
 *  gap, not a cycle. A fixed 31 columns used to cut a 38-day cycle's whole PMS stretch off
 *  the chart, and left a 26-day user staring at five columns that could never hold data. */
const MAX_CYCLE_DAY_COLUMN = 45;

// Inlined useTrendStats Hook
interface TrendStatsProps {
  logs: Record<string, DailyLog>;
  cycles: Cycle[];
  periods: PeriodRecord[];
  range: 30 | 90 | 180 | 365;
}

const useTrendStats = ({
  logs,
  cycles,
  periods,
  range,
}: TrendStatsProps) => {

  const cutoffStr = useMemo(() => {
    const cutoffDate = new Date();
    cutoffDate.setHours(0, 0, 0, 0); // Start of local day
    cutoffDate.setDate(cutoffDate.getDate() - range);
    return toLocalISOString(cutoffDate);
  }, [range]);

  // Cycles that overlap the selected range
  const filteredCycles = useMemo(() => {
    const todayStr = toLocalISOString(new Date());

    return cycles.filter(c => {
      // A cycle counts when any part of it falls inside the window, not only when it
      // started there: on a 30 day range a cycle that began 40 days ago and ended 12
      // days ago is most of what actually happened in those 30 days.
      const cycleEnd = c.length ? addDays(c.startDate, c.length - 1) : todayStr;
      if (cycleEnd < cutoffStr) return false;
      // A gap of 600 days has no meaningful cycle day, pregnancy or otherwise, and it would
      // drag the axis out to its 45-day cap on the strength of one cycle.
      if (c.isOutlier) return false;
      // Ticking "exclude" used to drop the cycle from the averages while the charts under
      // them kept drawing it, so the page argued with itself about a cycle the user had
      // already ruled out. One tick, off the whole page.
      if (c.ignoreForAverages) return false;
      return true;
    });
  }, [cycles, cutoffStr]);

  // Periods on the same rule as cycles: any overlap with the window counts, and a period
  // the user ticked as excluded counts nowhere.
  const filteredPeriods = useMemo(
    () => periods.filter(p =>
      !p.ignoreForAverages && addDays(p.startDate, Math.max(1, p.days) - 1) >= cutoffStr
    ),
    [periods, cutoffStr]
  );

  /** The cycle you are living in. `getPastCycles` only emits finished cycles, because a
   *  cycle with no end has no length to average, so everything logged since your last
   *  period started was invisible in the heatmaps until your next one began. It carries no
   *  `length`, which keeps it out of the averages, the regularity bars and mood by phase,
   *  all of which need a finished cycle. The heatmaps count it up to today. */
  const openCycle = useMemo((): Cycle | null => {
    const todayStr = toLocalISOString(new Date());
    const last = [...periods]
      .filter(p => p.startDate <= todayStr && !p.ignoreForAverages)
      .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
    if (!last) return null;
    // A period record that is already closed by a later one is not the open cycle.
    if (cycles.some(c => c.startDate === last.startDate)) return null;
    // Stopped logging months ago: the same rule the rest of the app uses for a gap.
    if (isCycleOutlier(diffInDays(todayStr, last.startDate) + 1)) return null;
    return { startDate: last.startDate };
  }, [periods, cycles]);

  const heatmapCycles = useMemo(
    () => openCycle ? [...filteredCycles, openCycle] : filteredCycles,
    [filteredCycles, openCycle]
  );

  /** The last column worth drawing: the longest cycle in range, capped. Zero when there is
   *  nothing to count, in which case the sections do not render at all. */
  const heatmapDayCount = useMemo(() => {
    const todayStr = toLocalISOString(new Date());
    return heatmapCycles.reduce((longest, cycle) => {
      const reached = cycle.length
        ? cycle.length
        : Math.max(1, diffInDays(todayStr, cycle.startDate) + 1);
      return Math.max(longest, Math.min(reached, MAX_CYCLE_DAY_COLUMN));
    }, 0);
  }, [heatmapCycles]);

  /** How many of the counted cycles actually reached each cycle day. This is the
   *  denominator: day 5 exists in every cycle, day 30 only in the ones that ran that long,
   *  so raw counts made the late columns look empty when they were only rarer. */
  const cycleDayOpportunities = useMemo(() => {
    const counts: Record<number, number> = {};
    const todayStr = toLocalISOString(new Date());

    heatmapCycles.forEach(cycle => {
      const reached = cycle.length
        ? cycle.length
        : Math.max(1, diffInDays(todayStr, cycle.startDate) + 1);
      for (let day = 1; day <= Math.min(reached, heatmapDayCount); day++) {
        counts[day] = (counts[day] || 0) + 1;
      }
    });

    return counts;
  }, [heatmapCycles, heatmapDayCount]);

  /** Below this many cycles a column is drawn as "not enough data" rather than coloured:
   *  one cycle reaching day 33 would otherwise paint 100% off a single log. */
  const minOpportunities = useMemo(
    () => Math.min(heatmapCycles.length, Math.max(2, Math.ceil(heatmapCycles.length / 4))),
    [heatmapCycles.length]
  );

  // Average cycle and period length based on filtered data
  const rangeAverages = useMemo(() => {
    const relevantCycleAverage = averageCycleLength(filteredCycles);
    const relevantPeriodAverage = averagePeriodLength(filteredCycles);

    if (relevantCycleAverage !== null && relevantPeriodAverage !== null) {
      return { avgCycle: relevantCycleAverage, avgPeriod: relevantPeriodAverage };
    }

    const historicalCycleAverage = averageCycleLength(cycles);
    const historicalPeriodAverage = averagePeriodLength(cycles);
    if (historicalCycleAverage === null || historicalPeriodAverage === null) {
      return { avgCycle: null, avgPeriod: null, isInitial: true };
    }

    return {
      avgCycle: historicalCycleAverage,
      avgPeriod: historicalPeriodAverage,
      isHistorical: true
    };
  }, [filteredCycles, cycles]);

  // Statistics for main charts. Counted over the days the filtered cycles cover, so the
  // rows listed here are exactly the rows the heatmap below can fill.
  const statistics = useMemo(() => {
    const symptomCounts: Record<string, number> = Object.create(null);

    const todayStatsStr = toLocalISOString(new Date());

    heatmapCycles.forEach(cycle => {
      const maxDay = Math.min(heatmapDayCount, cycle.length
        ? cycle.length
        : Math.max(1, diffInDays(todayStatsStr, cycle.startDate) + 1));
      for (let day = 1; day <= maxDay; day++) {
        const log = logs[addDays(cycle.startDate, day - 1)];
        if (!log) continue;
        log.symptoms.forEach(sym => {
          symptomCounts[sym] = (symptomCounts[sym] || 0) + 1;
        });
      }
    });

    const sortedSymptoms = Object.entries(symptomCounts)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 8);

    return { sortedSymptoms };
  }, [logs, heatmapCycles, heatmapDayCount]);


  // Mood vs Day of Cycle Heatmap
  const moodHeatmap = useMemo(() => {
    const data: Record<string, Record<number, number>> = Object.create(null);
    MOOD_OPTIONS.forEach(opt => { data[opt.id] = {}; });

    const todayMoodStr = toLocalISOString(new Date());

    heatmapCycles.forEach((cycle) => {
      const [y, m, d_val] = cycle.startDate.split('-').map(Number);
      const cycleStart = new Date(y, m - 1, d_val);
      const maxDay = Math.min(heatmapDayCount, cycle.length
        ? cycle.length
        : Math.max(1, diffInDays(todayMoodStr, cycle.startDate) + 1));
      for (let day = 1; day <= maxDay; day++) {
        const d = new Date(cycleStart);
        d.setDate(d.getDate() + (day - 1));
        const dStr = toLocalISOString(d);

        const log = logs[dStr];
        if (log && log.mood) {
          const logMoods = log.mood;
          logMoods.forEach(mood => {
            if (!data[mood] && isCustomMood(mood)) data[mood] = {};
            if (data[mood]) {
              data[mood][day] = (data[mood][day] || 0) + 1;
            }
          });
        }
      }
    });

    return data;
  }, [logs, heatmapCycles, heatmapDayCount]);

  const topSymptomNames = useMemo(() => statistics.sortedSymptoms.map(([name]) => name), [statistics.sortedSymptoms]);

  // Symptom vs Day of Cycle Heatmap
  const symptomHeatmap = useMemo(() => {
    const data: Record<string, Record<number, number>> = Object.create(null);
    topSymptomNames.forEach(name => { data[name] = {}; });

    const todaySymptomStr = toLocalISOString(new Date());

    heatmapCycles.forEach((cycle) => {
      const [y, m, d_val] = cycle.startDate.split('-').map(Number);
      const cycleStart = new Date(y, m - 1, d_val);
      const maxDay = Math.min(heatmapDayCount, cycle.length
        ? cycle.length
        : Math.max(1, diffInDays(todaySymptomStr, cycle.startDate) + 1));
      for (let day = 1; day <= maxDay; day++) {
        const d = new Date(cycleStart);
        d.setDate(d.getDate() + (day - 1));
        const dStr = toLocalISOString(d);

        const log = logs[dStr];
        if (log && log.symptoms) {
          log.symptoms.forEach(s => {
            if (data[s]) {
              data[s][day] = (data[s][day] || 0) + 1;
            }
          });
        }
      }
    });

    return data;
  }, [logs, heatmapCycles, heatmapDayCount, topSymptomNames]);


  // Pill adherence vs Day of Cycle: count of cycles where the pill was taken on that day
  const pillHeatmap = useMemo(() => {
    const data: Record<number, number> = {};

    const todayPillStr = toLocalISOString(new Date());

    heatmapCycles.forEach((cycle) => {
      const [y, m, d_val] = cycle.startDate.split('-').map(Number);
      const cycleStart = new Date(y, m - 1, d_val);
      const maxDay = Math.min(heatmapDayCount, cycle.length
        ? cycle.length
        : Math.max(1, diffInDays(todayPillStr, cycle.startDate) + 1));
      for (let day = 1; day <= maxDay; day++) {
        const d = new Date(cycleStart);
        d.setDate(d.getDate() + (day - 1));
        const dStr = toLocalISOString(d);

        if (logs[dStr]?.pillTakenAt) {
          data[day] = (data[day] || 0) + 1;
        }
      }
    });

    return data;
  }, [logs, heatmapCycles, heatmapDayCount]);

  // Medications vs Day of Cycle: one row per medication, built only from the selected
  // range, so old one-off medications simply have no data here and never show up.
  const medsHeatmap = useMemo(() => {
    const data: Record<string, Record<number, number>> = Object.create(null);

    const todayMedsStr = toLocalISOString(new Date());

    heatmapCycles.forEach((cycle) => {
      const [y, m, d_val] = cycle.startDate.split('-').map(Number);
      const cycleStart = new Date(y, m - 1, d_val);
      const maxDay = Math.min(heatmapDayCount, cycle.length
        ? cycle.length
        : Math.max(1, diffInDays(todayMedsStr, cycle.startDate) + 1));
      for (let day = 1; day <= maxDay; day++) {
        const d = new Date(cycleStart);
        d.setDate(d.getDate() + (day - 1));
        const dStr = toLocalISOString(d);

        for (const name of logs[dStr]?.meds || []) {
          if (!data[name]) data[name] = {};
          data[name][day] = (data[name][day] || 0) + 1;
        }
      }
    });

    return data;
  }, [logs, heatmapCycles, heatmapDayCount]);

  return {
    filteredCycles,
    filteredPeriods,
    rangeAverages,
    statistics,
    moodHeatmap,
    symptomHeatmap,
    topSymptomNames,
    cycleDayOpportunities,
    minOpportunities,
    heatmapDayCount,
    pillHeatmap,
    medsHeatmap
  };
};

// Sub-components
import TrendStatCards from './trends/TrendStatCards';
import HeatmapSection from './trends/HeatmapSection';
import CycleHistoryChart from './trends/CycleHistoryChart';
import AverageFlowCurve from './trends/AverageFlowCurve';
import MoodByPhase from './trends/MoodByPhase';
import type { CycleModel } from '../services/logic/cycleModel';

interface TrendsViewProps {
  logs: Record<string, DailyLog>;
  cycles: Cycle[];
  periods: PeriodRecord[];
  settings: AppSettings;
  cycleModel: CycleModel;
  onBack: () => void;
}

const TrendsView: React.FC<TrendsViewProps> = ({ logs, cycles, periods, settings, cycleModel, onBack }) => {
  const { t } = useTranslation();

  // Local UI State
  const [range, setRange] = useState<30 | 90 | 180 | 365>(90);

  // Custom Hook for Logic
  const {
    rangeAverages,
    statistics,
    moodHeatmap,
    symptomHeatmap,
    topSymptomNames,
    cycleDayOpportunities,
    minOpportunities,
    heatmapDayCount,
    pillHeatmap,
    medsHeatmap,
    filteredCycles,
    filteredPeriods
  } = useTrendStats({
    logs,
    cycles,
    periods,
    range,
  });

  // Cycle-day charts have nothing to say during a pregnancy: there is no cycle to
  // count days against. The date-based charts above are unaffected and keep working.
  const pregnancyOpen = useMemo(
    () => getPregnancySpans(logs, periods).some(sp => sp.awaitingPeriod),
    [logs, periods]
  );

  // The number the cards were actually built from, not the number in range: a cycle can
  // be in range and still be dropped for being a withdrawal bleed or manually excluded.
  const averagedCycleCount = useMemo(() => getEligibleCycles(filteredCycles).length, [filteredCycles]);

  return (
    <div className="flex flex-col h-full bg-[#f5f4f2] animate-slide-up overflow-hidden no-scrollbar relative">
      {/* Decorative Background Blobs */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
        <div className={`absolute top-0 right-0 w-[500px] h-[500px] phase-accent-follicular blur-[100px] opacity-40 animate-blob-pulse`} />
        <div className={`absolute bottom-0 left-0 w-[400px] h-[400px] phase-accent-ovulation blur-[120px] opacity-30 animate-blob-pulse delay-700`} />
      </div>

      <div className="flex-1 overflow-y-auto overflow-x-hidden no-scrollbar px-[max(24px,calc((100%_-_32rem)/2))] pt-4 pb-32 space-y-6 relative z-10">

        {/* Range selector + stat cards grouped with tight spacing */}
        <div className="space-y-3">
          <div
            className="bg-[#F0F2F5] p-1.5 rounded-[2rem] flex items-center gap-1"
            style={{ boxShadow: 'inset 4px 4px 8px rgba(163, 177, 198, 0.4), inset -4px -4px 8px rgba(255, 255, 255, 0.8)' }}
          >
            {[30, 90, 180, 365].map((days) => (
              <button
                key={days}
                onClick={() => setRange(days as 30 | 90 | 180 | 365)}
                className={`flex-1 py-2.5 rounded-[1.5rem] text-[10px] font-extrabold uppercase tracking-[0.15em] transition-all duration-300 ${range === days
                  ? 'text-white'
                  : 'text-slate-500 hover:text-slate-700'
                  }`}
                style={range === days ? {
                  backgroundColor: '#5b7a82',
                  boxShadow: '4px 4px 8px rgba(163, 177, 198, 0.5), -2px -2px 6px rgba(255, 255, 255, 0.8), 0 0 12px rgba(117, 152, 160, 0.3)'
                } : {}}
              >
                {days === 365 ? t('trends.year') : t(`trends.${days}d`)}
              </button>
            ))}
          </div>

          {isAdaptiveActive(settings) && (
            <div className="px-1">
              {(() => {
                // Same rule the prediction model uses, not a local copy of it. The
                // inline version agreed only because eligibility (18-45 days) sits
                // inside the outlier threshold (>60); raising MAX_CYCLE_LENGTH would
                // have silently split them.
                const eligibleCount = getEligibleCycles(cycles).length;

                if (eligibleCount < 3) {
                  const remaining = 3 - eligibleCount;
                  return (
                    <div
                      className="rounded-[28px] p-5 bg-[#F0F2F5] mb-4 border border-white/20"
                      style={{
                        boxShadow: '8px 8px 16px rgba(163, 177, 198, 0.4), -8px -8px 16px rgba(255, 255, 255, 0.8)'
                      }}
                    >
                      <div className="flex items-center gap-4">
                        <div className="w-10 h-10 rounded-2xl bg-[#F0F2F5] flex items-center justify-center text-amber-500 shrink-0"
                          style={{ boxShadow: '4px 4px 8px rgba(163, 177, 198, 0.3), -4px -4px 8px rgba(255, 255, 255, 0.8)' }}>
                          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z" />
                          </svg>
                        </div>
                        <p className="text-[12px] font-bold text-slate-600 leading-relaxed pr-2">
                          {t('trends.adaptive_learning_remaining', { count: remaining })}
                        </p>
                      </div>
                    </div>
                  );
                }
                return null;
              })()}
            </div>
          )}

          <p className="px-2 pb-1 text-center text-[11px] leading-relaxed text-slate-500">
            {pregnancyOpen ? t('trends.pregnancy_note') : t('trends.completed_cycles_note')}
          </p>
          <TrendStatCards rangeAverages={rangeAverages} />

          {(rangeAverages.isHistorical || averagedCycleCount > 0) && (
            <p className="px-2 text-center text-[11px] leading-relaxed text-slate-500">
              {rangeAverages.isHistorical
                ? t('trends.no_data_range')
                : t('trends.based_on_cycles', { count: averagedCycleCount })}
            </p>
          )}
        </div>

        {/* Cycle Regularity Bar Chart */}
        <CycleHistoryChart cycles={filteredCycles} />

        {/* Flow Pattern Curve */}
        <AverageFlowCurve logs={logs} periods={filteredPeriods} />

        {/* Mood by Phase Breakdown */}
        <MoodByPhase logs={logs} cycles={filteredCycles} cycleModel={cycleModel} />

        {/* Mood Timeline Heatmap */}
        {Object.values(moodHeatmap).some(days => Object.keys(days).length > 0) && (
          <HeatmapSection
            title={t('trends.mood_timeline')}
            gradientFrom="amber-100"
            gradientTo="amber-500"
            colorScale="orange"
            opportunities={cycleDayOpportunities}
            minOpportunities={minOpportunities}
            dayCount={heatmapDayCount}
            lowLabel={t('trends.rare')}
            highLabel={t('trends.likely')}
            rows={[
              ...MOOD_OPTIONS.map((opt, idx) => ({
                id: opt.id,
                label: `${opt.emoji} ${t(opt.labelKey)}`,
                data: moodHeatmap[opt.id],
                config: {
                  color: opt.color,
                  secondary: opt.dark,
                  wash: opt.shadow,
                  blob: `blob-${(idx % 3) + 1}`
                }
              })),
              // Custom moods: one grey row per name as typed, most logged first.
              ...Object.keys(moodHeatmap)
                .filter(name => !MOOD_OPTIONS.some(opt => opt.id === name))
                .map(name => ({ name, total: Object.values(moodHeatmap[name]).reduce((a, b) => a + b, 0) }))
                .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
                .map(({ name }, idx) => ({
                  id: `custom:${name}`,
                  label: name,
                  literal: true,
                  data: moodHeatmap[name],
                  config: {
                    color: CUSTOM_MOOD_COLORS.color,
                    secondary: CUSTOM_MOOD_COLORS.dark,
                    wash: CUSTOM_MOOD_COLORS.shadow,
                    blob: `blob-${(idx % 3) + 1}`
                  }
                }))
            ]}
          />
        )}


        {/* Symptom Prevalence (Cycle Days) */}
        {topSymptomNames.length > 0 && (
          <HeatmapSection
            title={t('trends.symptom_timeline')}
            gradientFrom="indigo-100"
            gradientTo="indigo-500"
            opportunities={cycleDayOpportunities}
            minOpportunities={minOpportunities}
            dayCount={heatmapDayCount}
            lowLabel={t('trends.rare')}
            highLabel={t('trends.likely')}
            rows={topSymptomNames.map((symName, idx) => ({
              id: symName,
              label: symName,
              literal: isCustomSymptom(symName),
              data: symptomHeatmap[symName],
              config: {
                color: 'rgb(129, 140, 248)',
                secondary: 'rgb(79, 70, 229)',
                wash: 'rgba(129, 140, 248, 0.1)',
                blob: `blob-${(idx % 5) + 1}`
              }
            }))}
          />
        )}

        {/* A pregnancy has no cycle days to count, so the three sections above render
            nothing at all. Say why, rather than ending the page in silence. */}
        {pregnancyOpen && Object.keys(cycleDayOpportunities).length === 0 && (
          <div
            className="bg-[#F0F2F5] rounded-[32px] p-6"
            style={{ boxShadow: '8px 8px 16px rgba(163, 177, 198, 0.4), -8px -8px 16px rgba(255, 255, 255, 0.8)' }}
          >
            <p className="text-slate-400 text-sm text-center py-8 leading-relaxed">{t('trends.pregnancy_charts_paused')}</p>
          </div>
        )}

        {/* Pill Adherence (Cycle Days) — intensity = fraction of cycles where it was taken that day.
            Other medications share this section: one extra row each, only for medications
            actually taken inside the selected range. */}
        {(Object.keys(pillHeatmap).length > 0 || Object.keys(medsHeatmap).length > 0) && (
          <HeatmapSection
            title={t('trends.pill_timeline')}
            gradientFrom="teal-100"
            gradientTo="teal-500"
            colorScale="teal"
            opportunities={cycleDayOpportunities}
            minOpportunities={minOpportunities}
            dayCount={heatmapDayCount}
            lowLabel={t('trends.pill_low')}
            highLabel={t('trends.pill_high')}
            rows={[
              ...(Object.keys(pillHeatmap).length > 0 ? [{
                id: 'pill',
                label: `💊 ${t('trends.pill_taken')}`,
                data: pillHeatmap,
                config: {
                  color: 'rgb(45, 212, 191)',
                  secondary: 'rgb(13, 148, 136)',
                  wash: 'rgba(45, 212, 191, 0.1)',
                  blob: 'blob-1'
                }
              }] : []),
              ...Object.keys(medsHeatmap).map((name, idx) => ({
                id: name.toLowerCase(),
                label: name,
                data: medsHeatmap[name],
                config: {
                  color: 'rgb(45, 212, 191)',
                  secondary: 'rgb(13, 148, 136)',
                  wash: 'rgba(45, 212, 191, 0.1)',
                  blob: `blob-${(idx % 5) + 1}`
                }
              }))
            ]}
          />
        )}
      </div>
    </div>
  );
};

export default TrendsView;
