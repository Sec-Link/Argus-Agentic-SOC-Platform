import React, { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Pie } from '@ant-design/charts';
import { Column } from '@ant-design/plots';
import { Alert, Card, Statistic, Row, Col, Space, Select, Button, Modal, message, Spin, Table, Empty, DatePicker, Typography, Input, Tabs } from 'antd';
import { ClockCircleOutlined, DragOutlined, ReloadOutlined } from '@ant-design/icons';
import { fetchDashboard } from 'services/alerts';
import type { DashboardData, MonitoringPlatform } from 'types';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import EventFlowChart from './EventFlowChart';
import CoverageTab from './CoverageTab';
import CoverageOverviewSection from './CoverageOverviewSection';
import CoverageTour from './CoverageTour';
import { useRegisterPageGuide } from 'components/layout/pageGuide';
import { usePanelOrder } from './usePanelOrder';
import { dashboardHref, dashboardPlatform } from './navigation';

type TimeRangePreset = '1h' | '24h' | '7d' | 'all' | 'custom';
type TimeWindow = {
  start_time?: string;
  end_time?: string;
  all_time?: boolean;
  isCustomRange: boolean;
  preset: TimeRangePreset;
};

const DEFAULT_PANEL_ORDER = [
  'kpi_last_hour', 'kpi_total_alerts', 'kpi_data_sources', 'kpi_enabled_rules', 'kpi_detections_1h',
  'funnel', 'category', 'trend', 'severity', 'score', 'ips', 'users', 'sources', 'rules', 'coverage',
];
const dashboardCacheKey = (platform: MonitoringPlatform, window: TimeWindow) =>
  `siem_dashboard_cache_v3:${platform}:${window.all_time ? 'all' : `${window.start_time || ''}:${window.end_time || ''}`}`;
const TIME_WINDOW_CACHE_KEY = 'siem_dashboard_time_window_v3';
const DEFAULT_TIME_WINDOW_CACHE_KEY = 'siem_dashboard_default_time_window_v1';
const POLL_INTERVAL_MS = 10 * 1000;
const KPI_METRICS: Record<string, string> = {
  kpi_last_hour: 'recent_1h_alerts', kpi_total_alerts: 'total', kpi_data_sources: 'data_source_count',
  kpi_enabled_rules: 'enabled_siem_rule_count', kpi_detections_1h: 'siem_rule_detected_count_1h',
};

// Read persisted dashboard time preferences defensively across SSR and malformed storage states.
const readStoredTimeWindow = (key: string): TimeWindow | null => {
  if (typeof window === 'undefined') return null;
  try {
    const storage = key === TIME_WINDOW_CACHE_KEY ? window.sessionStorage : window.localStorage;
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TimeWindow;
    return parsed && parsed.preset ? parsed : null;
  } catch {
    return null;
  }
};

// Persist the explicit dashboard default so future visits can skip the hard-coded initial preset.
const writeStoredDefaultTimeWindow = (value: TimeWindow) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DEFAULT_TIME_WINDOW_CACHE_KEY, JSON.stringify(value));
  } catch {}
};

const Dashboard: React.FC = () => {
  // Tab lives in the URL (?tab=coverage) so browser Back/Forward move between tabs. Local state makes the switch
  // instant; the URL is the source of truth when it changes (Back/Forward, deep links).
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlPlatform = dashboardPlatform(searchParams?.get('platform') ?? null);
  const urlTab: 'overview' | 'coverage' = searchParams?.get('tab') === 'coverage' ? 'coverage' : 'overview';
  const [activeTab, setActiveTabState] = useState<'overview' | 'coverage'>(urlTab);
  useEffect(() => setActiveTabState(urlTab), [urlTab]);
  const setActiveTab = (key: 'overview' | 'coverage') => {
    setActiveTabState(key);
    const base = pathname || '/dashboard';
    router.push(dashboardHref(base, searchParams?.toString() || '', key, platformRef.current), { scroll: false });
  };
  // Interactive guide: only starts when the user clicks the header "Guide" button.
  const [tourOpen, setTourOpen] = useState(false);
  useRegisterPageGuide(() => setTourOpen(true)); // shows the header "Guide" button while this page is open
  const {
    order: panelOrder,
    editing: layoutEditing,
    setEditing: setLayoutEditing,
    panelProps: pp,
    reset: resetLayout,
    isDefault: layoutIsDefault,
  } = usePanelOrder('siem_dashboard_panel_order_v2', DEFAULT_PANEL_ORDER, (id) => (id.startsWith('kpi_') ? 'kpi' : 'panel'));
  const panelSegments = React.useMemo(() => {
    const segments: Array<{ kpi: boolean; ids: string[] }> = [];
    for (const id of panelOrder) {
      const kpi = id.startsWith('kpi_');
      const last = segments[segments.length - 1];
      if (last && last.kpi === kpi) last.ids.push(id);
      else segments.push({ kpi, ids: [id] });
    }
    return segments;
  }, [panelOrder]);
  const [data, setData] = useState<DashboardData | null>(null);
  const [platform, setPlatform] = useState<MonitoringPlatform>(urlPlatform);
  const platformRef = React.useRef<MonitoringPlatform>(urlPlatform);
  const requestRef = React.useRef<AbortController | null>(null);
  const retryRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // keep last successful data to avoid UI blanking during reloads
  const [displayData, setDisplayData] = useState<DashboardData | null>(null);
  const failuresRef = React.useRef<number>(0);
  const [refreshing, setRefreshing] = React.useState(false);
  const [activePanelRefresh, setActivePanelRefresh] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [timePreset, setTimePreset] = useState<TimeRangePreset>('all');
  const [customRange, setCustomRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);
  const [customStartTimeText, setCustomStartTimeText] = useState('00:00:00');
  const [customEndTimeText, setCustomEndTimeText] = useState('23:59:59');
  const [isCustomRange, setIsCustomRange] = useState(false);
  const [isTimeMenuOpen, setIsTimeMenuOpen] = useState(false);
  const [activeTimeWindow, setActiveTimeWindow] = useState<TimeWindow>(() => {
    // Default dashboard scope is all-time unless the user restores a saved window.
    return {
      start_time: undefined,
      end_time: undefined,
      all_time: true,
      isCustomRange: false,
      preset: 'all',
    };
  });
  const activeTimeWindowRef = React.useRef<TimeWindow>(activeTimeWindow);
  const timeMenuRef = React.useRef<HTMLDivElement | null>(null);
  const [trendGroupBy, setTrendGroupBy] = useState<'hour' | 'day'>('hour');
  const [scoreGroupBy, setScoreGroupBy] = useState<'hour' | 'day'>('hour');
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    try {
      return localStorage.getItem('siem_ui_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  // Debug helpers to inspect raw displayData when trends show no data
  const [debugModalVisible, setDebugModalVisible] = useState(false);
  const [debugKey, setDebugKey] = useState<string | null>(null);
  const openDebugModal = (key: string | null) => { setDebugKey(key); setDebugModalVisible(true); };
  const getDebugContent = () => {
    if (!displayData) return 'No displayData (dashboard failed to load)';
    if (debugKey === 'alert_trend') return JSON.stringify({ alert_trend: displayData.alert_trend, alert_trend_series: displayData.alert_trend_series }, null, 2);
    if (debugKey === 'alert_score_trend') return JSON.stringify({ alert_score_trend: displayData.alert_score_trend, alert_score_trend_series: displayData.alert_score_trend_series }, null, 2);
    return JSON.stringify(displayData, null, 2);
  };

  const bucketizeTimeSeries = (
    series: Record<string, number> | undefined,
    unit: 'hour' | 'day'
  ) => {
    if (!series) return [] as Array<{ time: string; value: number }>;
    const acc: Record<string, number> = {};
    for (const [k, v] of Object.entries(series)) {
      if (!k) continue;
      // Backend hour keys may look like:
      // - 2025-12-16T12
      // - 2025-12-16T12+00:00
      // - 2025-12-16T12:00:00+00:00
      // Normalize to stable "YYYY-MM-DD" or "YYYY-MM-DDTHH" buckets.
      let key = unit === 'day' ? k.slice(0, 10) : k.slice(0, 13);
      if (key.endsWith(':')) key = key.slice(0, -1);
      acc[key] = (acc[key] || 0) + (Number(v) || 0);
    }
    return Object.entries(acc)
      .sort(([a], [b]) => (a > b ? 1 : a < b ? -1 : 0))
      .map(([time, value]) => ({ time, value }));
  };

  const bucketizeStackedSeries = (
    rows: Array<{ time: string; series: string; value: number }> | undefined,
    unit: 'hour' | 'day'
  ) => {
    if (!rows || rows.length === 0) return [] as Array<{ time: string; series: string; value: number }>;
    const acc: Record<string, number> = {};
    for (const r of rows) {
      if (!r?.time) continue;
      let timeKey = unit === 'day' ? r.time.slice(0, 10) : r.time.slice(0, 13);
      if (timeKey.endsWith(':')) timeKey = timeKey.slice(0, -1);
      const seriesKey = r.series || 'unknown';
      const k = `${timeKey}__${seriesKey}`;
      acc[k] = (acc[k] || 0) + (Number(r.value) || 0);
    }
    return Object.entries(acc)
      .map(([k, value]) => {
        const idx = k.indexOf('__');
        return { time: k.slice(0, idx), series: k.slice(idx + 2), value };
      })
      .sort((a, b) => (a.time > b.time ? 1 : a.time < b.time ? -1 : a.series.localeCompare(b.series)));
  };

  const hasEntries = (obj?: Record<string, unknown> | null) => !!obj && Object.keys(obj).length > 0;
  const hasSeriesRows = (rows?: Array<{ time: string; series: string; value: number }> | null) =>
    Array.isArray(rows) && rows.length > 0;
  const hasTrendMap = (obj?: Record<string, number> | null) => !!obj && Object.keys(obj).length > 0;
  const isDarkTheme = themeMode === 'dark';
  const chartTextColor = isDarkTheme ? '#dbe6ff' : '#1f2d3d';
  const chartSubtleTextColor = isDarkTheme ? '#e7efff' : '#4b5b70';

  const load = async (opts?: { panelKey?: string; showGlobalSpinner?: boolean; timeWindow?: TimeWindow; reset?: boolean }) => {
    if (retryRef.current) clearTimeout(retryRef.current);
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const panelKey = opts?.panelKey;
    const showGlobalSpinner = opts?.showGlobalSpinner ?? true;
    const isBackground = !!displayData && !opts?.reset;
    setLoading(showGlobalSpinner && !isBackground);
    setRefreshing(showGlobalSpinner && isBackground);
    setActivePanelRefresh(panelKey ?? null);
    try {
      const windowToUse = opts?.timeWindow || activeTimeWindowRef.current;
      let res = await fetchDashboard({
        start_time: windowToUse.start_time,
        end_time: windowToUse.end_time,
        all_time: windowToUse.all_time,
        platform: platformRef.current,
      }, controller.signal);
      if (controller.signal.aborted) return;
      setData(res);
      // only update the displayData when we successfully fetched something
      if (res) {
        setDisplayData(res);
        // debug: log keys present in response (helpful to check if trend fields exist)
        try { console.debug('Dashboard load: available keys', Object.keys(res || {})); } catch (e) {}
        // cache for faster next-loads
        try {
          localStorage.setItem(dashboardCacheKey(platformRef.current, windowToUse), JSON.stringify({ ts: Date.now(), data: res }));
        } catch (err) {
          // ignore storage errors
        }
        failuresRef.current = 0;
      }
    } catch (e:any) {
      if (controller.signal.aborted) return;
      console.error('Dashboard load failed', e?.response?.status ?? 'network');
      // light failure backoff: increment failures and skip next few polls if failing repeatedly
      failuresRef.current = (failuresRef.current || 0) + 1;
      const failCount = failuresRef.current;
      // only show a visible error when we have no cached data (initial load)
      if (!displayData && failCount <= 1) {
        message.error('Failed to load dashboard data');
      }
      // if we exceed 5 failures, schedule a delayed retry
      if (failCount > 5) {
        retryRef.current = setTimeout(() => {
          if (!controller.signal.aborted && !requestRef.current) load();
        }, Math.min(60000, 2000 * Math.pow(2, failCount - 5)));
      }
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setLoading(false);
        setRefreshing(false);
        setActivePanelRefresh(null);
      }
    }
  };

  const loadRef = React.useRef(load);
  loadRef.current = load;

  const applyPlatform = React.useCallback((next: MonitoringPlatform) => {
    if (platformRef.current === next) return;
    platformRef.current = next;
    setPlatform(next);
    setData(null);
    setDisplayData(null);
    setActivePanelRefresh(null);
    setRefreshing(false);
    failuresRef.current = 0;
    void loadRef.current({ reset: true });
  }, []);

  const changePlatform = (next: MonitoringPlatform) => {
    applyPlatform(next);
    router.push(dashboardHref(pathname || '/dashboard', searchParams?.toString() || '', activeTab, next), { scroll: false });
  };

  useEffect(() => {
    applyPlatform(urlPlatform);
    // Browser Back/Forward restores the same source scope as the URL.
  }, [urlPlatform, applyPlatform]);

  // small hook to animate numbers smoothly between updates
  function useAnimatedNumber(target: number, duration = 500) {
    const [value, setValue] = React.useState(target);
    const rafRef = React.useRef<number | null>(null);
    React.useEffect(() => {
      const start = value;
      const change = target - start;
      if (change === 0) return;
      const startTime = performance.now();
      function animate(now: number) {
        const elapsed = now - startTime;
        if (elapsed >= duration) {
          setValue(target);
          return;
        }
        setValue(start + change * (elapsed / duration));
        rafRef.current = requestAnimationFrame(animate);
      }
      rafRef.current = requestAnimationFrame(animate);
      return () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current!);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [target]);
    return Math.round(value);
  }

  useEffect(() => {
    activeTimeWindowRef.current = activeTimeWindow;
  }, [activeTimeWindow]);

  useEffect(() => {
    // Close the floating time menu when the user clicks outside the trigger/panel shell.
    const handlePointerDown = (event: MouseEvent) => {
      if (!isTimeMenuOpen) return;
      const target = event.target as Node | null;
      if (timeMenuRef.current && target && !timeMenuRef.current.contains(target)) {
        setIsTimeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isTimeMenuOpen]);

  useEffect(() => {
    // Persist the selected dashboard time window across navigation/remounts.
    try {
      sessionStorage.setItem(TIME_WINDOW_CACHE_KEY, JSON.stringify(activeTimeWindow));
    } catch {}
  }, [activeTimeWindow]);

  useEffect(() => {
    // Rehydrate the dashboard window with saved defaults taking priority over session-only state.
    let initialWindowForLoad: TimeWindow | null = null;
    const restoredWindow = readStoredTimeWindow(DEFAULT_TIME_WINDOW_CACHE_KEY) || readStoredTimeWindow(TIME_WINDOW_CACHE_KEY);
    if (restoredWindow) {
      initialWindowForLoad = restoredWindow;
      activeTimeWindowRef.current = restoredWindow;
      setActiveTimeWindow(restoredWindow);
      setTimePreset(restoredWindow.preset);
      setIsCustomRange(!!restoredWindow.isCustomRange);
      if (restoredWindow.preset === 'custom' && restoredWindow.start_time && restoredWindow.end_time) {
        const start = dayjs(restoredWindow.start_time);
        const end = dayjs(restoredWindow.end_time);
        setCustomRange([start, end]);
        setCustomStartTimeText(start.format('HH:mm:ss'));
        setCustomEndTimeText(end.format('HH:mm:ss'));
      }
    }

    // on mount only: read cache and perform initial loads and polling
    try {
      const raw = localStorage.getItem(dashboardCacheKey(platformRef.current, initialWindowForLoad || activeTimeWindowRef.current));
      if (raw) {
        const parsed = JSON.parse(raw) as { ts: number; data: DashboardData };
        // accept cache younger than 2 minutes
        if (Date.now() - parsed.ts < 2 * 60 * 1000) {
          setDisplayData(parsed.data);
        }
      }
    } catch (err) {
      // ignore cache errors
    }

    // initial load with current time window payload
    const initialWindow = initialWindowForLoad || activeTimeWindowRef.current;
    load({ timeWindow: initialWindow });

    const syncTheme = () => {
      try {
        setThemeMode(localStorage.getItem('siem_ui_theme') === 'dark' ? 'dark' : 'light');
      } catch {
        setThemeMode('light');
      }
    };
    const onThemeChanged = () => syncTheme();
    window.addEventListener('siem_theme_changed', onThemeChanged as EventListener);
    window.addEventListener('storage', onThemeChanged);

    // Polling: only poll when the tab is visible to avoid extra work
    const intervalFn = () => {
      if (document.visibilityState === 'visible' && !requestRef.current) {
        // Preserve custom range in polling payload; do not recalculate to a relative window.
        load({ timeWindow: activeTimeWindowRef.current });
      }
    };
    const id = setInterval(intervalFn, POLL_INTERVAL_MS);

    // also reload once when tab becomes visible
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        load({ timeWindow: activeTimeWindowRef.current });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
      if (retryRef.current) clearTimeout(retryRef.current);
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('siem_theme_changed', onThemeChanged as EventListener);
      window.removeEventListener('storage', onThemeChanged);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const getPresetLabel = (preset: TimeRangePreset) => {
    if (preset === '1h') return 'Last 1 Hour';
    if (preset === '24h') return 'Last 24 Hours';
    if (preset === '7d') return 'Last 7 Days';
    if (preset === 'all') return 'All Time';
    return 'Custom';
  };

  const selectedRangeLabel = () => {
    if (!isCustomRange) return getPresetLabel(timePreset);
    if (customRange?.[0] && customRange?.[1]) {
      return `${customRange[0].format('YYYY-MM-DD HH:mm:ss')} ~ ${customRange[1].format('YYYY-MM-DD HH:mm:ss')}`;
    }
    return 'Custom';
  };

  const handleSetEndToNow = () => {
    const now = dayjs();
    const start = customRange?.[0] ?? now.subtract(1, 'hour');
    setCustomRange([start, now]);
    setCustomEndTimeText(now.format('HH:mm:ss'));
  };

  const sanitizeTimeText = (raw: string) => {
    const digits = String(raw || '').replace(/\D/g, '').slice(0, 6);
    const h = digits.slice(0, 2);
    const m = digits.slice(2, 4);
    const s = digits.slice(4, 6);
    let out = h;
    if (m) out += `:${m}`;
    if (s) out += `:${s}`;
    return out;
  };

  const parseHms = (raw: string) => {
    const parts = raw.split(':');
    if (parts.length !== 3) return null;
    const hh = Number(parts[0]);
    const mm = Number(parts[1]);
    const ss = Number(parts[2]);
    if (!Number.isInteger(hh) || !Number.isInteger(mm) || !Number.isInteger(ss)) return null;
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) return null;
    return { hh, mm, ss };
  };

  const bindTimePart = (date: Dayjs | null, timeText: string) => {
    if (!date) return null;
    const hms = parseHms(timeText);
    if (!hms) return null;
    return date.hour(hms.hh).minute(hms.mm).second(hms.ss).millisecond(0);
  };

  // Validate the custom time draft so invalid ranges cannot be applied or saved as defaults.
  const getCustomRangeValidationError = () => {
    if (timePreset !== 'custom') return null;
    if (!customRange?.[0] || !customRange?.[1]) {
      return 'Please select both start and end time';
    }
    const startWithTime = bindTimePart(customRange[0], customStartTimeText);
    const endWithTime = bindTimePart(customRange[1], customEndTimeText);
    if (!startWithTime || !endWithTime) {
      return 'Use valid time format HH:mm:ss';
    }
    if (startWithTime.isAfter(endWithTime)) {
      return 'Start time cannot be later than end time';
    }
    return null;
  };

  const customRangeValidationError = getCustomRangeValidationError();
  const isCustomRangeValid = !customRangeValidationError;

  const applyTimeSelection = async () => {
    if (timePreset === 'all') {
      const nextWindow: TimeWindow = {
        all_time: true,
        start_time: undefined,
        end_time: undefined,
        isCustomRange: false,
        preset: 'all',
      };
      setIsCustomRange(false);
      setActiveTimeWindow(nextWindow);
      await load({ timeWindow: nextWindow });
      return;
    }

    if (timePreset === 'custom') {
      if (customRangeValidationError) {
        message.error(customRangeValidationError);
        return;
      }
      const rangeDraft = customRange;
      if (!rangeDraft?.[0] || !rangeDraft?.[1]) {
        message.error('Please select both start and end time');
        return;
      }
      const startWithTime = bindTimePart(rangeDraft[0], customStartTimeText);
      const endWithTime = bindTimePart(rangeDraft[1], customEndTimeText);
      if (!startWithTime || !endWithTime) {
        message.error('Use valid time format HH:mm:ss');
        return;
      }
      const nextWindow: TimeWindow = {
        start_time: startWithTime.toISOString(),
        end_time: endWithTime.toISOString(),
        all_time: false,
        isCustomRange: true,
        preset: 'custom',
      };
      setIsCustomRange(true);
      setActiveTimeWindow(nextWindow);
      await load({ timeWindow: nextWindow });
      return;
    }

    const now = dayjs();
    const relativeRange = (() => {
      if (timePreset === '1h') return { start: now.subtract(1, 'hour'), end: now };
      if (timePreset === '7d') return { start: now.subtract(7, 'day'), end: now };
      return { start: now.subtract(24, 'hour'), end: now };
    })();
    const nextWindow: TimeWindow = {
      start_time: relativeRange.start.toISOString(),
      end_time: relativeRange.end.toISOString(),
      all_time: false,
      isCustomRange: false,
      preset: timePreset,
    };
    setIsCustomRange(false);
    setActiveTimeWindow(nextWindow);
    await load({ timeWindow: nextWindow });
  };

  // Apply a non-custom preset immediately so the toolbar behaves like a fixed SOC shortcut strip.
  const applyFixedPreset = async (preset: Exclude<TimeRangePreset, 'custom'>) => {
    if (preset === 'all') {
      const nextWindow: TimeWindow = {
        all_time: true,
        start_time: undefined,
        end_time: undefined,
        isCustomRange: false,
        preset: 'all',
      };
      setTimePreset('all');
      setIsCustomRange(false);
      setActiveTimeWindow(nextWindow);
      await load({ timeWindow: nextWindow });
      return;
    }

    const now = dayjs();
    const relativeRange = (() => {
      if (preset === '1h') return { start: now.subtract(1, 'hour'), end: now };
      if (preset === '7d') return { start: now.subtract(7, 'day'), end: now };
      return { start: now.subtract(24, 'hour'), end: now };
    })();
    const nextWindow: TimeWindow = {
      start_time: relativeRange.start.toISOString(),
      end_time: relativeRange.end.toISOString(),
      all_time: false,
      isCustomRange: false,
      preset,
    };
    setTimePreset(preset);
    setIsCustomRange(false);
    setActiveTimeWindow(nextWindow);
    await load({ timeWindow: nextWindow });
  };

  const handlePresetSelection = async (preset: TimeRangePreset) => {
    if (preset === 'custom') {
      setTimePreset('custom');
      setIsCustomRange(true);
      return;
    }
    await applyFixedPreset(preset);
  };

  // Save the currently active dashboard window as a durable front-end default.
  const handleSaveDefaultTimeWindow = () => {
    if (timePreset === 'custom' && customRangeValidationError) {
      message.error(customRangeValidationError);
      return;
    }
    writeStoredDefaultTimeWindow(activeTimeWindowRef.current);
    message.success(`Saved ${selectedRangeLabel()} as the default dashboard time window`);
  };

  const categoryBreakdown = displayData?.category_breakdown;
  const severityDistribution = displayData?.severity_distribution;
  const metricUnavailable = (name: string) => !!displayData?.unavailable_metrics?.includes(name);
  const renderTrendEmpty = (name: string) => (
    <div style={{ height: 320, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Empty description={metricUnavailable(name) ? 'Metric unavailable' : 'No trend data available'} />
    </div>
  );
  const panelRefresh = (panelKey: string, ariaLabel = 'Refresh panel') => (
    <Button
      size="small"
      type="text"
      icon={<ReloadOutlined />}
      onClick={() => load({ panelKey, showGlobalSpinner: false })}
      loading={activePanelRefresh === panelKey}
      aria-label={ariaLabel}
    />
  );

  const animatedRecentAlerts = useAnimatedNumber((displayData?.recent_1h_alerts ?? 0) as number, 600);
  const animatedTotalAlerts = useAnimatedNumber(displayData?.total ?? 0, 600);
  const animatedDataSources = useAnimatedNumber((displayData?.data_source_count ?? 0) as number, 600);
  const animatedEnabledRules = useAnimatedNumber((displayData?.enabled_siem_rule_count ?? 0) as number, 600);
  const animatedDetections = useAnimatedNumber((displayData?.siem_rule_detected_count_1h ?? 0) as number, 600);

  const renderOverviewMetricCard = (title: string, value: number, panelKey: string, ariaLabel: string) => (
    // Shared card renderer keeps all overview KPI cards visually symmetric.
    <Card
      key={panelKey}
      {...pp(panelKey)}
      className={`dashboard-kpi-card${pp(panelKey).className ? ` ${pp(panelKey).className}` : ''}`}
      title={title}
      extra={panelRefresh(panelKey, ariaLabel)}
      style={{ width: '100%', minWidth: 0 }}
      styles={{ body: { minHeight: 78 } }}
    >
      <Statistic
        value={!displayData || metricUnavailable(KPI_METRICS[panelKey]) ? '\u2014' : value}
        loading={!displayData && loading}
        valueStyle={{ transition: 'all 0.5s cubic-bezier(.08,.82,.17,1)' }}
      />
    </Card>
  );

  // Reuse a single paged table-card renderer so bottom-row modules stay aligned without extra wrapper layers.
  const renderPagedTableCard = (
    title: string,
    panelKey: string,
    ariaLabel: string,
    columns: Array<any>,
    dataSource: Array<any>,
  ) => {
    const hasRows = Array.isArray(dataSource) && dataSource.length > 0;
    return (
    <Card
      className="dashboard-table-card"
      title={title}
      extra={panelRefresh(panelKey, ariaLabel)}
      styles={{ body: { padding: '8px 12px 12px' } }}
    >
      {hasRows ? (
        <Table
          size="small"
          tableLayout="fixed"
          rowKey={(r) => r.name}
          pagination={{
            pageSize: 5,
            size: 'small',
            hideOnSinglePage: true,
            position: ['bottomCenter'],
          }}
          columns={columns}
          dataSource={dataSource as any}
        />
      ) : (
        // Render a flat empty state so "no data" does not create a second visual card via Ant Table internals.
        <div className="dashboard-table-empty-state">
          <div className="dashboard-table-empty-head">
            {columns.map((column, index) => (
              <span key={String(column?.dataIndex || column?.key || index)}>
                {String(column?.title || '')}
              </span>
            ))}
          </div>
          <div className="dashboard-table-empty-body">
            <Empty description={metricUnavailable(panelKey) ? 'Metric unavailable' : 'No data'} />
          </div>
        </div>
      )}
    </Card>
    );
  };

  const timeParams = {
    start_time: activeTimeWindow.start_time,
    end_time: activeTimeWindow.end_time,
    all_time: activeTimeWindow.all_time,
  };

  const isCustomPresetActive = timePreset === 'custom';

  const kpiDefs: Record<string, [string, number, string]> = {
    kpi_last_hour: ['Alerts in Last Hour', animatedRecentAlerts, 'Refresh Alerts in Last Hour'],
    kpi_total_alerts: ['Total Alerts', animatedTotalAlerts, 'Refresh Total Alerts'],
    kpi_data_sources: ['Data Sources', animatedDataSources, 'Refresh Data Sources'],
    kpi_enabled_rules: ['Enabled SIEM Rules', animatedEnabledRules, 'Refresh Enabled SIEM Rules'],
    kpi_detections_1h: ['Detections (Last Hour)', animatedDetections, 'Refresh Detections in Last Hour'],
  };

  const panels: Record<string, React.ReactNode> = {
    coverage: (
      <Col span={24} {...pp('coverage')}>
        <CoverageOverviewSection key={platform} platform={platform} onConfigure={() => setActiveTab('coverage')} />
      </Col>
    ),
    category: (
      <Col {...pp('category')} xs={24} lg={10}>
        <Card className="dashboard-equal-card" title="Alert Category Breakdown" extra={panelRefresh('category_breakdown', 'Refresh Alert Category Breakdown')}>
          {hasEntries(categoryBreakdown) ? (
            <Pie
              key={`category-pie-${themeMode}`}
              data={Object.entries(categoryBreakdown as Record<string, number>).map(([type, value]) => ({ type, value }))}
              angleField="value"
              colorField="type"
              radius={0.8}
              height={320}
              padding={[12, 12, 72, 12]}
              label={false}
              legend={{
                color: {
                  title: false,
                  position: 'bottom',
                  rowPadding: 8,
                  itemMarkerSize: 10,
                  itemLabelFill: chartTextColor,
                  itemValueFill: chartSubtleTextColor,
                },
              }}
              tooltip={{
                title: (d: any) => `${d?.type ?? ''}`,
                items: [
                  (d: any) => ({ name: 'Count', value: String(d?.value ?? 0) }),
                ],
              }}
            />
          ) : (
            <div style={{ height: 320, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Empty description={metricUnavailable('category_breakdown') ? 'Metric unavailable' : 'No category data'} />
            </div>
          )}
        </Card>
      </Col>
    ),
    trend: (
      <Col {...pp('trend')} xs={24} lg={14}>
        {displayData && (
          <Card
            className="dashboard-equal-card"
            title="Alert Trend"
            extra={
              <Space>
                {panelRefresh('alert_trend', 'Refresh Alert Trend')}
                <span style={{ color: chartTextColor }}>Group by</span>
                <Select
                  size="small"
                  value={trendGroupBy}
                  onChange={(v) => setTrendGroupBy(v as 'hour' | 'day')}
                  style={{ width: 120 }}
                  options={[
                    { label: '1 hour', value: 'hour' },
                    { label: '1 day', value: 'day' },
                  ]}
                />
                <Button size="small" onClick={() => openDebugModal('alert_trend')}>View data</Button>
              </Space>
            }
          >
            {hasSeriesRows(displayData?.alert_trend_series) ? (
              <Column
                data={bucketizeStackedSeries(displayData.alert_trend_series, trendGroupBy).map((r) => ({
                  time: r.time,
                  severity: r.series,
                  count: r.value,
                }))}
                xField="time"
                yField="count"
                colorField="severity"
                stack={{
                  // bottom -> top
                  orderBy: (d: any) =>
                    ({ low: 0, medium: 1, high: 2, critical: 3, unknown: 4 } as any)[
                      String(d?.severity ?? 'unknown').toLowerCase()
                    ] ?? 99,
                }}
                scale={{
                  x: { type: 'band' },
                  color: {
                    domain: ['low', 'medium', 'high', 'critical', 'unknown'],
                    range: ['#1677ff', '#fadb14', '#fa8c16', '#ff4d4f', '#8c8c8c'],
                  },
                }}
                height={320}
                label={false}
                tooltip={{ showMarkers: false }}
                axis={{
                  x: {
                    title: false,
                    labelFill: chartTextColor,
                    labelAutoRotate: true,
                    labelFormatter: (v: any) => {
                      const s = String(v ?? '');
                      // show timestamp under x-axis
                      if (s.includes('T')) return s.replace('T', ' ') + ':00';
                      return s;
                    },
                  },
                  y: { title: false, labelFill: chartTextColor },
                }}
                legend={{
                  color: {
                    title: false,
                    position: 'top',
                    itemLabelFill: chartTextColor,
                  },
                }}
              />
            ) : hasTrendMap(displayData?.alert_trend) ? (
              <Column
                data={bucketizeTimeSeries(displayData.alert_trend, trendGroupBy).map((d) => ({ time: d.time, count: d.value }))}
                xField="time"
                yField="count"
                colorField="time"
                legend={false}
                height={320}
                label={false}
                tooltip={{ showMarkers: false }}
                axis={{ x: false }}
              />
            ) : renderTrendEmpty('alert_trend')}
          </Card>
        )}
      </Col>
    ),
    severity: (
      <Col {...pp('severity')} xs={24} lg={10}>
        <Card className="dashboard-equal-card" title="Alert Severity Distribution" extra={panelRefresh('severity_distribution', 'Refresh Alert Severity Distribution')}>
          {hasEntries(severityDistribution) ? (
            <Pie
              key={`severity-pie-${themeMode}`}
              data={Object.entries(severityDistribution as Record<string, number>).map(([type, value]) => ({ type, value }))}
              angleField="value"
              colorField="type"
              radius={0.8}
              height={320}
              padding={[12, 12, 72, 12]}
              label={false}
              legend={{
                color: {
                  title: false,
                  position: 'bottom',
                  rowPadding: 8,
                  itemMarkerSize: 10,
                  itemLabelFill: chartTextColor,
                  itemValueFill: chartSubtleTextColor,
                },
              }}
              tooltip={{
                title: (d: any) => `${d?.type ?? ''}`,
                items: [
                  (d: any) => ({ name: 'Count', value: String(d?.value ?? 0) }),
                ],
              }}
            />
          ) : (
            <div style={{ height: 320, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Empty description={metricUnavailable('severity_distribution') ? 'Metric unavailable' : 'No severity data'} />
            </div>
          )}
        </Card>
      </Col>
    ),
    score: (
      <Col {...pp('score')} xs={24} lg={14}>
        {displayData && (
          <Card
            className="dashboard-equal-card"
            title="Alert Score Trend"
            extra={
              <Space>
                {panelRefresh('alert_score_trend', 'Refresh Alert Score Trend')}
                <span style={{ color: chartTextColor }}>Group by</span>
                <Select
                  size="small"
                  value={scoreGroupBy}
                  onChange={(v) => setScoreGroupBy(v as 'hour' | 'day')}
                  style={{ width: 120 }}
                  options={[
                    { label: '1 hour', value: 'hour' },
                    { label: '1 day', value: 'day' },
                  ]}
                />
                <Button size="small" onClick={() => openDebugModal('alert_score_trend')}>View data</Button>
              </Space>
            }
          >
            {hasSeriesRows(displayData?.alert_score_trend_series) ? (
              <Column
                data={bucketizeStackedSeries(displayData.alert_score_trend_series, scoreGroupBy).map((r) => ({
                  time: r.time,
                  severity: r.series,
                  score: r.value,
                }))}
                xField="time"
                yField="score"
                colorField="severity"
                stack={{
                  // bottom -> top
                  orderBy: (d: any) =>
                    ({ low: 0, medium: 1, high: 2, critical: 3, unknown: 4 } as any)[
                      String(d?.severity ?? 'unknown').toLowerCase()
                    ] ?? 99,
                }}
                scale={{
                  x: { type: 'band' },
                  color: {
                    domain: ['low', 'medium', 'high', 'critical', 'unknown'],
                    range: ['#1677ff', '#fadb14', '#fa8c16', '#ff4d4f', '#8c8c8c'],
                  },
                }}
                height={320}
                label={false}
                tooltip={{ showMarkers: false }}
                axis={{
                  x: {
                    title: false,
                    labelFill: chartTextColor,
                    labelAutoRotate: true,
                    labelFormatter: (v: any) => {
                      const s = String(v ?? '');
                      if (s.includes('T')) return s.replace('T', ' ') + ':00';
                      return s;
                    },
                  },
                  y: { title: false, labelFill: chartTextColor },
                }}
                legend={{
                  color: {
                    title: false,
                    position: 'top',
                    itemLabelFill: chartTextColor,
                  },
                }}
              />
            ) : hasTrendMap(displayData?.alert_score_trend) ? (
              <Column
                data={bucketizeTimeSeries(displayData.alert_score_trend, scoreGroupBy).map((d) => ({ time: d.time, score: d.value }))}
                xField="time"
                yField="score"
                colorField="time"
                legend={false}
                height={320}
                label={false}
                tooltip={{ showMarkers: false }}
                axis={{ x: false }}
              />
            ) : renderTrendEmpty('alert_score_trend')}
          </Card>
        )}
      </Col>
    ),
    ips: (
      <Col {...pp('ips')} xs={24} md={12} xl={6}>
        {renderPagedTableCard(
          'Top Source 10 IP',
          'top_source_ips',
          'Refresh Top Source 10 IP',
          [
            { title: 'IP', dataIndex: 'name', ellipsis: true },
            { title: 'Count', dataIndex: 'count', width: 90, align: 'right' as const },
          ],
          (displayData?.top_source_ips ?? []) as any[],
        )}
      </Col>
    ),
    users: (
      <Col {...pp('users')} xs={24} md={12} xl={6}>
        {renderPagedTableCard(
          'Top 10 Users',
          'top_users',
          'Refresh Top 10 Users',
          [
            { title: 'User', dataIndex: 'name', ellipsis: true },
            { title: 'Count', dataIndex: 'count', width: 90, align: 'right' as const },
          ],
          (displayData?.top_users ?? []) as any[],
        )}
      </Col>
    ),
    sources: (
      <Col {...pp('sources')} xs={24} md={12} xl={6}>
        {renderPagedTableCard(
          'Top 10 Sources',
          'top_sources',
          'Refresh Top 10 Sources',
          [
            { title: 'Source', dataIndex: 'name', ellipsis: true },
            { title: 'Count', dataIndex: 'count', width: 90, align: 'right' as const },
          ],
          (displayData?.top_sources ?? []) as any[],
        )}
      </Col>
    ),
    rules: (
      <Col {...pp('rules')} xs={24} md={12} xl={6}>
        {renderPagedTableCard(
          'Top 10 Rules',
          'top_rules',
          'Refresh Top 10 Rules',
          [
            {
              title: 'Rule',
              dataIndex: 'name',
              ellipsis: true,
              render: (value: string) => (
                <span style={{ display: 'inline-block', width: '100%', wordBreak: 'break-all' }}>{value}</span>
              ),
            },
            { title: 'Count', dataIndex: 'count', width: 90, align: 'right' as const },
          ],
          (displayData?.top_rules ?? []) as any[],
        )}
      </Col>
    ),
    funnel: (
      <Col span={24} {...pp('funnel')}>
    <div className="dashboard-section-block">
      <EventFlowChart
        key={platform}
        platform={platform}
        startTime={timeParams.start_time}
        endTime={timeParams.end_time}
        allTime={timeParams.all_time}
      />
    </div>
      </Col>
    ),
  };

  const timePicker = (
        <div className="dashboard-time-anchor" ref={timeMenuRef}>
          {/* Collapse the time controls into a compact trigger so the header preserves title space. */}
          <button
            type="button"
            className={`dashboard-time-trigger${isTimeMenuOpen ? ' is-open' : ''}`}
            onClick={() => setIsTimeMenuOpen((open) => !open)}
            aria-haspopup="dialog"
            aria-expanded={isTimeMenuOpen}
          >
            <span className="dashboard-time-trigger-label">{selectedRangeLabel()}</span>
            <span className="dashboard-time-trigger-caret">{isTimeMenuOpen ? '▴' : '▾'}</span>
          </button>
          {/* Keep refresh/custom-range context inline so the toolbar stays compact above the fold. */}
          <div className="dashboard-time-meta">
            <div className="dashboard-time-inline-status">
              {refreshing ? <Spin size="small" /> : null}
            </div>
            {isCustomRange ? (
              <Typography.Text className="dashboard-time-inline-hint" type="secondary">
                Custom window locked for auto-refresh
              </Typography.Text>
            ) : null}
          </div>
          {isTimeMenuOpen ? (
            <div
              className="dashboard-time-popover"
              role="dialog"
              aria-label="Dashboard time range selector"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="dashboard-time-popover-header">
                <ClockCircleOutlined />
                <span>Time Range</span>
              </div>
              {/* Vertical preset stack frees horizontal room while keeping time shortcuts one click away. */}
              <div className="dashboard-time-preset-stack" role="group" aria-label="Dashboard time presets">
                <Button block type={timePreset === '1h' ? 'primary' : 'default'} onClick={() => void handlePresetSelection('1h')}>1H</Button>
                <Button block type={timePreset === '24h' ? 'primary' : 'default'} onClick={() => void handlePresetSelection('24h')}>24H</Button>
                <Button block type={timePreset === '7d' ? 'primary' : 'default'} onClick={() => void handlePresetSelection('7d')}>7D</Button>
                <Button block type={timePreset === 'all' ? 'primary' : 'default'} onClick={() => void handlePresetSelection('all')}>ALL TIME</Button>
                <Button
                  block
                  className="dashboard-time-custom-button"
                  type={timePreset === 'custom' ? 'primary' : 'default'}
                  onClick={() => void handlePresetSelection('custom')}
                >
                  CUSTOM
                </Button>
              </div>
              {/* Keep custom inputs docked at the bottom of the popover and lock them until Custom is active. */}
              <div
                className={`dashboard-custom-time-grid${isCustomPresetActive ? ' is-active' : ' is-disabled'}`}
                aria-disabled={!isCustomPresetActive}
                onMouseDown={(e) => e.stopPropagation()}
              >
                <div className="dashboard-custom-time-field">
                  <Typography.Text type="secondary">Start</Typography.Text>
                  <Space.Compact style={{ width: '100%', marginTop: 4 }}>
                    <DatePicker
                      format="YYYY-MM-DD"
                      style={{ width: '62%' }}
                      disabled={!isCustomPresetActive}
                      getPopupContainer={(trigger) => trigger.parentElement || timeMenuRef.current || document.body}
                      value={customRange?.[0] ?? null}
                      onChange={(v) => setCustomRange([v, customRange?.[1] ?? null])}
                    />
                    <Input
                      style={{ width: '38%' }}
                      disabled={!isCustomPresetActive}
                      value={customStartTimeText}
                      placeholder="HH:mm:ss"
                      onChange={(e) => setCustomStartTimeText(sanitizeTimeText(e.target.value))}
                    />
                  </Space.Compact>
                </div>
                <div className="dashboard-custom-time-field">
                  <Typography.Text type="secondary">End</Typography.Text>
                  <Space.Compact style={{ width: '100%', marginTop: 4 }}>
                    <DatePicker
                      format="YYYY-MM-DD"
                      style={{ width: '46%' }}
                      disabled={!isCustomPresetActive}
                      getPopupContainer={(trigger) => trigger.parentElement || timeMenuRef.current || document.body}
                      value={customRange?.[1] ?? null}
                      onChange={(v) => setCustomRange([customRange?.[0] ?? null, v])}
                    />
                    <Input
                      style={{ width: '30%' }}
                      disabled={!isCustomPresetActive}
                      value={customEndTimeText}
                      placeholder="HH:mm:ss"
                      onChange={(e) => setCustomEndTimeText(sanitizeTimeText(e.target.value))}
                    />
                    <Button style={{ width: '24%' }} disabled={!isCustomPresetActive} onClick={handleSetEndToNow}>Now</Button>
                  </Space.Compact>
                </div>
                {/* Surface custom-range errors inline so invalid windows are immediately obvious. */}
                {isCustomPresetActive && customRangeValidationError ? (
                  <Typography.Text className="dashboard-custom-time-error" type="danger">
                    {customRangeValidationError}
                  </Typography.Text>
                ) : null}
              </div>
              <div className="dashboard-time-actions">
                {isCustomPresetActive ? (
                  <Button type="primary" disabled={!isCustomRangeValid} onClick={() => void applyTimeSelection()}>
                    Apply Custom
                  </Button>
                ) : null}
                <Button disabled={isCustomPresetActive && !isCustomRangeValid} onClick={handleSaveDefaultTimeWindow}>
                  Set as Default
                </Button>
              </div>
            </div>
          ) : null}
        </div>
  );

  return (
  <div className="dashboard-home-shell">
      <CoverageTour mode={activeTab} platform={platform} open={tourOpen} onClose={() => setTourOpen(false)} />
      <Tabs
        activeKey={activeTab}
        tabBarExtraContent={
          <Space className="dashboard-overview-controls" size={8} align="center" wrap>
            {activeTab === 'overview' && layoutEditing && !layoutIsDefault ? (
              <Button size="small" onClick={resetLayout}>Reset layout</Button>
            ) : null}
            {activeTab === 'overview' ? (
              <Button
                size="small"
                data-tour="ov-layout"
                type={layoutEditing ? 'primary' : 'default'}
                icon={<DragOutlined />}
                onClick={() => setLayoutEditing(!layoutEditing)}
              >
                {layoutEditing ? 'Done' : 'Customize layout'}
              </Button>
            ) : null}
            {activeTab === 'overview' ? timePicker : null}
            <Select<MonitoringPlatform>
              aria-label="Monitoring platform"
              value={platform}
              onChange={changePlatform}
              style={{ width: 112 }}
              options={[{ value: 'elk', label: 'ELK' }, { value: 'splunk', label: 'Splunk' }]}
            />
          </Space>
        }
        onChange={(key) => setActiveTab(key as 'overview' | 'coverage')}
        items={[
          {
            key: 'overview',
            label: 'Overview',
            children: (
      <div className="dashboard-section-stack">
      {displayData?.degraded && <Alert type="warning" showIcon message="Some dashboard metrics are temporarily unavailable." />}
      {/* One flat order: runs of KPI cards render as a grid, runs of other panels as a row, so a wide panel can be dragged above or between the cards. */}
      {panelSegments.map((segment) => segment.kpi ? (
        <div key={segment.ids[0]} className="dashboard-kpi-grid dashboard-kpi-grid-compact">
          {segment.ids.map((id) => {
            const [title, value, aria] = kpiDefs[id];
            return renderOverviewMetricCard(title, value, id, aria);
          })}
        </div>
      ) : (
        <Row key={segment.ids[0]} gutter={[16, 16]} style={{ alignItems: 'stretch' }}>
          {segment.ids.map((id) => (
            <React.Fragment key={id}>{panels[id]}</React.Fragment>
          ))}
        </Row>
      ))}
      </div>
            ),
          },
          { key: 'coverage', label: 'Coverage settings', children: <CoverageTab key={platform} platform={platform} /> },
        ]}
      />

      <Modal title={`Raw dashboard data ${debugKey ? ` - ${debugKey}` : ''}`} open={debugModalVisible} onCancel={() => setDebugModalVisible(false)} footer={<Button onClick={() => setDebugModalVisible(false)}>Close</Button>} width={800}>
        <pre style={{ maxHeight: '60vh', overflow: 'auto', whiteSpace: 'pre-wrap' }}>{getDebugContent()}</pre>
      </Modal>

    </div>
  );
};

export default Dashboard;
