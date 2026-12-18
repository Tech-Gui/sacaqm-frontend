// OurCityNewsWidget.js
// SACAQM Air Quality News Widget – complete self-contained screen
// All sub-components defined in this single file.

import React, {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from "react";
import { useLocation } from "react-router-dom";
import axios from "axios";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from "chart.js";
import { Line, Bar } from "react-chartjs-2";
import {
  Box,
  Typography,
  CircularProgress,
  Slider,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Switch,
  FormControlLabel,
  Modal,
  IconButton,
  Chip,
  Divider,
  Snackbar,
  Alert,
  Tooltip as MuiTooltip,
} from "@mui/material";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

// ─────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────
const API_BASE = (process.env.REACT_APP_API_BASE || "https://try-again-test-isaiah.app.cern.ch").replace(/\/$/, "");
const AGENT_BASE = (process.env.REACT_APP_AGENT_BASE || "https://ai-agent-deploy-ai-agent.app.cern.ch").replace(/\/$/, "");
const NEWS_WIDGET_BASE_URL = (process.env.REACT_APP_WIDGET_BASE_URL || window.location.origin).replace(/\/$/, "");
const WIDGET_CACHE_TTL_MS = 5 * 60 * 1000;
const WIDGET_TYPES = [
  "current-aqi",
  "pollutants",
  "trend",
  "alert",
  "agent-alert",
  "alert-signup",
  "station-info",
  "station-selector",
  "worst-stations",
];
const WIDGET_OPTIONS = [
  { value: "current-aqi", label: "Current air quality", description: "Latest hourly PM2.5 average and air quality category." },
  { value: "pollutants", label: "Pollutant breakdown", description: "Latest hourly averages across the available pollutants." },
  { value: "trend", label: "Pollution trend", description: "Historical hourly readings over a selectable time range." },
  { value: "alert", label: "Air quality alert", description: "Shows a notice when Johannesburg hourly PM2.5 exceeds the DFFE limit." },
  { value: "agent-alert", label: "Agentic AI air quality alert", description: "Displays AI-verified pollution incidents and investigation summaries from the past 24 hours." },
  { value: "alert-signup", label: "Personalised alert sign-up", description: "Lets readers subscribe with their name and email for personalised email and WhatsApp air quality alerts." },
  { value: "station-info", label: "Station information", description: "Location and details for a monitoring station." },
  { value: "station-selector", label: "Choose a station", description: "Lets readers choose a station and view its latest air quality." },
  { value: "worst-stations", label: "Highest pollution stations", description: "Shows the highest PM2.5 stations and rotates through them automatically." },
];
const TIME_RANGES = ["24h", "7d", "30d"];
const REFRESH_INTERVALS = [60, 120, 300];
const POLLUTANT_QUERY_KEYS = {
  pm2p5: "pm2p5",
  pm10: "pm10p0",
  pm10p0: "pm10p0",
  pm1p0: "pm1p0",
  nox: "nox",
  voc: "voc",
  co2: "co2",
};
const STATION_SLUGS = {
  slovoville: ["slovoville"],
  thulani: ["thulani"],
  "origin-centre": ["origin centre", "origin_centre"],
  "jb-marks": ["jb marks secondary", "j.b. marks secondary"],
  "ithemba-labs": ["ithemba labs", "ithemba labs 1"],
  milpark: ["milpark netcare"],
  lufhereng: ["lufhereng"],
};

function normalizeStationName(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

const EXCLUDED_LTE_SENSOR_IDS = new Set([
  "04B247824D38", // LTE 1/9
  "B4BFE9C9F870", // LTE 2/9
  "04B2478261F8", // LTE 3/9
  "04B24782F098", // LTE 4/9
  "04B24797D40C", // LTE 5/9
  "04B24782F180", // LTE 6/9
  "04B24782758C", // LTE 7/9
  "04B2478255E8", // LTE 8/9
  "04B247827564", // LTE 9/9
]);

function isLteStation(station) {
  const fields = [station?.name, station?.slug, station?.description];
  if (fields.some((value) => /(^|[^a-z])lte($|[^a-z])/i.test(String(value || "")))) {
    return true;
  }
  const sensorIds = Array.isArray(station?.sensorIds) ? station.sensorIds : [];
  return sensorIds.some((id) =>
    EXCLUDED_LTE_SENSOR_IDS.has(String(id || "").trim().toUpperCase())
  );
}

function isJohannesburgCityStation(station) {
  if (isLteStation(station)) return false;
  const cityFields = [station.city, station.municipality, station.location?.city, station.location?.municipality];
  const city = cityFields.find((value) => String(value || "").trim());
  const province = String(station.province || station.state || station.location?.province || "").toLowerCase();
  const country = String(station.country || station.countryName || station.location?.country || "").toLowerCase();
  return Boolean(city && /johannesburg/i.test(String(city)) && (!province || /gauteng/i.test(province)) && (!country || /south africa|\bza\b/i.test(country)));
}
function isJohannesburgStation(station) {
  if (isLteStation(station)) return false;
  const rawCountry = String(station.country || station.countryName || station.location?.country || "").toLowerCase();
  const country = rawCountry.replace(/[^a-z]/g, "");
  if (country && !["southafrica", "za", "rsa", "zaf"].includes(country) && !country.startsWith("southafrica")) return false;

  const rawLatitude = station.latitude ?? station.lat ?? station.location?.latitude ?? station.location?.lat;
  const rawLongitude = station.longitude ?? station.lng ?? station.location?.longitude ?? station.location?.lng;
  const latitude = Number(rawLatitude);
  const longitude = Number(rawLongitude);
  if (rawLatitude != null && String(rawLatitude).trim() !== "" && rawLongitude != null && String(rawLongitude).trim() !== "" && Number.isFinite(latitude) && Number.isFinite(longitude)) {
    return latitude >= -26.7 && latitude <= -25.8 && longitude >= 27.55 && longitude <= 28.55;
  }

  const city = String(station.city || station.municipality || station.location?.city || "").toLowerCase();
  const province = String(station.province || station.state || station.location?.province || "").toLowerCase();
  return /johannesburg|soweto/.test(city) && (!province || /gauteng/.test(province));
}

function readWidgetCache(key) {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) || "null");
    if (!value || typeof value.savedAt !== "number") return null;
    return { ...value, fresh: Date.now() - value.savedAt < WIDGET_CACHE_TTL_MS };
  } catch {
    return null;
  }
}

function writeWidgetCache(key, data) {
  try {
    window.localStorage.setItem(key, JSON.stringify({ data, savedAt: Date.now() }));
  } catch {
    // Storage can be disabled or full; the widget can still use live data.
  }
}

function stationReadingCacheKey(stationId) {
  return `sacaqm:widget:hourly-reading:${stationId}`;
}

function historyCacheKey(stationId, timeRange) {
  return `sacaqm:widget:history:${stationId}:${timeRange}`;
}

function computeLatestHourlyAverage(entries) {
  if (!Array.isArray(entries) || !entries.length) return null;
  const valid = entries
    .map((entry) => ({ entry, ms: new Date(entry?.timestamp).getTime() }))
    .filter(({ ms }) => Number.isFinite(ms));
  if (!valid.length) return null;
  const latestHourStart = Math.max(
    ...valid.map(({ ms }) => Math.floor(ms / 3600000) * 3600000)
  );
  const hourEntries = valid
    .filter(({ ms }) => Math.floor(ms / 3600000) * 3600000 === latestHourStart)
    .map(({ entry }) => entry);
  const fields = [
    "pm1p0",
    "pm2p5",
    "pm4p0",
    "pm10p0",
    "nox",
    "voc",
    "co2",
    "temperature",
    "humidity",
    "dba",
  ];
  const averaged = {
    timestamp: new Date(latestHourStart).toISOString(),
    count: hourEntries.length,
  };
  fields.forEach((field) => {
    const nums = hourEntries
      .map((row) => Number(row?.[field]))
      .filter(Number.isFinite);
    if (nums.length) {
      averaged[field] = nums.reduce((sum, n) => sum + n, 0) / nums.length;
    }
  });
  return averaged;
}

async function fetchStationLatestReading(station) {
  const sensorIds = Array.isArray(station.sensorIds)
    ? station.sensorIds.filter(Boolean)
    : [];
  const end = new Date().toISOString().split("T")[0];
  const start = new Date(Date.now() - 24 * 3600000).toISOString().split("T")[0];

  if (sensorIds.length) {
    const responses = await Promise.allSettled(
      sensorIds.map(async (sensorId) => {
        const { data } = await axios.get(`${API_BASE}/api/nodedata/aggregated`, {
          params: { sensor_id: sensorId, start, end, resolution: "hourly" },
        });
        return Array.isArray(data) ? data : data?.data || [];
      })
    );
    const entries = responses.flatMap((result) =>
      result.status === "fulfilled" && Array.isArray(result.value)
        ? result.value
        : []
    );
    const sorted = [...entries].sort(
      (a, b) => new Date(b.timestamp) - new Date(a.timestamp)
    );
    const latestHourly =
      sorted.find((entry) => entry && Number.isFinite(Number(entry.pm2p5))) ||
      sorted[0] ||
      null;
    if (latestHourly) return latestHourly;
  }

  // Fallback: compute the latest hour's average from raw station sensor data
  const { data: payload } = await axios.get(
    `${API_BASE}/api/stations/${encodeURIComponent(station._id)}/sensorData?days=1`
  );
  const rawEntries = Array.isArray(payload) ? payload : payload?.data || [];
  return computeLatestHourlyAverage(rawEntries);
}

function findStation(stations, identifier) {
  if (!identifier) return stations[0] || null;
  const requested = normalizeStationName(identifier);
  const aliases = (STATION_SLUGS[identifier.toLowerCase()] || []).map(
    normalizeStationName
  );
  return (
    stations.find(
      (station) =>
        String(station._id) === identifier ||
        normalizeStationName(station.slug) === requested ||
        normalizeStationName(station.name) === requested ||
        aliases.includes(normalizeStationName(station.name))
    ) || null
  );
}

function parseWidgetConfig(search) {
  const params = new URLSearchParams(search);
  const requestedWidget = params.get("widget") || "current-aqi";
  const requestedTheme = params.get("theme") || "light";
  const requestedPollutant = (params.get("pollutant") || "pm2p5").toLowerCase();
  const requestedRange = (params.get("timerange") || "24h").toLowerCase();
  const requestedRefresh = Number(params.get("refresh") || 300);
  const warnings = [];

  const widgetType = WIDGET_TYPES.includes(requestedWidget)
    ? requestedWidget
    : "current-aqi";
  if (widgetType !== requestedWidget) {
    warnings.push(`Unsupported widget "${requestedWidget}". Showing Current Air Quality.`);
  }

  const theme = ["light", "dark"].includes(requestedTheme)
    ? requestedTheme
    : "light";
  if (theme !== requestedTheme) {
    warnings.push(`Unsupported theme "${requestedTheme}". Using light theme.`);
  }

  const pollutant = POLLUTANT_QUERY_KEYS[requestedPollutant] || "pm2p5";
  if (!POLLUTANT_QUERY_KEYS[requestedPollutant]) {
    warnings.push(`Unsupported pollutant "${requestedPollutant}". Using PM2.5.`);
  }

  const timeRange = TIME_RANGES.includes(requestedRange)
    ? requestedRange
    : "24h";
  if (timeRange !== requestedRange) {
    warnings.push(`Unsupported time range "${requestedRange}". Using 24h.`);
  }

  const refreshSeconds = REFRESH_INTERVALS.includes(requestedRefresh)
    ? requestedRefresh
    : 300;
  if (refreshSeconds !== requestedRefresh) {
    warnings.push("Refresh must be 60, 120, or 300 seconds. Using 300 seconds.");
  }

  return {
    station: params.get("station"),
    widgetType,
    embed: params.get("embed") === "1",
    demoAlert: params.get("demoAlert") === "1",
    theme,
    pollutant,
    timeRange,
    refreshSeconds,
    warnings,
  };
}

const COLORS = {
  navyDark: "#1a1a2e",
  red: "#e63946",
  bg: "#f8f9fa",
  white: "#ffffff",
  widgetBorder: "1px solid #e2e8f0",
  widgetShadow: "none",
  bodyText: "#2d3748",
  mutedLabel: "#64748b",
};

const DEMO_SCENARIOS = {
  Good: {
    pm2p5: 42,
    pm10p0: 85,
    pm1p0: 28,
    nox: 15,
    voc: 45,
    co2: 420,
    temperature: 22,
    humidity: 48,
  },
  Moderate: {
    pm2p5: 128,
    pm10p0: 215,
    pm1p0: 78,
    nox: 42,
    voc: 120,
    co2: 680,
    temperature: 26,
    humidity: 55,
  },
  High: {
    pm2p5: 178,
    pm10p0: 265,
    pm1p0: 112,
    nox: 87,
    voc: 220,
    co2: 890,
    temperature: 29,
    humidity: 62,
  },
  "Very High": {
    pm2p5: 228,
    pm10p0: 315,
    pm1p0: 145,
    nox: 135,
    voc: 320,
    co2: 1050,
    temperature: 31,
    humidity: 66,
  },
  Hazardous: {
    pm2p5: 280,
    pm10p0: 370,
    pm1p0: 185,
    nox: 168,
    voc: 380,
    co2: 1250,
    temperature: 32,
    humidity: 68,
  },
};

const DEMO_STATIONS = [
  {
    _id: "demo-slovoville",
    slug: "slovoville",
    name: "Slovoville",
    city: "Soweto",
    province: "Gauteng",
    latitude: -26.218879,
    longitude: 27.763986,
    sensorIds: ["SV-001"],
    lastSeen: new Date().toISOString(),
    visibility: "public",
  },
  {
    _id: "demo-thulani",
    slug: "thulani",
    name: "Thulani",
    city: "Soweto",
    province: "Gauteng",
    latitude: -26.216588,
    longitude: 27.827818,
    sensorIds: ["TH-001"],
    lastSeen: new Date().toISOString(),
    visibility: "public",
  },
  {
    _id: "demo-origin",
    slug: "origin-centre",
    name: "Origin Centre",
    city: "Johannesburg",
    province: "Gauteng",
    latitude: -26.193147,
    longitude: 28.028561,
    sensorIds: ["OC-001"],
    lastSeen: new Date().toISOString(),
    visibility: "public",
  },
  {
    _id: "demo-jbmarks",
    slug: "jb-marks",
    name: "J.B. Marks Secondary",
    city: "Johannesburg",
    province: "Gauteng",
    latitude: -26.204235,
    longitude: 27.858468,
    sensorIds: ["JB-001"],
    lastSeen: new Date().toISOString(),
    visibility: "public",
  },
  {
    _id: "demo-ithemba",
    slug: "ithemba-labs",
    name: "iThemba Labs",
    city: "Johannesburg",
    province: "Gauteng",
    latitude: -26.185896,
    longitude: 28.029644,
    sensorIds: ["IT-001"],
    lastSeen: new Date().toISOString(),
    visibility: "public",
  },
  {
    _id: "demo-milpark",
    slug: "milpark",
    name: "Milpark Netcare",
    city: "Johannesburg",
    province: "Gauteng",
    latitude: -26.181013,
    longitude: 28.017517,
    sensorIds: ["MN-001"],
    lastSeen: new Date().toISOString(),
    visibility: "public",
  },
  {
    _id: "demo-lufhereng",
    slug: "lufhereng",
    name: "Lufhereng",
    city: "Soweto",
    province: "Gauteng",
    latitude: -26.2395,
    longitude: 27.8009,
    sensorIds: ["LF-001"],
    lastSeen: new Date().toISOString(),
    visibility: "public",
  },
];

// ─────────────────────────────────────────────
// 1. classifyAQI — DFFE / SA NAAQS Hourly Average Thresholds (µg/m³)
// ─────────────────────────────────────────────
const DFFE_HOURLY_PM25_LIMIT = 103;
const DFFE_HOURLY_PM10_LIMIT = 190;

function classifyAQI(pm25) {
  const v = Number(pm25);
  if (pm25 == null || !Number.isFinite(v))
    return {
      label: "Unavailable",
      color: "#94a3b8",
      bgColor: "#f1f5f9",
      textColor: "#475569",
      borderColor: "#cbd5e1",
      description: "No hourly PM2.5 average is available",
    };
  if (v <= 103)
    return {
      label: "Good",
      color: "#16a34a",
      bgColor: "#dcfce7",
      textColor: "#15803d",
      borderColor: "#86efac",
      description: "Air quality is satisfactory",
    };
  if (v <= 153)
    return {
      label: "Moderate",
      color: "#eab308",
      bgColor: "#fef9c3",
      textColor: "#854d0e",
      borderColor: "#fde047",
      description: "Moderate hourly pollution; sensitive groups should take care",
    };
  if (v <= 203)
    return {
      label: "High",
      color: "#f97316",
      bgColor: "#ffedd5",
      textColor: "#c2410c",
      borderColor: "#fdba74",
      description: "Unhealthy for sensitive groups",
    };
  if (v <= 253)
    return {
      label: "Very High",
      color: "#ef4444",
      bgColor: "#fee2e2",
      textColor: "#b91c1c",
      borderColor: "#fca5a5",
      description: "Unhealthy for all groups",
    };
  return {
    label: "Hazardous",
    color: "#a855f7",
    bgColor: "#f3e8ff",
    textColor: "#7e22ce",
    borderColor: "#d8b4fe",
    description: "Severe air pollution; avoid outdoor exposure",
  };
}

function classifyPM10Hourly(pm10) {
  const v = Number(pm10);
  if (pm10 == null || !Number.isFinite(v))
    return { label: "Unavailable", color: "#94a3b8" };
  if (v <= 190) return { label: "Good", color: "#16a34a" };
  if (v <= 240) return { label: "Moderate", color: "#eab308" };
  if (v <= 290) return { label: "High", color: "#f97316" };
  if (v <= 340) return { label: "Very High", color: "#ef4444" };
  return { label: "Hazardous", color: "#a855f7" };
}

// ─────────────────────────────────────────────
// Generate demo historical trend (24 hours)
// ─────────────────────────────────────────────
function generateDemoHistory(baseValues, field = "pm2p5", points = 24) {
  const base = baseValues[field] ?? baseValues.pm2p5 ?? 20;
  const now = Date.now();
  return Array.from({ length: points }, (_, i) => {
    const jitter = (Math.random() - 0.5) * base * 0.3;
    const sinWave = Math.sin((i / points) * Math.PI) * base * 0.2;
    return {
      timestamp: new Date(now - (points - i) * 3600 * 1000).toISOString(),
      [field]: Math.max(0, parseFloat((base + jitter + sinWave).toFixed(1))),
      pm2p5: Math.max(
        0,
        parseFloat(
          (
            (baseValues.pm2p5 ?? 20) +
            (Math.random() - 0.5) * (baseValues.pm2p5 ?? 20) * 0.3
          ).toFixed(1)
        )
      ),
      pm10p0: Math.max(
        0,
        parseFloat(
          (
            (baseValues.pm10p0 ?? 40) +
            (Math.random() - 0.5) * (baseValues.pm10p0 ?? 40) * 0.3
          ).toFixed(1)
        )
      ),
      nox: Math.max(
        0,
        parseFloat(
          (
            (baseValues.nox ?? 20) +
            (Math.random() - 0.5) * (baseValues.nox ?? 20) * 0.3
          ).toFixed(1)
        )
      ),
      co2: Math.max(
        300,
        parseFloat(
          (
            (baseValues.co2 ?? 420) +
            (Math.random() - 0.5) * 50
          ).toFixed(1)
        )
      ),
    };
  });
}

// ─────────────────────────────────────────────
// 2. useAirQualityData custom hook
// ─────────────────────────────────────────────
function useAirQualityData(
  stationId,
  demoMode,
  demoScenario,
  demoValues,
  timeRange
) {
  const [stations, setStations] = useState([]);
  const [selectedStation, setSelectedStation] = useState(null);
  const [latestReading, setLatestReading] = useState(null);
  const [historicalData, setHistoricalData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [fetchTick, setFetchTick] = useState(0);

  const refetch = useCallback(() => setFetchTick((t) => t + 1), []);

  // Demo mode
  useEffect(() => {
    if (!demoMode) return;
    const baseScenario = DEMO_SCENARIOS[demoScenario] || DEMO_SCENARIOS.Good;
    const merged = { ...baseScenario, ...demoValues };
    const joburgStations = DEMO_STATIONS.filter(isJohannesburgStation);
    setStations(joburgStations);
    const st = findStation(joburgStations, stationId);
    setSelectedStation(st);
    setLatestReading({ ...merged, timestamp: new Date().toISOString() });
    const historyPoints =
      timeRange === "30d" ? 720 : timeRange === "7d" ? 168 : 24;
    setHistoricalData(generateDemoHistory(merged, "pm2p5", historyPoints));
    setLoading(false);
    setError(null);
  }, [demoMode, demoScenario, demoValues, stationId, timeRange]);

  // Live mode
  useEffect(() => {
    if (demoMode) return;
    let cancelled = false;
    const stationCache = readWidgetCache("sacaqm:widget:joburg-stations:v2");
    const cachedStations = Array.isArray(stationCache?.data) ? stationCache.data.filter(isJohannesburgStation) : [];
    const cachedTarget = findStation(cachedStations, stationId) || (!stationId ? cachedStations[0] : null);
    const cachedReading = cachedTarget ? readWidgetCache(stationReadingCacheKey(cachedTarget._id)) : null;
    const cachedHistory = cachedTarget ? readWidgetCache(historyCacheKey(cachedTarget._id, timeRange)) : null;

    if (cachedStations.length) setStations(cachedStations);
    if (cachedTarget) {
      setSelectedStation(cachedTarget);
      if (cachedReading?.data) setLatestReading(cachedReading.data);
      if (Array.isArray(cachedHistory?.data)) setHistoricalData(cachedHistory.data);
    }

    const stationCacheFresh = Boolean(stationCache?.fresh);
    const targetCacheFresh = Boolean(cachedTarget && cachedReading?.fresh);
    const historyFresh = !cachedTarget?.sensorIds?.length || Boolean(cachedHistory?.fresh);
    if (stationCacheFresh && targetCacheFresh && historyFresh) {
      setLoading(false);
      setError(null);
      return () => { cancelled = true; };
    }

    // Keep cached content visible during refresh; show skeletons only on first load.
    setLoading(!cachedReading?.data);
    setError(null);

    const run = async () => {
      try {
        let joburgStations = cachedStations;
        if (!stationCacheFresh) {
          const { data: stList } = await axios.get(`${API_BASE}/api/stations`);
          if (cancelled) return;
          const stationList = Array.isArray(stList) ? stList : stList?.stations;
          joburgStations = Array.isArray(stationList)
            ? stationList.filter((station) => (station.visibility === "public" || !station.visibility) && isJohannesburgStation(station))
            : [];
          writeWidgetCache("sacaqm:widget:joburg-stations:v2", joburgStations);
        }
        if (cancelled) return;
        setStations(joburgStations);

        if (!joburgStations.length) {
          setSelectedStation(null);
          setLatestReading(null);
          setHistoricalData([]);
          setError("No public Johannesburg monitoring stations are currently available.");
          setLoading(false);
          return;
        }

        const target = findStation(joburgStations, stationId) || (!stationId ? joburgStations[0] : null);
        if (!target) {
          if (stationId) {
            setError(`Station "${stationId}" was not found in the Johannesburg network.`);
            setSelectedStation(null);
            setLatestReading(null);
            setHistoricalData([]);
          } else {
            setSelectedStation(joburgStations[0]);
            setError(null);
          }
          setLoading(false);
          return;
        }
        setSelectedStation(target);

        const readingCache = readWidgetCache(stationReadingCacheKey(target._id));
        let latest = readingCache?.data || null;
        if (!readingCache?.fresh) {
          latest = await fetchStationLatestReading(target) || latest;
          if (latest) writeWidgetCache(stationReadingCacheKey(target._id), latest);
        }
        if (cancelled) return;
        setLatestReading(latest);

        const sensorId =
          latest?.sensor_id ||
          (Array.isArray(target.sensorIds) ? target.sensorIds.find(Boolean) : null);

        // Fetch historical aggregated
        if (sensorId) {
          const end = new Date().toISOString().split("T")[0];
          const days = timeRange === "24h" ? 1 : Number.parseInt(timeRange, 10);
          const startDate = new Date(Date.now() - days * 24 * 3600000)
            .toISOString()
            .split("T")[0];
          const targetHistoryCache = readWidgetCache(historyCacheKey(target._id, timeRange));
          if (targetHistoryCache?.fresh && Array.isArray(targetHistoryCache.data)) {
            setHistoricalData(targetHistoryCache.data);
          } else try {
            const { data: aggData } = await axios.get(
              `${API_BASE}/api/nodedata/aggregated`,
              { params: { sensor_id: sensorId, start: startDate, end, resolution: "hourly" } }
            );
            if (cancelled) return;
            const history = Array.isArray(aggData) ? aggData : aggData?.data;
            const rows = Array.isArray(history) ? history : [];
            setHistoricalData(rows);
            writeWidgetCache(historyCacheKey(target._id, timeRange), rows);
          } catch {
            if (cancelled) return;
            if (!targetHistoryCache?.data) setHistoricalData([]);
          }
        } else {
          setHistoricalData([]);
        }
      } catch (err) {
        if (!cancelled) {
          const hasCachedReading = Boolean(cachedReading?.data);
          setError(hasCachedReading ? null : (err.response?.data?.message || err.message || "Could not load Johannesburg air quality readings."));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [demoMode, stationId, fetchTick, timeRange]);

  return {
    stations,
    selectedStation,
    latestReading,
    historicalData,
    loading,
    error,
    refetch,
  };
}

// ─────────────────────────────────────────────
// Skeleton placeholder
// ─────────────────────────────────────────────
function SkeletonBox({ w = "100%", h = 24, mb = 8, radius = 6 }) {
  return (
    <div
      style={{
        width: w,
        height: h,
        marginBottom: mb,
        borderRadius: radius,
        background: "linear-gradient(90deg, #e2e8f0 25%, #f1f5f9 50%, #e2e8f0 75%)",
        backgroundSize: "200% 100%",
        animation: "shimmer 1.4s infinite",
      }}
    />
  );
}

// ─────────────────────────────────────────────
// Widget wrapper
// ─────────────────────────────────────────────
function WidgetCard({
  children,
  accentColor = "#22c55e",
  style = {},
  bare = false,
  className = "",
  lastUpdated = null,
}) {
  return (
    <div
      className={`widget-card${bare ? " widget-card-bare" : ""}${className ? ` ${className}` : ""}`}
      style={{
        background: bare ? "transparent" : COLORS.white,
        borderRadius: bare ? 0 : 16,
        padding: bare ? 0 : "22px",
        boxShadow: "none",
        border: bare ? "none" : "1px solid #e6edf5",
        borderTop: bare ? "none" : `4px solid ${accentColor}`,
        ...style,
      }}
    >
      {children}
      {!bare && (
        <div
          className="widget-card-footer"
          style={{
            marginTop: 16,
            display: "flex",
            justifyContent: lastUpdated ? "space-between" : "flex-end",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "4px 12px",
            fontSize: "0.7rem",
            color: "#8a9ab0",
          }}
        >
          {lastUpdated && (
            <span className="widget-last-updated" style={{ color: "#64748b" }}>
              {lastUpdated}
            </span>
          )}
          <span style={{ marginLeft: "auto", textAlign: "right" }}>
            Powered by SACAQM · South African Clean Air Quality Monitoring
          </span>
        </div>
      )}
    </div>
  );
}

function WidgetLabel({ children }) {
  return (
    <div
      style={{
        fontSize: "0.72rem",
        textTransform: "uppercase",
        letterSpacing: "0.12em",
        color: "#49627f",
        fontFamily: "system-ui, sans-serif",
        marginBottom: 16,
        fontWeight: 750,
        textAlign: "center",
      }}
    >
      {children}
    </div>
  );
}

// ─────────────────────────────────────────────
// 3. CurrentAQIWidget
// ─────────────────────────────────────────────
function CurrentAQIWidget({ data, loading, isDemo, station, bare = false, lastUpdated = null }) {
  const aqi = classifyAQI(data?.pm2p5);
  return (
    <WidgetCard accentColor={aqi.color} bare={bare} className="aqi-publisher-card" lastUpdated={lastUpdated}>
      <div className="aqi-publisher-brand">
        <div className="aqi-brand-logo" aria-hidden="true"><span>≋</span></div>
        <div className="aqi-brand-name"><strong>SACAQM</strong><small>South African Clean Air Quality Monitoring</small></div>
        <span className="aqi-brand-divider" />
        <div className="aqi-brand-product"><strong>JOBURG AIR QUALITY</strong><small>Real-time data. Healthier communities.</small></div>
      </div>
      {loading ? (
        <>
          <SkeletonBox h={80} mb={8} />
          <SkeletonBox w="60%" h={18} />
        </>
      ) : (
        <div className="aqi-reading-layout">
          {/* Circle indicator */}
          <div
            style={{
              width: 90,
              height: 90,
              borderRadius: "50%",
              background: aqi.bgColor,
              border: `4px solid ${aqi.color}`,
              boxShadow: "none",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <span
              style={{
                fontSize: "1.5rem",
                fontWeight: 800,
                color: aqi.textColor,
                lineHeight: 1,
              }}
            >
              {Number.isFinite(Number(data?.pm2p5)) ? Number(data.pm2p5).toFixed(1) : "--"}
            </span>
            <span style={{ fontSize: "0.6rem", color: aqi.textColor }}>
              µg/m³
            </span>
            <span style={{ fontSize: "0.52rem", color: aqi.textColor, opacity: 0.85, marginTop: 1 }}>
              1-hr avg
            </span>
          </div>

          <div className="aqi-summary">
            <div
              className="aqi-alert-kicker"
              style={{
                color: Number(data?.pm2p5) > DFFE_HOURLY_PM25_LIMIT ? aqi.color : aqi.textColor,
              }}
            >
              {Number.isFinite(Number(data?.pm2p5)) && Number(data.pm2p5) > DFFE_HOURLY_PM25_LIMIT ? "AIR QUALITY ALERT · HOURLY AVG" : "HOURLY AVERAGE · AIR QUALITY"}
            </div>
            <div className="aqi-category-title" style={{ color: aqi.color }}>{aqi.label}</div>
            <div
              style={{ fontSize: "0.9rem", color: COLORS.bodyText, marginBottom: 6 }}
            >
              {aqi.description}
            </div>
            <div style={{ fontSize: "0.78rem", color: COLORS.mutedLabel }}>
              📍 {station?.name || "Unknown Station"} ·{" "}
              {station?.city || ""}, {station?.province || ""}
            </div>
            <div style={{ fontSize: "0.74rem", color: "#94a3b8", marginTop: 4 }}>
              Hourly avg:{" "}
              {data?.timestamp
                ? new Date(data.timestamp).toLocaleString()
                : "N/A"}
              {isDemo && (
                <span
                  style={{
                    marginLeft: 8,
                    background: "#fef9c3",
                    color: "#a16207",
                    padding: "1px 6px",
                    borderRadius: 4,
                    fontSize: "0.68rem",
                    fontWeight: 600,
                  }}
                >
                  DEMO
                </span>
              )}
            </div>
          </div>

          {/* Pollutant mini-grid */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "12px 18px",
            }}
          >
            {[
              { key: "pm1p0", label: "PM1.0", unit: "µg/m³" },
              { key: "pm10p0", label: "PM10", unit: "µg/m³" },
              { key: "nox", label: "NOx", unit: "ppb" },
              { key: "voc", label: "VOC", unit: "ppb" },
              { key: "co2", label: "CO₂", unit: "ppm" },
              { key: "temperature", label: "Temp", unit: "°C" },
            ].map(({ key, label, unit }) => (
              <div className="aqi-mini-metric" key={key}>
                <div
                  style={{ fontSize: "0.68rem", color: COLORS.mutedLabel }}
                >
                  {label}
                </div>
                <div
                  style={{
                    fontSize: "0.95rem",
                    fontWeight: 700,
                    color: COLORS.bodyText,
                  }}
                >
                  {Number.isFinite(Number(data?.[key])) ? Number(data[key]).toFixed(1) : "--"}
                  <span
                    style={{
                      fontSize: "0.6rem",
                      fontWeight: 400,
                      color: COLORS.mutedLabel,
                      marginLeft: 2,
                    }}
                  >
                    {unit}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </WidgetCard>
  );
}

// ─────────────────────────────────────────────
// 4. PollutantConcentrationsWidget
// ─────────────────────────────────────────────
const POLLUTANT_CONFIGS = [
  { key: "pm2p5", label: "PM2.5", unit: "µg/m³", max: 300, color: "#16a34a" },
  { key: "pm1p0", label: "PM1.0", unit: "µg/m³", max: 250, color: "#8b5cf6" },
  { key: "pm10p0", label: "PM10", unit: "µg/m³", max: 400, color: "#16a34a" },
  { key: "nox", label: "NOx", unit: "ppb", max: 200, color: "#f59e0b" },
  { key: "voc", label: "VOC", unit: "index", max: 500, color: "#10b981" },
  { key: "co2", label: "CO₂", unit: "ppm", max: 2000, color: "#0ea5e9" },
];

function PollutantConcentrationsWidget({
  data,
  loading,
  initialPollutant = "pm2p5",
  lastUpdated = null,
}) {
  const aqi = classifyAQI(data?.pm2p5);

  const chartData = useMemo(() => {
    if (!data) return null;
    const vals = POLLUTANT_CONFIGS.map((p) => {
      const rawVal = Number(data[p.key]);
      const value = Number.isFinite(rawVal) ? rawVal : 0;
      const barColor =
        p.key === "pm2p5"
          ? classifyAQI(data.pm2p5).color
          : p.key === "pm10p0"
            ? classifyPM10Hourly(data.pm10p0).color
            : p.color;
      return {
        label: p.label,
        value,
        hasValue: Number.isFinite(rawVal),
        pct: Math.min(100, (value / p.max) * 100),
        color: barColor,
      };
    });
    return vals;
  }, [data]);

  return (
    <WidgetCard accentColor={aqi.color} lastUpdated={lastUpdated}>
      <WidgetLabel>Pollutant Breakdown (Hourly Average)</WidgetLabel>
      {loading ? (
        Array.from({ length: 6 }).map((_, i) => <SkeletonBox key={i} h={28} mb={10} />)
      ) : (
        <>
          {/* Bar chart */}
          {chartData &&
            chartData.map(({ label, value, hasValue, pct, color }) => (
              <div key={label} style={{ marginBottom: 10 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "0.78rem",
                    marginBottom: 3,
                  }}
                >
                  <span style={{ color: COLORS.bodyText, fontWeight: 600 }}>
                    {label}
                  </span>
                  <span style={{ color: COLORS.mutedLabel }}>
                    {hasValue ? value.toFixed(1) : "--"}{" "}
                    {POLLUTANT_CONFIGS.find((p) => p.label === label)?.unit}
                  </span>
                </div>
                <div
                  style={{
                    height: 8,
                    background: "#e2e8f0",
                    borderRadius: 4,
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${pct}%`,
                      background: color,
                      borderRadius: 4,
                      transition: "width 0.6s ease",
                    }}
                  />
                </div>
              </div>
            ))}

          <div
            style={{
              marginTop: 10,
              padding: "8px 12px",
              background: aqi.bgColor,
              borderRadius: 8,
              fontSize: "0.78rem",
              color: aqi.textColor,
              fontWeight: 600,
            }}
          >
            Overall Air Quality (1-hr avg): {aqi.label} · PM2.5 = {Number.isFinite(Number(data?.pm2p5)) ? Number(data.pm2p5).toFixed(1) : "--"} µg/m³
          </div>
        </>
      )}
    </WidgetCard>
  );
}

// ─────────────────────────────────────────────
// 5. AQTrendChart
// ─────────────────────────────────────────────
function AQTrendChart({
  data,
  loading,
  isDemo,
  pollutant,
  onPollutantChange,
  initialTimeRange = "24h",
  lastUpdated = null,
}) {
  const [timeRange, setTimeRange] = useState(initialTimeRange);
  useEffect(() => setTimeRange(initialTimeRange), [initialTimeRange]);

  const chartPoints = useMemo(() => {
    if (!data || data.length === 0) return { labels: [], values: [] };
    const sorted = [...data].sort(
      (a, b) => new Date(a.timestamp) - new Date(b.timestamp)
    );
    const points = timeRange === "30d" ? 720 : timeRange === "7d" ? 168 : 24;
    const slice = sorted.slice(-points);
    return {
      labels: slice.map((d) => {
        const dt = new Date(d.timestamp);
        return timeRange === "24h"
          ? dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          : dt.toLocaleDateString([], { month: "short", day: "numeric" });
      }),
      values: slice.map((d) => d[pollutant] ?? 0),
    };
  }, [data, timeRange, pollutant]);

  const avgVal = chartPoints.values.length
    ? chartPoints.values.reduce((a, b) => a + b, 0) / chartPoints.values.length
    : 0;
  const lineColor =
    pollutant === "pm2p5"
      ? classifyAQI(avgVal).color
      : pollutant === "pm10p0"
        ? classifyPM10Hourly(avgVal).color
        : "#6366f1";

  const dffeThreshold =
    pollutant === "pm2p5"
      ? { value: DFFE_HOURLY_PM25_LIMIT, label: `DFFE Hourly Limit (${DFFE_HOURLY_PM25_LIMIT} µg/m³)` }
      : pollutant === "pm10p0"
        ? { value: DFFE_HOURLY_PM10_LIMIT, label: `DFFE Hourly Limit (${DFFE_HOURLY_PM10_LIMIT} µg/m³)` }
        : null;

  const chartDataObj = {
    labels: chartPoints.labels,
    datasets: [
      {
        label: POLLUTANT_CONFIGS.find((p) => p.key === pollutant)?.label || pollutant,
        data: chartPoints.values,
        borderColor: lineColor,
        backgroundColor: lineColor + "22",
        fill: true,
        tension: 0.4,
        pointRadius: 2,
        pointHoverRadius: 5,
      },
      // DFFE hourly threshold line for PM2.5 and PM10
      ...(dffeThreshold
        ? [
          {
            label: dffeThreshold.label,
            data: chartPoints.labels.map(() => dffeThreshold.value),
            borderColor: "#ef4444",
            borderDash: [6, 3],
            borderWidth: 1.5,
            pointRadius: 0,
            fill: false,
            tension: 0,
          },
        ]
        : []),
    ],
  };

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: "top", labels: { font: { size: 11 } } },
      tooltip: {
        callbacks: {
          label: (ctx) => ` ${ctx.parsed.y.toFixed(1)} ${POLLUTANT_CONFIGS.find((p) => p.key === pollutant)?.unit || ""}`,
        },
      },
    },
    scales: {
      x: {
        ticks: { font: { size: 10 }, maxRotation: 45 },
        grid: { color: "#f1f5f9" },
      },
      y: {
        ticks: { font: { size: 10 } },
        grid: { color: "#f1f5f9" },
        title: {
          display: true,
          text: POLLUTANT_CONFIGS.find((p) => p.key === pollutant)?.unit || "",
          font: { size: 11 },
        },
      },
    },
  };

  return (
    <WidgetCard accentColor={lineColor} lastUpdated={lastUpdated}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
          marginBottom: 12,
        }}
      >
        <WidgetLabel>Air Quality Trend</WidgetLabel>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {/* Pollutant selector */}
          <div style={{ display: "flex", gap: 4 }}>
            {POLLUTANT_CONFIGS.map((p) => (
              <button
                key={p.key}
                onClick={() => onPollutantChange(p.key)}
                style={{
                  padding: "3px 8px",
                  borderRadius: 4,
                  border: `1px solid ${p.color}`,
                  background: pollutant === p.key ? p.color : "transparent",
                  color: pollutant === p.key ? "#fff" : p.color,
                  cursor: "pointer",
                  fontSize: "0.7rem",
                  fontWeight: 600,
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          {/* Time range */}
          {TIME_RANGES.map((r) => (
            <button
              key={r}
              onClick={() => setTimeRange(r)}
              style={{
                padding: "3px 10px",
                borderRadius: 4,
                border: "1px solid #e2e8f0",
                background: timeRange === r ? COLORS.navyDark : "transparent",
                color: timeRange === r ? "#fff" : COLORS.mutedLabel,
                cursor: "pointer",
                fontSize: "0.75rem",
                fontWeight: 600,
              }}
            >
              {r.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      {loading ? (
        <SkeletonBox h={220} />
      ) : chartPoints.values.length === 0 ? (
        <div
          style={{
            height: 220,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: COLORS.mutedLabel,
            fontSize: "0.9rem",
          }}
        >
          No trend data available
          {isDemo ? " (demo)" : ""}
        </div>
      ) : (
        <div style={{ height: 220 }}>
          <Line data={chartDataObj} options={options} />
        </div>
      )}
    </WidgetCard>
  );
}

// ─────────────────────────────────────────────
// 6. StationInfoWidget
// ─────────────────────────────────────────────
function StationInfoWidget({ station, loading, isDemo, lastUpdated = null }) {
  const aqi = classifyAQI(undefined);
  return (
    <WidgetCard accentColor="#0ea5e9" className="widget-card-station-selector" lastUpdated={lastUpdated}>
      <WidgetLabel>Station Information</WidgetLabel>
      {loading ? (
        Array.from({ length: 5 }).map((_, i) => (
          <SkeletonBox key={i} h={18} mb={8} />
        ))
      ) : station ? (
        <div style={{ fontSize: "0.85rem", color: COLORS.bodyText }}>
          <div style={{ marginBottom: 6 }}>
            <span style={{ color: COLORS.mutedLabel }}>Name: </span>
            <strong>{station.name}</strong>
          </div>
          <div style={{ marginBottom: 6 }}>
            <span style={{ color: COLORS.mutedLabel }}>City: </span>
            {station.city || "Johannesburg"}
          </div>
          <div style={{ marginBottom: 6 }}>
            <span style={{ color: COLORS.mutedLabel }}>Province: </span>
            {station.province || "Gauteng"}
          </div>
          <div style={{ marginBottom: 6 }}>
            <span style={{ color: COLORS.mutedLabel }}>Coordinates: </span>
            {station.latitude?.toFixed(5)}, {station.longitude?.toFixed(5)}
          </div>
          <div style={{ marginBottom: 6 }}>
            <span style={{ color: COLORS.mutedLabel }}>Sensors: </span>
            {station.sensorIds?.length || 0} active
          </div>
          <div style={{ marginBottom: 6 }}>
            <span style={{ color: COLORS.mutedLabel }}>Last Seen: </span>
            {station.lastSeen
              ? new Date(station.lastSeen).toLocaleString()
              : "N/A"}
          </div>
          <div style={{ marginBottom: 6 }}>
            <span style={{ color: COLORS.mutedLabel }}>Network: </span>
            SACAQM Gauteng Node
          </div>
          {isDemo && (
            <div
              style={{
                marginTop: 8,
                padding: "4px 10px",
                background: "#fef9c3",
                borderRadius: 6,
                color: "#a16207",
                fontSize: "0.72rem",
                fontWeight: 600,
              }}
            >
              ⚠️ Demo Station Data
            </div>
          )}
        </div>
      ) : (
        <div style={{ color: COLORS.mutedLabel, fontSize: "0.85rem" }}>
          No station selected
        </div>
      )}
    </WidgetCard>
  );
}

// ─────────────────────────────────────────────
// 7. AQAlertWidget
// ─────────────────────────────────────────────
function useJohannesburgAverage(stations, refreshSeconds = 300) {
  const [average, setAverage] = useState(null);
  const averageStations = useMemo(() => stations.filter(isJohannesburgCityStation), [stations]);
  useEffect(() => {
    let cancelled = false;
    const update = async () => {
      const cached = averageStations.map((station) => ({ station, cache: readWidgetCache(stationReadingCacheKey(station._id)) }))
        .filter(({ cache }) => cache?.data && Number.isFinite(Number(cache.data.pm2p5)));
      if (cached.length) setAverage(cached.reduce((sum, item) => sum + Number(item.cache.data.pm2p5), 0) / cached.length);
      const stale = averageStations.filter((station) => !readWidgetCache(stationReadingCacheKey(station._id))?.fresh);
      const results = await Promise.allSettled(stale.map(async (station) => {
        const reading = await fetchStationLatestReading(station);
        if (reading) writeWidgetCache(stationReadingCacheKey(station._id), reading);
        return Number(reading?.pm2p5);
      }));
      if (cancelled) return;
      const values = new Map(cached.map(({ station, cache }) => [station._id, Number(cache.data.pm2p5)]));
      results.forEach((result, index) => { if (result.status === 'fulfilled' && Number.isFinite(result.value)) values.set(stale[index]._id, result.value); });
      if (values.size) setAverage([...values.values()].reduce((sum, value) => sum + value, 0) / values.size);
    };
    if (!averageStations.length) { setAverage(null); return undefined; }
    update();
    const timer = window.setInterval(update, refreshSeconds * 1000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [averageStations, refreshSeconds]);
  return average;
}
function AQAlertWidget({ data, alertActive, isDemo, station, loading, averagePm25, lastUpdated = null }) {
  const pm25 = Number(data?.pm2p5);
  const alertPm25 = Number(averagePm25);
  const hasAverage = Number.isFinite(alertPm25);
  const show = alertActive || (hasAverage && alertPm25 > DFFE_HOURLY_PM25_LIMIT);
  if (!show) {
    const hasReading = hasAverage;
    return (
      <div className={`aq-alert-banner${hasReading ? " is-clear" : " is-pending"}`} role="status">
        <div className="aq-alert-icon" aria-hidden="true">{hasReading ? "✓" : "…"}</div>
        <div className="aq-alert-copy">
          <strong>{hasReading ? "Good news, no air quality alerts right now" : loading ? "Checking current air quality alerts" : "Current alert status is unavailable"}</strong>
          <span>{hasReading ? `Johannesburg hourly average: ${alertPm25.toFixed(1)} µg/m³ PM2.5.` : loading ? "We are loading Johannesburg station hourly averages." : "Please check back shortly for the latest readings."}</span>
          {lastUpdated && (
            <span className="widget-last-updated" style={{ fontSize: "0.7rem", color: "#64748b", marginTop: 2 }}>
              {lastUpdated}
            </span>
          )}
        </div>
        {!lastUpdated && data?.timestamp && <time>{new Date(data.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>}
      </div>
    );
  }
  const aqi = classifyAQI(alertPm25);

  return (
    <div
      className="aq-alert-banner is-warning"
      style={{
        background: aqi.bgColor,
        border: `1px solid ${aqi.borderColor}`,
        borderLeft: `4px solid ${aqi.color}`,
        borderRadius: 10,
        padding: "16px 20px",
        marginBottom: 20,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <div>
          <div
            style={{
              fontSize: "1rem",
              fontWeight: 700,
              color: aqi.textColor,
              marginBottom: 4,
            }}
          >
            ⚠️ Air Quality Alert — {aqi.label}
          </div>
          <div style={{ fontSize: "0.85rem", color: COLORS.bodyText }}>
            Johannesburg hourly average is <strong>{alertPm25.toFixed(1)} µg/m³ PM2.5</strong>.{" "}
            {aqi.description}. Sensitive groups including the elderly, children,
            and those with respiratory conditions should limit outdoor
            activities.
          </div>
          <div
            style={{ fontSize: "0.75rem", color: COLORS.mutedLabel, marginTop: 6 }}
          >
            {lastUpdated ? (
              lastUpdated
            ) : (
              <>
                Recorded:{" "}
                {data?.timestamp
                  ? new Date(data.timestamp).toLocaleString()
                  : "N/A"}
              </>
            )}
          </div>
        </div>
        {isDemo && (
          <span
            style={{
              background: "#fef9c3",
              color: "#a16207",
              padding: "3px 8px",
              borderRadius: 4,
              fontSize: "0.7rem",
              fontWeight: 700,
              whiteSpace: "nowrap",
            }}
          >
            ⚠️ DEMONSTRATION DATA
          </span>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// 8. EmbedCodeModal
// ─────────────────────────────────────────────
function StationSelectorWidget({ stations, station, stationId, onStationChange, data, loading, isDemo, lastUpdated = null }) {
  const aqi = classifyAQI(data?.pm2p5);
  return (
    <WidgetCard accentColor={aqi.color} lastUpdated={lastUpdated}>
      <WidgetLabel>Choose a monitoring station</WidgetLabel>
      <label htmlFor="sacaqm-station-select" className="station-picker-label">STATION</label>
      <select className="station-picker-select" id="sacaqm-station-select" value={stationId || station?._id || ""} onChange={(event) => onStationChange(event.target.value)} disabled={!stations.length}>
        {stations.map((item) => <option key={item._id} value={item._id}>{item.name}{item.city ? ` · ${item.city}` : ""}</option>)}
      </select>
      <CurrentAQIWidget data={data} loading={loading} isDemo={isDemo} station={station} bare />
    </WidgetCard>
  );
}

function WorstStationsWidget({ stations, refreshSeconds = 120, lastUpdated = null }) {
  const [ranked, setRanked] = useState([]);
  const [selectedStationId, setSelectedStationId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const loadRankings = async () => {
      const cached = stations.map((station) => ({ station, cache: readWidgetCache(stationReadingCacheKey(station._id)) }))
        .filter(({ cache }) => cache?.data && Number.isFinite(Number(cache.data.pm2p5)))
        .map(({ station, cache }) => ({ station, value: Number(cache.data.pm2p5) }))
        .sort((a, b) => b.value - a.value);
      if (cached.length) { setRanked(cached); setLoading(false); }
      const stale = stations.filter((station) => !readWidgetCache(stationReadingCacheKey(station._id))?.fresh);
      if (!stale.length) { setError(cached.length ? "" : "No current Johannesburg station readings are available."); return; }
      const results = await Promise.allSettled(stale.map(async (station) => {
        const reading = await fetchStationLatestReading(station);
        if (reading) writeWidgetCache(stationReadingCacheKey(station._id), reading);
        return reading && Number.isFinite(Number(reading.pm2p5)) ? { station, value: Number(reading.pm2p5) } : null;
      }));
      if (cancelled) return;
      const byId = new Map(cached.map((item) => [item.station._id, item]));
      results.forEach((result) => { if (result.status === "fulfilled" && result.value) byId.set(result.value.station._id, result.value); });
      const next = [...byId.values()].sort((a, b) => b.value - a.value);
      setRanked(next);
      setError(next.length ? "" : "No current Johannesburg station readings are available.");
      setLoading(false);
    };
    if (!stations.length) { setRanked([]); setLoading(false); setError("No Johannesburg stations are available."); }
    else { loadRankings(); }
    const timer = window.setInterval(loadRankings, refreshSeconds * 1000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [stations, refreshSeconds]);

  useEffect(() => {
    if (ranked.length < 2) return undefined;
    const timer = window.setInterval(() => {
      setSelectedStationId((current) => {
        const options = ranked.slice(0, 5).filter((item) => item.station._id !== current);
        return options[Math.floor(Math.random() * options.length)]?.station._id || current;
      });
    }, 12000);
    return () => window.clearInterval(timer);
  }, [ranked]);

  const top = ranked.find((item) => item.station._id === selectedStationId) || ranked[0];
  const condition = top ? classifyAQI(top.value) : null;
  return (
    <WidgetCard
      accentColor={condition?.color || "#16a34a"}
      className="widget-card-worst-stations"
      lastUpdated={lastUpdated}
    >
      <WidgetLabel>Highest PM2.5 station (Hourly Average)</WidgetLabel>
      {loading && !top ? <SkeletonBox h={54} /> : error && !top ? <div role="status" style={{ color: COLORS.mutedLabel, padding: 10 }}>{error}</div> : top ? (
        <div
          className="worst-station-compact"
          aria-live="polite"
          style={{
            background: condition.bgColor,
            borderColor: condition.borderColor,
          }}
        >
          <div className="worst-station-compact-name"><strong>{top.station.name}</strong><span>{top.station.city || "Johannesburg"}</span></div>
          <div className="worst-station-compact-value">
            <strong style={{ color: condition.textColor }}>{top.value.toFixed(1)}</strong>
            <span>µg/m³ PM2.5 · {condition.label}</span>
          </div>
        </div>
      ) : null}
    </WidgetCard>
  );
}
function parseAgentEventTimestamp(raw) {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str) return null;
  const normalized = /[zZ]|[+-]\d{2}:?\d{2}$/.test(str)
    ? str
    : `${str.replace(" ", "T")}Z`;
  const dt = new Date(normalized);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function AgenticAIAlertWidget({
  stations = [],
  refreshSeconds = 300,
  isDemo = false,
  alertActive = false,
  selectedStation = null,
  latestReading = null,
  lastUpdated = null,
  hideWhenClear = false,
  onVisibilityChange = null,
}) {
  const [alerts, setAlerts] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(!isDemo);
  const [error, setError] = useState("");
  const [checkedAt, setCheckedAt] = useState(null);

  const stationById = useMemo(() => {
    const map = new Map();
    stations.forEach((st) => {
      if (st?._id) map.set(String(st._id), st);
    });
    return map;
  }, [stations]);

  useEffect(() => {
    if (isDemo) {
      const demoPm = Number(latestReading?.pm2p5);
      const shouldShow = alertActive || (Number.isFinite(demoPm) && demoPm > DFFE_HOURLY_PM25_LIMIT);
      if (shouldShow) {
        const val = Number.isFinite(demoPm) && demoPm > DFFE_HOURLY_PM25_LIMIT ? demoPm : 178.4;
        setAlerts([
          {
            id: "demo-agent-alert-1",
            stationId: selectedStation?._id || "demo-slovoville",
            stationName: selectedStation?.name || "Slovoville",
            city: selectedStation?.city || "Soweto",
            province: selectedStation?.province || "Gauteng",
            metric: "pm2p5",
            value: val,
            confidence: 92,
            timestamp: new Date().toISOString(),
            conclusion:
              "Sustained hourly PM2.5 elevation confirmed across neighbouring Johannesburg nodes under low wind-speed conditions. Localised dispersion is limited; sensitive groups should minimise prolonged outdoor exposure.",
          },
        ]);
      } else {
        setAlerts([]);
      }
      setSelectedIndex(0);
      setExpanded(false);
      setError("");
      setCheckedAt(new Date());
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    const cacheKey = "sacaqm:widget:agent-alerts:v1";

    const normalizeEvents = (rawEvents) => {
      const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;
      return (Array.isArray(rawEvents) ? rawEvents : [])
        .map((e) => {
          const dt = parseAgentEventTimestamp(e?.timestamp);
          const matchedStation = e?.station_id ? stationById.get(String(e.station_id)) : null;
          const stationName =
            matchedStation?.name || e?.station_name || e?.station_id || "Monitoring Station";
          return {
            id: e?._id || `${e?.station_id || "st"}-${e?.timestamp || ""}`,
            stationId: e?.station_id || "",
            stationName,
            city: matchedStation?.city || "",
            province: matchedStation?.province || "",
            metric: e?.metric || "pm2p5",
            value: e?.value != null && Number.isFinite(Number(e.value)) ? Number(e.value) : null,
            confidence:
              e?.confidence != null && Number.isFinite(Number(e.confidence))
                ? Math.round(Number(e.confidence))
                : null,
            decision: String(e?.decision || "").toLowerCase(),
            timestamp: dt ? dt.toISOString() : null,
            timestampMs: dt ? dt.getTime() : 0,
            conclusion: String(e?.conclusion || "").trim(),
            _stationRef: matchedStation || { name: stationName },
          };
        })
        .filter(
          (item) =>
            item.decision === "alert" &&
            item.timestampMs >= oneDayAgo &&
            !isLteStation(item._stationRef)
        )
        .sort((a, b) => b.timestampMs - a.timestampMs);
    };

    const loadAgentAlerts = async () => {
      const cached = readWidgetCache(cacheKey);
      if (Array.isArray(cached?.data)) {
        setAlerts(normalizeEvents(cached.data));
        setCheckedAt(new Date(cached.savedAt));
        setLoading(false);
        if (cached.fresh) {
          setError("");
          return;
        }
      }

      try {
        let rawEvents = null;
        try {
          const { data } = await axios.get(`${AGENT_BASE}/api/events`, {
            params: { limit: 50 },
            timeout: 15000,
          });
          rawEvents = Array.isArray(data?.events) ? data.events : Array.isArray(data) ? data : [];
        } catch {
          const { data } = await axios.get(`${API_BASE}/api/agent-events`, {
            params: { days: 1, limit: 50 },
            timeout: 15000,
          });
          rawEvents = Array.isArray(data?.events) ? data.events : Array.isArray(data) ? data : [];
        }
        if (cancelled) return;
        writeWidgetCache(cacheKey, rawEvents);
        setAlerts(normalizeEvents(rawEvents));
        setSelectedIndex(0);
        setCheckedAt(new Date());
        setError("");
      } catch {
        if (cancelled) return;
        if (!Array.isArray(cached?.data)) {
          setError("Could not load Agentic AI alert status right now.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadAgentAlerts();
    const timer = window.setInterval(loadAgentAlerts, refreshSeconds * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isDemo, alertActive, latestReading, selectedStation, stationById, refreshSeconds]);

  const active = alerts[selectedIndex] || alerts[0] || null;
  const hasVisibleAlert = Boolean(active);

  useEffect(() => {
    if (!hideWhenClear) return;
    if (onVisibilityChange) onVisibilityChange(hasVisibleAlert);
    if (window.parent !== window) {
      window.parent.postMessage(
        { type: "sacaqm:visibility", visible: hasVisibleAlert },
        "*"
      );
      if (!hasVisibleAlert) {
        window.parent.postMessage({ type: "sacaqm:resize", height: 0 }, "*");
      }
    }
  }, [hideWhenClear, hasVisibleAlert, onVisibilityChange]);

  if (hideWhenClear && !hasVisibleAlert) {
    return null;
  }

  const aqi = active && active.value != null ? classifyAQI(active.value) : null;
  const accentColor = active
    ? aqi && active.value > DFFE_HOURLY_PM25_LIMIT
      ? aqi.color
      : "#dc2626"
    : "#16a34a";

  const footerTimestamp = active?.timestamp
    ? `Last updated: ${new Date(active.timestamp).toLocaleString()}${isDemo ? " · DEMONSTRATION DATA" : ""}`
    : checkedAt
      ? `Last updated: ${checkedAt.toLocaleString()}${isDemo ? " · DEMONSTRATION DATA" : ""}`
      : lastUpdated;

  const fullConclusion = active?.conclusion || "";
  const isLongConclusion = fullConclusion.length > 115;
  const displayConclusion =
    isLongConclusion && !expanded
      ? `${fullConclusion.slice(0, 115).trimEnd()}…`
      : fullConclusion;

  return (
    <WidgetCard
      accentColor={accentColor}
      className="widget-card-agent-alert"
      lastUpdated={footerTimestamp}
    >
      <div className="agent-alert-header">
        <WidgetLabel>Agentic AI Air Quality Alert</WidgetLabel>
        <span className="agent-ai-pill">AI Verified · 24h</span>
      </div>

      {loading && !active ? (
        <>
          <SkeletonBox h={42} mb={10} />
          <SkeletonBox h={56} mb={0} />
        </>
      ) : error && !active ? (
        <div role="status" className="agent-alert-empty">
          {error}
        </div>
      ) : !active ? (
        <div className="agent-alert-clear" role="status">
          <div className="agent-alert-clear-icon" aria-hidden="true">✓</div>
          <div className="agent-alert-clear-copy">
            <strong>No Active AI-Verified Alerts</strong>
            <span>
              The SACAQM Agentic AI monitor has not detected any verified air
              quality incidents across Johannesburg in the past 24 hours.
            </span>
          </div>
        </div>
      ) : (
        <div className="agent-alert-body" aria-live="polite">
          {alerts.length > 1 && (
            <div className="agent-alert-tabs" role="tablist" aria-label="Active AI alerts">
              {alerts.slice(0, 5).map((item, idx) => (
                <button
                  key={item.id || idx}
                  type="button"
                  role="tab"
                  aria-selected={idx === selectedIndex}
                  className={`agent-alert-tab${idx === selectedIndex ? " is-active" : ""}`}
                  onClick={() => {
                    setSelectedIndex(idx);
                    setExpanded(false);
                  }}
                >
                  {item.stationName}
                </button>
              ))}
            </div>
          )}

          <div
            className="agent-alert-summary"
            style={{
              background: aqi?.bgColor || "#fee2e2",
              borderColor: aqi?.borderColor || "#fca5a5",
            }}
          >
            <div className="agent-alert-station">
              <div className="agent-alert-kicker" style={{ color: aqi?.textColor || "#b91c1c" }}>
                AI INCIDENT DETECTED
                {active.confidence != null ? ` · ${active.confidence}% CONFIDENCE` : ""}
              </div>
              <strong>{active.stationName}</strong>
              <span className="agent-alert-meta">
                {[active.city, active.province].filter(Boolean).join(", ")}
                {active.city || active.province ? " · " : ""}
                {active.timestamp
                  ? `Detected ${new Date(active.timestamp).toLocaleString([], {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}`
                  : "Past 24 hours"}
              </span>
            </div>

            {active.value != null && (
              <div className="agent-alert-metric">
                <strong style={{ color: aqi?.textColor || "#b91c1c" }}>
                  {active.value.toFixed(1)}
                </strong>
                <span>µg/m³ PM2.5</span>
                {aqi && (
                  <span
                    className="agent-alert-band"
                    style={{
                      background: "#ffffff",
                      color: aqi.textColor,
                      borderColor: aqi.borderColor,
                    }}
                  >
                    {aqi.label}
                  </span>
                )}
              </div>
            )}
          </div>

          {fullConclusion && (
            <div className="agent-alert-reasoning">
              <p>
                <strong className="agent-alert-reasoning-inline">AI summary: </strong>
                {displayConclusion}
                {isLongConclusion && (
                  <button
                    type="button"
                    className="agent-alert-toggle"
                    onClick={() => setExpanded((prev) => !prev)}
                  >
                    {expanded ? "Less" : "More"}
                  </button>
                )}
              </p>
            </div>
          )}
        </div>
      )}
    </WidgetCard>
  );
}

function AlertSignupWidget({ isDemo = false }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [submitted, setSubmitted] = useState(null);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMsg("");

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (trimmedName.length < 2) {
      setErrorMsg("Please enter your name.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMsg("Please enter a valid email address.");
      return;
    }

    if (isDemo) {
      setSubmitted({
        name: trimmedName,
        email: trimmedEmail,
        message:
          "Subscribed in demonstration mode — live submissions save your email for personalised email and WhatsApp alerts.",
      });
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await axios.post(`${API_BASE}/api/alert-subscribers`, {
        name: trimmedName,
        email: trimmedEmail,
        source: "news-widget",
      });
      setSubmitted({
        name: trimmedName,
        email: trimmedEmail,
        message:
          data?.message ||
          "You're subscribed for personalised email and WhatsApp air quality alerts!",
      });
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.message ||
        "Could not complete your sign-up right now. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <WidgetCard accentColor="#0ea5e9" className="widget-card-alert-signup">
      <div className="signup-widget-header">
        <span className="signup-widget-kicker">PERSONALISED AIR QUALITY ALERTS</span>
        <h3 className="signup-widget-title">Get Email &amp; WhatsApp Pollution Alerts</h3>
        <p className="signup-widget-subtitle">
          Enter your name and email to subscribe for personalised SACAQM email
          and WhatsApp air quality alerts.
        </p>
        <div className="signup-channel-badges" aria-label="Alert channels">
          <span className="signup-channel-badge">Email Alerts</span>
          <span className="signup-channel-badge">WhatsApp Alerts</span>
        </div>
      </div>

      {submitted ? (
        <div className="signup-success-box" role="status">
          <div className="signup-success-icon" aria-hidden="true">✓</div>
          <div className="signup-success-copy">
            <strong>Thanks, {submitted.name}!</strong>
            <span>{submitted.message}</span>
            <small>{submitted.email}</small>
          </div>
          <button
            type="button"
            className="signup-reset-btn"
            onClick={() => {
              setSubmitted(null);
              setName("");
              setEmail("");
              setErrorMsg("");
            }}
          >
            Sign up another email
          </button>
        </div>
      ) : (
        <form className="signup-widget-form" onSubmit={handleSubmit} noValidate>
          <div className="signup-field-grid">
            <div className="signup-field">
              <label htmlFor="sacaqm-signup-name">Name</label>
              <input
                id="sacaqm-signup-name"
                type="text"
                name="name"
                autoComplete="name"
                placeholder="Your full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={submitting}
                required
              />
            </div>
            <div className="signup-field">
              <label htmlFor="sacaqm-signup-email">Email</label>
              <input
                id="sacaqm-signup-email"
                type="email"
                name="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={submitting}
                required
              />
            </div>
          </div>

          {errorMsg && (
            <div className="signup-error-msg" role="alert">
              {errorMsg}
            </div>
          )}

          <div className="signup-actions">
            <button
              type="submit"
              className="signup-submit-btn"
              disabled={submitting}
            >
              {submitting ? "Subscribing…" : "Subscribe for Alerts"}
            </button>
            <span className="signup-privacy-note">
              Free community service · Unsubscribe anytime
            </span>
          </div>
        </form>
      )}
    </WidgetCard>
  );
}

function EmbedCodeModal({ open, onClose, stationId, widgetType = "current-aqi" }) {
  const [copied, setCopied] = useState(null);
  const [copyError, setCopyError] = useState("");
  const [selectedType, setSelectedType] = useState(widgetType);
  useEffect(() => {
    if (open) {
      setSelectedType(widgetType);
      setCopied(null);
      setCopyError("");
    }
  }, [open, widgetType]);
  const heightByWidget = {
    "current-aqi": 320,
    pollutants: 380,
    trend: 300,
    alert: 180,
    "agent-alert": 170,
    "alert-signup": 310,
    "station-info": 280,
    "station-selector": 380,
    "worst-stations": 160,
  };
  const station = stationId || "STATION_ID";
  const type = selectedType;
  const height = heightByWidget[type] || 320;
  const needsStation = !["worst-stations", "agent-alert", "alert-signup"].includes(type);

  const iframeCode = `<iframe
  src="${NEWS_WIDGET_BASE_URL}/#/news-widgets?${needsStation ? `station=${encodeURIComponent(station)}&` : ""}widget=${type}&embed=1&theme=light"
  width="100%"
  height="${height}"
  loading="lazy"
  frameborder="0"
  title="SACAQM ${type}">
</iframe>`;

  const jsCode = `<div
  data-sacaqm-widget
  data-widget="${type}"${needsStation ? `\n  data-station="${station}"` : ""}
  data-theme="light"></div>
<script src="${NEWS_WIDGET_BASE_URL}/sacaqm-widget.js" async></script>`;

  const copyToClipboard = async (text, label) => {
    setCopyError("");
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is unavailable in this browser.");
      }
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 2000);
    } catch (error) {
      setCopyError(error.message || "Could not copy the embed code.");
    }
  };

  return (
    <Modal open={open} onClose={onClose}>
      <div
        style={{
          position: "fixed",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 20,
        }}
      >
        <div
          style={{
            background: COLORS.white,
            borderRadius: 16,
            padding: 28,
            maxWidth: 620,
            width: "100%",
            maxHeight: "90vh",
            overflowY: "auto",
            boxShadow: "0 20px 60px rgba(0,0,0,0.3)",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 20,
            }}
          >
            <h3
              style={{ margin: 0, fontFamily: "Georgia, serif", color: COLORS.navyDark }}
            >
              Embed This Widget
            </h3>
            <button
              onClick={onClose}
              style={{
                background: "none",
                border: "none",
                fontSize: "1.4rem",
                cursor: "pointer",
                color: COLORS.mutedLabel,
              }}
            >
              ✕
            </button>
          </div>

          <p style={{ fontSize: "0.875rem", color: COLORS.bodyText, marginBottom: 20 }}>
            Choose one widget. Each snippet embeds that widget only; add more snippets if you want more than one.
          </p>
          <label htmlFor="embed-widget-type" style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, color: COLORS.mutedLabel, marginBottom: 6 }}>
            WIDGET TYPE
          </label>
          <select
            id="embed-widget-type"
            value={selectedType}
            onChange={(event) => { setSelectedType(event.target.value); setCopied(null); }}
            style={{ width: "100%", padding: "10px 12px", borderRadius: 7, border: "1px solid #cbd5e1", background: "#fff", color: COLORS.bodyText, fontSize: "0.9rem", marginBottom: 8 }}
          >
            {WIDGET_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <div style={{ fontSize: "0.8rem", color: COLORS.mutedLabel, marginBottom: 18 }}>
            {WIDGET_OPTIONS.find((option) => option.value === type)?.description} Supported types: {WIDGET_TYPES.join(", ")}.
          </div>
          {copyError && (
            <div role="alert" style={{ color: "#b91c1c", marginBottom: 12 }}>
              {copyError}
            </div>
          )}

          {/* iFrame */}
          <div style={{ marginBottom: 20 }}>
            <div
              style={{
                fontSize: "0.78rem",
                fontWeight: 700,
                color: COLORS.mutedLabel,
                textTransform: "uppercase",
                marginBottom: 8,
              }}
            >
              Option 1 — iFrame Embed
            </div>
            <pre
              style={{
                background: "#1e293b",
                color: "#e2e8f0",
                padding: 16,
                borderRadius: 8,
                fontSize: "0.75rem",
                overflowX: "auto",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {iframeCode}
            </pre>
            <button
              onClick={() => copyToClipboard(iframeCode, "iframe")}
              style={{
                marginTop: 8,
                padding: "7px 16px",
                background: copied === "iframe" ? "#22c55e" : COLORS.navyDark,
                color: "#fff",
                border: "none",
                borderRadius: 6,
                cursor: "pointer",
                fontSize: "0.8rem",
                fontWeight: 600,
              }}
            >
              {copied === "iframe" ? "✓ Copied!" : "Copy iFrame Code"}
            </button>
          </div>

          {/* JS script */}
          <div>
            <div
              style={{
                fontSize: "0.78rem",
                fontWeight: 700,
                color: COLORS.mutedLabel,
                textTransform: "uppercase",
                marginBottom: 8,
              }}
            >
              Option 2 — JavaScript Widget
            </div>
            <pre
              style={{
                background: "#1e293b",
                color: "#e2e8f0",
                padding: 16,
                borderRadius: 8,
                fontSize: "0.75rem",
                overflowX: "auto",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {jsCode}
            </pre>
            <button
              onClick={() => copyToClipboard(jsCode, "js")}
              style={{
                marginTop: 8,
                padding: "7px 16px",
                background: copied === "js" ? "#22c55e" : COLORS.navyDark,
                color: "#fff",
                border: "none",
                borderRadius: 6,
                cursor: "pointer",
                fontSize: "0.8rem",
                fontWeight: 600,
              }}
            >
              {copied === "js" ? "✓ Copied!" : "Copy JS Snippet"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ─────────────────────────────────────────────
// 9. DemoControlPanel
// ─────────────────────────────────────────────
function DemoControlPanel({
  demoMode,
  onToggleDemo,
  demoAgentAlert,
  onToggleDemoAgentAlert,
  demoScenario,
  onScenarioChange,
  demoValues,
  onDemoValueChange,
  stations,
  selectedStationId,
  onStationChange,
  onTriggerAlert,
  onResetDemo,
  open,
  onToggle,
}) {
  return (
    <>
      {/* Floating button */}
      <button
        onClick={onToggle}
        style={{
          position: "fixed",
          bottom: 24,
          right: 24,
          zIndex: 1200,
          width: 54,
          height: 54,
          borderRadius: "50%",
          background: demoMode ? "#f59e0b" : COLORS.navyDark,
          color: "#fff",
          border: "none",
          cursor: "pointer",
          fontSize: "1.4rem",
          boxShadow: "0 4px 20px rgba(0,0,0,0.3)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
        title="Demo Controls"
      >
        🛠️
      </button>

      {/* Sliding panel */}
      <div
        style={{
          position: "fixed",
          top: 0,
          right: open ? 0 : -360,
          width: 340,
          height: "100vh",
          background: COLORS.white,
          boxShadow: "-4px 0 20px rgba(0,0,0,0.15)",
          zIndex: 1100,
          overflowY: "auto",
          transition: "right 0.3s ease",
          padding: "20px",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 16,
          }}
        >
          <h4
            style={{
              margin: 0,
              fontFamily: "system-ui, sans-serif",
              color: COLORS.navyDark,
              fontSize: "1rem",
            }}
          >
            🛠️ Demo Controls
          </h4>
          <button
            onClick={onToggle}
            style={{
              background: "none",
              border: "none",
              fontSize: "1.2rem",
              cursor: "pointer",
              color: COLORS.mutedLabel,
            }}
          >
            ✕
          </button>
        </div>

        {/* Demo warning */}
        {demoMode && (
          <div
            style={{
              background: "#fef3c7",
              border: "1px solid #fcd34d",
              borderRadius: 8,
              padding: "10px 14px",
              fontSize: "0.75rem",
              color: "#92400e",
              fontWeight: 600,
              marginBottom: 16,
            }}
          >
            ⚠️ DEMO DATA — Not real measurements
          </div>
        )}

        {/* Toggle live/demo */}
        <div style={{ marginBottom: 12 }}>
          <FormControlLabel
            control={
              <Switch
                checked={demoMode}
                onChange={(e) => onToggleDemo(e.target.checked)}
                color="warning"
              />
            }
            label={
              <span style={{ fontSize: "0.875rem", fontWeight: 600 }}>
                {demoMode ? "Demo Data" : "Live API"}
              </span>
            }
          />
        </div>

        {/* Toggle simulated Agentic AI Alert (works in Live or Demo mode for presentations) */}
        <div
          style={{
            marginBottom: 20,
            padding: "10px 12px",
            borderRadius: 8,
            background: demoAgentAlert ? "#fef2f2" : "#f8fafc",
            border: `1px solid ${demoAgentAlert ? "#fecaca" : "#e2e8f0"}`,
          }}
        >
          <FormControlLabel
            control={
              <Switch
                checked={Boolean(demoAgentAlert)}
                onChange={(e) => onToggleDemoAgentAlert(e.target.checked)}
                color="error"
              />
            }
            label={
              <span style={{ fontSize: "0.82rem", fontWeight: 700, color: demoAgentAlert ? "#b91c1c" : COLORS.bodyText }}>
                Simulate Agentic AI Alert
              </span>
            }
          />
          <div style={{ fontSize: "0.7rem", color: COLORS.mutedLabel, marginTop: 2 }}>
            Widget stays hidden until an alert triggers. Flip on to present.
          </div>
        </div>

        {demoMode && (
          <>
            {/* Station selector */}
            <div style={{ marginBottom: 18 }}>
              <div
                style={{
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  color: COLORS.mutedLabel,
                  textTransform: "uppercase",
                  marginBottom: 6,
                }}
              >
                Station
              </div>
              <select
                value={selectedStationId || ""}
                onChange={(e) => onStationChange(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px 10px",
                  borderRadius: 6,
                  border: "1px solid #e2e8f0",
                  fontSize: "0.85rem",
                  color: COLORS.bodyText,
                  background: COLORS.white,
                }}
              >
                {stations.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Scenario selector */}
            <div style={{ marginBottom: 18 }}>
              <div
                style={{
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  color: COLORS.mutedLabel,
                  textTransform: "uppercase",
                  marginBottom: 6,
                }}
              >
                Scenario
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {Object.keys(DEMO_SCENARIOS).map((s) => {
                  const aqi = classifyAQI(DEMO_SCENARIOS[s].pm2p5);
                  return (
                    <button
                      key={s}
                      onClick={() => onScenarioChange(s)}
                      style={{
                        padding: "5px 12px",
                        borderRadius: 20,
                        border: `1px solid ${aqi.color}`,
                        background:
                          demoScenario === s ? aqi.color : "transparent",
                        color: demoScenario === s ? "#fff" : aqi.color,
                        cursor: "pointer",
                        fontSize: "0.78rem",
                        fontWeight: 600,
                      }}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* PM2.5 slider */}
            <div style={{ marginBottom: 14 }}>
              <div
                style={{
                  fontSize: "0.75rem",
                  color: COLORS.mutedLabel,
                  marginBottom: 4,
                  fontWeight: 600,
                }}
              >
                PM2.5: {demoValues.pm2p5 ?? DEMO_SCENARIOS[demoScenario]?.pm2p5 ?? 12} µg/m³
              </div>
              <Slider
                min={0}
                max={350}
                value={demoValues.pm2p5 ?? DEMO_SCENARIOS[demoScenario]?.pm2p5 ?? 42}
                onChange={(_, v) => onDemoValueChange("pm2p5", v)}
                sx={{ color: "#6366f1" }}
                size="small"
              />
            </div>

            {/* PM10 slider */}
            <div style={{ marginBottom: 14 }}>
              <div
                style={{
                  fontSize: "0.75rem",
                  color: COLORS.mutedLabel,
                  marginBottom: 4,
                  fontWeight: 600,
                }}
              >
                PM10: {demoValues.pm10p0 ?? DEMO_SCENARIOS[demoScenario]?.pm10p0 ?? 22} µg/m³
              </div>
              <Slider
                min={0}
                max={450}
                value={demoValues.pm10p0 ?? DEMO_SCENARIOS[demoScenario]?.pm10p0 ?? 85}
                onChange={(_, v) => onDemoValueChange("pm10p0", v)}
                sx={{ color: "#a855f7" }}
                size="small"
              />
            </div>

            {/* NOx slider */}
            <div style={{ marginBottom: 18 }}>
              <div
                style={{
                  fontSize: "0.75rem",
                  color: COLORS.mutedLabel,
                  marginBottom: 4,
                  fontWeight: 600,
                }}
              >
                NOx: {demoValues.nox ?? DEMO_SCENARIOS[demoScenario]?.nox ?? 15} ppb
              </div>
              <Slider
                min={0}
                max={200}
                value={demoValues.nox ?? DEMO_SCENARIOS[demoScenario]?.nox ?? 15}
                onChange={(_, v) => onDemoValueChange("nox", v)}
                sx={{ color: "#f59e0b" }}
                size="small"
              />
            </div>

            {/* Action buttons */}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <button
                onClick={onTriggerAlert}
                style={{
                  padding: "9px 0",
                  background: "#ef4444",
                  color: "#fff",
                  border: "none",
                  borderRadius: 8,
                  cursor: "pointer",
                  fontSize: "0.85rem",
                  fontWeight: 700,
                }}
              >
                ⚠️ Trigger Pollution Warning
              </button>
              <button
                onClick={onResetDemo}
                style={{
                  padding: "9px 0",
                  background: "#e2e8f0",
                  color: COLORS.bodyText,
                  border: "none",
                  borderRadius: 8,
                  cursor: "pointer",
                  fontSize: "0.85rem",
                  fontWeight: 600,
                }}
              >
                ↺ Reset Demo
              </button>
            </div>
          </>
        )}
      </div>

      {/* Overlay when panel open */}
      {open && (
        <div
          onClick={onToggle}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.3)",
            zIndex: 1050,
          }}
        />
      )}
    </>
  );
}

// ─────────────────────────────────────────────
// Related Articles sidebar card
// ─────────────────────────────────────────────
const RELATED_ARTICLES = [
  {
    title: "Vaal Triangle Industries Linked to Renewed Pollution Spike",
    date: "Nov 1, 2026",
    tag: "Environment",
  },
  {
    title: "New Monitoring Stations to Roll Out Across Soweto",
    date: "Oct 28, 2026",
    tag: "News",
  },
  {
    title: "What PM2.5 Means for Your Lungs — A Doctor Explains",
    date: "Oct 24, 2026",
    tag: "Health",
  },
  {
    title: "Gauteng's Air Quality Worse Than Lagos in 2025, Study Finds",
    date: "Oct 19, 2026",
    tag: "Environment",
  },
];

// ─────────────────────────────────────────────
// 10. OurCityNewsLayout (main article layout)
// ─────────────────────────────────────────────
function EmbeddedWidget({
  widgetType,
  theme,
  pollutant,
  timeRange,
  latestReading,
  historicalData,
  loading,
  error,
  selectedStation,
  isDemo,
  alertActive,
  averagePm25,
  warnings,
  stations,
  stationId,
  onStationChange,
  refreshSeconds,
}) {
  const isDark = theme === "dark";
  const [activePollutant, setActivePollutant] = useState(pollutant);
  const [agentAlertVisible, setAgentAlertVisible] = useState(false);
  const isHiddenAlert = widgetType === "agent-alert" && !agentAlertVisible;

  useEffect(() => setActivePollutant(pollutant), [pollutant]);

  useEffect(() => {
    if (window.parent === window) return undefined;
    const reportHeight = () => {
      const height = isHiddenAlert
        ? 0
        : Math.max(
          document.body?.scrollHeight || 0,
          document.documentElement.scrollHeight
        );
      window.parent.postMessage(
        {
          type: "sacaqm:resize",
          height,
        },
        "*"
      );
    };
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(reportHeight);
    if (observer) {
      observer.observe(document.documentElement);
      if (document.body) observer.observe(document.body);
    } else {
      window.addEventListener("resize", reportHeight);
    }
    reportHeight();
    const rafId = window.requestAnimationFrame(reportHeight);
    return () => {
      window.cancelAnimationFrame(rafId);
      if (observer) {
        observer.disconnect();
      } else {
        window.removeEventListener("resize", reportHeight);
      }
    };
  }, [isHiddenAlert]);

  const handleStationChange = (nextStationId) => {
    onStationChange(nextStationId);
    if (typeof BroadcastChannel !== "undefined") {
      const stationChannel = new BroadcastChannel("sacaqm:widget-station");
      stationChannel.postMessage({ stationId: String(nextStationId) });
      stationChannel.close();
    }
    if (window.parent !== window) {
      window.parent.postMessage({ type: "sacaqm:station-change", stationId: String(nextStationId) }, "*");
    }
  };
  const updatedAt = latestReading?.timestamp
    ? new Date(latestReading.timestamp)
    : null;
  const isStale =
    updatedAt && Date.now() - updatedAt.getTime() > 2 * 60 * 60 * 1000;
  const stationOffline =
    selectedStation?.isOnline === false ||
    String(selectedStation?.status || "").toLowerCase() === "offline";
  const lastUpdatedText = `Last updated: ${updatedAt && !Number.isNaN(updatedAt.getTime())
      ? updatedAt.toLocaleString()
      : "No reading available"
    }${isDemo ? " · DEMONSTRATION DATA" : ""}`;

  let widget;
  switch (widgetType) {
    case "pollutants":
      widget = (
        <PollutantConcentrationsWidget
          data={latestReading}
          loading={loading}
          initialPollutant={pollutant}
          lastUpdated={lastUpdatedText}
        />
      );
      break;
    case "trend":
      widget = (
        <AQTrendChart
          data={historicalData}
          loading={loading}
          isDemo={isDemo}
          pollutant={activePollutant}
          onPollutantChange={setActivePollutant}
          initialTimeRange={timeRange}
          lastUpdated={lastUpdatedText}
        />
      );
      break;
    case "alert":
      widget = (
        <AQAlertWidget
          data={latestReading}
          alertActive={alertActive}
          isDemo={isDemo}
          station={selectedStation}
          loading={loading}
          averagePm25={averagePm25}
          lastUpdated={lastUpdatedText}
        />
      );
      break;
    case "agent-alert":
      widget = (
        <AgenticAIAlertWidget
          stations={stations}
          refreshSeconds={refreshSeconds}
          isDemo={isDemo}
          alertActive={alertActive}
          selectedStation={selectedStation}
          latestReading={latestReading}
          lastUpdated={lastUpdatedText}
          hideWhenClear={true}
          onVisibilityChange={setAgentAlertVisible}
        />
      );
      break;
    case "alert-signup":
      widget = <AlertSignupWidget isDemo={isDemo} />;
      break;
    case "station-info":
      widget = (
        <StationInfoWidget
          station={selectedStation}
          loading={loading}
          isDemo={isDemo}
          lastUpdated={lastUpdatedText}
        />
      );
      break;
    case "station-selector":
      widget = (
        <StationSelectorWidget
          stations={stations}
          station={selectedStation}
          stationId={stationId}
          onStationChange={handleStationChange}
          data={latestReading}
          loading={loading}
          isDemo={isDemo}
          lastUpdated={lastUpdatedText}
        />
      );
      break;
    case "worst-stations":
      widget = (
        <WorstStationsWidget
          stations={stations}
          refreshSeconds={refreshSeconds}
          lastUpdated={lastUpdatedText}
        />
      );
      break;
    default:
      widget = (
        <CurrentAQIWidget
          data={latestReading}
          loading={loading}
          isDemo={isDemo}
          station={selectedStation}
          lastUpdated={lastUpdatedText}
        />
      );
  }

  const isStandaloneWidget = widgetType === "alert-signup" || widgetType === "agent-alert";
  const isCompactHeight = ["worst-stations", "agent-alert", "alert-signup"].includes(widgetType);

  return (
    <main
      data-theme={theme}
      style={{
        boxSizing: "border-box",
        minHeight: isCompactHeight ? "auto" : "100vh",
        padding: isHiddenAlert ? 0 : 12,
        background: isHiddenAlert ? "transparent" : isDark ? "#0f172a" : "#ffffff",
        color: isDark ? "#e2e8f0" : COLORS.bodyText,
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      <style>{`
        html, body, #root { margin: 0; min-height: ${isCompactHeight ? "auto" : "100%"}; background: ${isHiddenAlert ? "transparent" : isDark ? "#0f172a" : "#ffffff"}; }
        [data-theme="dark"] .widget-card { box-shadow: none; }
      `}</style>
      {warnings.map((warning) => (
        <div
          key={warning}
          role="status"
          style={{
            marginBottom: 8,
            padding: "8px 10px",
            borderRadius: 6,
            background: isDark ? "#422006" : "#fef3c7",
            color: isDark ? "#fde68a" : "#92400e",
            fontSize: "0.78rem",
          }}
        >
          {warning}
        </div>
      ))}
      {!isStandaloneWidget && error && (
        <div
          role="alert"
          style={{
            marginBottom: 8,
            padding: "8px 10px",
            borderRadius: 6,
            background: "#fee2e2",
            color: "#991b1b",
            fontSize: "0.82rem",
          }}
        >
          {error}
        </div>
      )}
      {!isStandaloneWidget && stationOffline && latestReading && (
        <div
          role="status"
          style={{
            marginBottom: 8,
            padding: "8px 10px",
            borderRadius: 6,
            background: "#fff7ed",
            color: "#9a3412",
            fontSize: "0.78rem",
          }}
        >
          This station is offline. Showing its last known reading.
        </div>
      )}
      {!isStandaloneWidget && isStale && !stationOffline && latestReading && (
        <div
          role="status"
          style={{
            marginBottom: 8,
            padding: "8px 10px",
            borderRadius: 6,
            background: "#fff7ed",
            color: "#9a3412",
            fontSize: "0.78rem",
          }}
        >
          This hourly average is over 2 hours old; it may be the station's last
          known measurement.
        </div>
      )}
      {widget}
    </main>
  );
}

function OurCityNewsLayout({
  stations,
  selectedStation,
  latestReading,
  historicalData,
  loading,
  error,
  isDemo,
  alertActive,
  demoAgentAlert,
  averagePm25,
  selectedStationId,
  onStationChange,
  onSwitchToDemo,
  onLogout,
}) {
  const [embedOpen, setEmbedOpen] = useState(false);
  const [trendPollutant, setTrendPollutant] = useState("pm2p5");
  const [agentAlertVisible, setAgentAlertVisible] = useState(false);

  const aqi = classifyAQI(latestReading?.pm2p5);
  const today = new Date().toLocaleDateString("en-ZA", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  return (
    <div
      style={{
        background: COLORS.bg,
        minHeight: "100vh",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {/* ── Global shimmer keyframes ── */}
      <style>{`
        @keyframes shimmer {
          0% { background-position: -200% 0; }
          100% { background-position: 200% 0; }
        }
        @media (max-width: 768px) {
          .news-layout-grid { flex-direction: column !important; }
          .article-col { width: 100% !important; }
          .sidebar-col { width: 100% !important; }
        }
      `}</style>

      {/* ── Demo banner ── */}
      {isDemo && (
        <div
          style={{
            background: "#fef3c7",
            borderBottom: "2px solid #fcd34d",
            padding: "10px 20px",
            textAlign: "center",
            fontSize: "0.85rem",
            fontWeight: 700,
            color: "#92400e",
            zIndex: 100,
            position: "sticky",
            top: 0,
          }}
        >
          ⚠️ DEMONSTRATION MODE — All readings are simulated. Not real
          environmental data.
        </div>
      )}

      {/* ── Publication Header ── */}
      <header
        style={{
          background: COLORS.navyDark,
          color: "#fff",
          padding: "0 20px",
        }}
      >
        <div
          style={{
            maxWidth: 1200,
            margin: "0 auto",
            padding: "14px 0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          <div>
            <div
              style={{
                fontFamily: "Georgia, serif",
                fontSize: "clamp(20px, 4vw, 28px)",
                fontWeight: 700,
                letterSpacing: "-0.5px",
              }}
            >
              Our City News
            </div>
            <div
              style={{
                fontSize: "0.72rem",
                color: "#94a3b8",
                letterSpacing: "0.08em",
                textTransform: "uppercase",
              }}
            >
              Johannesburg's Independent Voice
            </div>
          </div>
          <div style={{ fontSize: "0.8rem", color: "#94a3b8", textAlign: "right" }}>
            <div>{today}</div>
            <div style={{ color: isDemo ? "#fbbf24" : "#86efac", fontSize: "0.7rem", fontWeight: 700, marginTop: 4 }}>
              {isDemo ? "DEMO DATA" : "LIVE NETWORK DATA"}
            </div>
            <button type="button" onClick={onLogout} style={{ marginTop: 7, padding: "4px 9px", border: "1px solid #64748b", borderRadius: 5, color: "#e2e8f0", background: "transparent", cursor: "pointer", fontSize: ".68rem" }}>Sign out</button>
          </div>
        </div>

        {/* Nav */}
        <nav
          style={{
            borderTop: "1px solid #2d3748",
            maxWidth: 1200,
            margin: "0 auto",
          }}
        >
          <div
            style={{
              display: "flex",
              gap: 0,
              overflowX: "auto",
            }}
          >
            {["Home", "News", "Environment", "Health", "Opinion", "Contact"].map(
              (item) => (
                <a
                  key={item}
                  href="#"
                  style={{
                    color: item === "Environment" ? COLORS.red : "#cbd5e1",
                    padding: "10px 16px",
                    fontSize: "0.82rem",
                    textDecoration: "none",
                    fontWeight: item === "Environment" ? 700 : 400,
                    borderBottom:
                      item === "Environment"
                        ? `2px solid ${COLORS.red}`
                        : "2px solid transparent",
                    whiteSpace: "nowrap",
                  }}
                >
                  {item}
                </a>
              )
            )}
          </div>
        </nav>
      </header>

      {/* ── Article + Sidebar ── */}
      <main
        style={{ maxWidth: 1200, margin: "0 auto", padding: "24px 20px 60px" }}
      >
        {/* Breadcrumb */}
        <div
          style={{
            fontSize: "0.78rem",
            color: COLORS.mutedLabel,
            marginBottom: 16,
          }}
        >
          <span>Home</span>
          <span style={{ margin: "0 6px" }}>›</span>
          <span>Environment</span>
          <span style={{ margin: "0 6px" }}>›</span>
          <span style={{ color: COLORS.red, fontWeight: 600 }}>Air Quality</span>
        </div>

        {/* Error state */}
        {error && !isDemo && (
          <div
            style={{
              background: "#fee2e2",
              border: "1px solid #fca5a5",
              borderRadius: 10,
              padding: "16px 20px",
              marginBottom: 20,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <div>
              <div
                style={{ fontWeight: 700, color: "#b91c1c", marginBottom: 4 }}
              >
                ⚠️ Could not connect to live data
              </div>
              <div style={{ fontSize: "0.85rem", color: "#7f1d1d" }}>
                {error}
              </div>
            </div>
            <button
              onClick={onSwitchToDemo}
              style={{
                padding: "8px 18px",
                background: "#fef3c7",
                color: "#92400e",
                border: "1px solid #fcd34d",
                borderRadius: 8,
                cursor: "pointer",
                fontSize: "0.82rem",
                fontWeight: 700,
              }}
            >
              Switch to Demo Mode
            </button>
          </div>
        )}

        <div
          className="news-layout-grid"
          style={{ display: "flex", gap: 32, alignItems: "flex-start" }}
        >
          {/* ── Main article column ── */}
          <article
            className="article-col"
            style={{ flex: "0 0 68%", minWidth: 0 }}
          >
            {/* Category tag */}
            <div
              style={{
                display: "inline-block",
                background: COLORS.red,
                color: "#fff",
                fontSize: "0.68rem",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.1em",
                padding: "3px 10px",
                borderRadius: 3,
                marginBottom: 12,
              }}
            >
              Environment · Air Quality
            </div>

            {/* Headline */}
            <h1
              style={{
                fontFamily: "Georgia, serif",
                fontSize: "clamp(1.5rem, 4vw, 2.2rem)",
                fontWeight: 700,
                color: "#0f172a",
                lineHeight: 1.25,
                marginBottom: 12,
              }}
            >
              Johannesburg's Air Quality: Live Readings from Community
              Monitoring Stations
            </h1>

            {/* Sub-headline */}
            <p
              style={{
                fontSize: "1.1rem",
                color: "#475569",
                lineHeight: 1.55,
                marginBottom: 16,
                fontStyle: "italic",
              }}
            >
              Real-time pollution data from the South African Clean Air Quality
              Monitoring network, embedded directly in your news feed
            </p>

            {/* Byline */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                borderTop: "1px solid #e2e8f0",
                borderBottom: "1px solid #e2e8f0",
                padding: "10px 0",
                marginBottom: 20,
                flexWrap: "wrap",
              }}
            >
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: "50%",
                  background: `linear-gradient(135deg, ${COLORS.navyDark}, ${COLORS.red})`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#fff",
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                SA
              </div>
              <div>
                <div
                  style={{
                    fontSize: "0.82rem",
                    fontWeight: 700,
                    color: COLORS.bodyText,
                  }}
                >
                  SACAQM Environmental Desk
                </div>
                <div style={{ fontSize: "0.72rem", color: COLORS.mutedLabel }}>
                  Live Data · {today}
                </div>
              </div>
              {/* Station selector inline */}
              {stations.length > 0 && (
                <div style={{ marginLeft: "auto" }}>
                  <select
                    value={selectedStationId || ""}
                    onChange={(e) => onStationChange(e.target.value)}
                    style={{
                      padding: "5px 10px",
                      borderRadius: 6,
                      border: "1px solid #e2e8f0",
                      fontSize: "0.78rem",
                      color: COLORS.bodyText,
                      background: COLORS.white,
                    }}
                  >
                    {stations.map((s) => (
                      <option key={s._id} value={s._id}>
                        📍 {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* ── Article body paragraph 1 ── */}
            <p
              style={{
                fontSize: "1.05rem",
                lineHeight: 1.75,
                color: COLORS.bodyText,
                marginBottom: 20,
              }}
            >
              Air pollution remains one of the most pressing environmental health
              threats facing Gauteng residents. The greater Johannesburg
              metropolitan area — a dense urban basin ringed by industrial
              corridors, informal settlements, and high-traffic arterials — is
              consistently ranked among South Africa's most polluted regions.
              Particulate matter smaller than 2.5 micrometres (PM2.5) is of
              particular concern: fine enough to penetrate deep into lung tissue,
              these particles are linked to cardiovascular disease, asthma, and
              premature death even at concentrations well below current national
              standards.
            </p>

            {/* ── EMBED 1: CurrentAQIWidget ── */}
            <section style={{ marginBottom: 24 }}>
              <div
                style={{
                  fontSize: "0.72rem",
                  textTransform: "uppercase",
                  letterSpacing: "0.1em",
                  color: COLORS.mutedLabel,
                  borderTop: "2px solid #e2e8f0",
                  paddingTop: 10,
                  marginBottom: 12,
                  fontWeight: 600,
                }}
              >
                📡 Live Sensor Embed · Current Air Quality Reading
              </div>
              <CurrentAQIWidget
                data={latestReading}
                loading={loading}
                isDemo={isDemo}
                station={selectedStation}
              />
            </section>

            {/* ── EMBED 2: AQAlertWidget ── */}
            <section style={{ marginBottom: 24 }}>
              <div style={{ fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.1em", color: COLORS.mutedLabel, borderTop: "2px solid #e2e8f0", paddingTop: 10, marginBottom: 12, fontWeight: 600 }}>
                Choose a monitoring station
              </div>
              <StationSelectorWidget
                stations={stations}
                station={selectedStation}
                stationId={selectedStationId}
                onStationChange={onStationChange}
                data={latestReading}
                loading={loading}
                isDemo={isDemo}
              />
            </section>

            <section style={{ marginBottom: 24 }}>
              <div style={{ fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.1em", color: COLORS.mutedLabel, borderTop: "2px solid #e2e8f0", paddingTop: 10, marginBottom: 12, fontWeight: 600 }}>
                Stations with the highest PM2.5 readings
              </div>
              <WorstStationsWidget stations={stations} />
            </section>

            <AQAlertWidget
              data={latestReading}
              alertActive={alertActive}
              isDemo={isDemo}
              station={selectedStation}
              loading={loading}
              averagePm25={averagePm25}
            />

            <section style={{ marginBottom: agentAlertVisible ? 24 : 0 }}>
              {agentAlertVisible && (
                <div
                  style={{
                    fontSize: "0.72rem",
                    textTransform: "uppercase",
                    letterSpacing: "0.1em",
                    color: COLORS.mutedLabel,
                    borderTop: "2px solid #e2e8f0",
                    paddingTop: 10,
                    marginBottom: 12,
                    fontWeight: 600,
                  }}
                >
                  🤖 Live Agentic AI Embed · Verified Incident Alert
                </div>
              )}
              <AgenticAIAlertWidget
                stations={stations}
                isDemo={isDemo || demoAgentAlert}
                alertActive={alertActive || demoAgentAlert}
                selectedStation={selectedStation}
                latestReading={latestReading}
                hideWhenClear={true}
                onVisibilityChange={setAgentAlertVisible}
              />
            </section>

            <section style={{ marginBottom: 24 }}>
              <div style={{ fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.1em", color: COLORS.mutedLabel, borderTop: "2px solid #e2e8f0", paddingTop: 10, marginBottom: 12, fontWeight: 600 }}>
                ✉️ Alert Sign-up Embed · Personalised Email &amp; WhatsApp Alerts
              </div>
              <AlertSignupWidget isDemo={isDemo} />
            </section>

            {/* ── Article body paragraph 2 ── */}
            <p
              style={{
                fontSize: "1.05rem",
                lineHeight: 1.75,
                color: COLORS.bodyText,
                marginBottom: 20,
              }}
            >
              The South African Clean Air Quality Monitoring (SACAQM) network
              has deployed low-cost IoT sensor nodes across communities in Soweto,
              Johannesburg South, and the broader Vaal corridor. Each station
              continuously transmits readings for PM1.0, PM2.5, PM4.0, PM10,
              volatile organic compounds (VOC), nitrogen oxides (NOx), carbon
              dioxide (CO₂), temperature, and relative humidity. This granular
              data, previously unavailable to community organisations and
              journalists, is now publicly accessible via the SACAQM open API.{" "}
              <em>Our City News</em> is embedding this feed directly into our
              environmental coverage — no PDF, no data request, no delay.
            </p>

            {/* ── EMBED 3: PollutantConcentrationsWidget ── */}
            <section style={{ marginBottom: 24 }}>
              <div
                style={{
                  fontSize: "0.72rem",
                  textTransform: "uppercase",
                  letterSpacing: "0.1em",
                  color: COLORS.mutedLabel,
                  borderTop: "2px solid #e2e8f0",
                  paddingTop: 10,
                  marginBottom: 12,
                  fontWeight: 600,
                }}
              >
                📊 Live Sensor Embed · Pollutant Breakdown
              </div>
              <PollutantConcentrationsWidget
                data={latestReading}
                loading={loading}
              />
            </section>

            {/* ── Article body paragraph 3 ── */}
            <p
              style={{
                fontSize: "1.05rem",
                lineHeight: 1.75,
                color: COLORS.bodyText,
                marginBottom: 20,
              }}
            >
              Community leaders in areas like Slovoville and Lufhereng have
              long complained of a persistent haze that health authorities
              attributed to seasonal fires. SACAQM sensor data tells a more
              nuanced story: spikes in NOx and VOC concentrations suggest
              additional contributions from heavy-vehicle traffic along the N14
              and N17 corridors, as well as illegal dumping and backyard metal
              smelting. The 24-hour trend chart below reflects how concentrations
              shift through the day — with morning and evening peaks corresponding
              to rush-hour traffic, and overnight dips when industrial activity
              slows.
            </p>

            {/* ── EMBED 4: AQTrendChart ── */}
            <section style={{ marginBottom: 32 }}>
              <div
                style={{
                  fontSize: "0.72rem",
                  textTransform: "uppercase",
                  letterSpacing: "0.1em",
                  color: COLORS.mutedLabel,
                  borderTop: "2px solid #e2e8f0",
                  paddingTop: 10,
                  marginBottom: 12,
                  fontWeight: 600,
                }}
              >
                📈 Live Sensor Embed · 24-Hour Air Quality Trend
              </div>
              <AQTrendChart
                data={historicalData}
                loading={loading}
                isDemo={isDemo}
                pollutant={trendPollutant}
                onPollutantChange={setTrendPollutant}
                initialTimeRange={"24h"}
              />
            </section>

            {/* Get the Code button */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
                marginBottom: 32,
              }}
            >
              <button
                onClick={() => setEmbedOpen(true)}
                style={{
                  padding: "10px 22px",
                  background: COLORS.navyDark,
                  color: "#fff",
                  border: "none",
                  borderRadius: 8,
                  cursor: "pointer",
                  fontSize: "0.9rem",
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                {"</>"} Get the Embed Code
              </button>
              <span style={{ fontSize: "0.78rem", color: COLORS.mutedLabel }}>
                Free for newsrooms · Creative Commons Attribution
              </span>
            </div>

            {/* Footer note */}
            <div
              style={{
                borderTop: "1px solid #e2e8f0",
                paddingTop: 16,
                fontSize: "0.78rem",
                color: COLORS.mutedLabel,
                lineHeight: 1.6,
              }}
            >
              <strong>Data attribution:</strong> All sensor readings are sourced
              from the SACAQM (South African Clean Air Quality Monitoring)
              open-data network. Data is updated continuously and may reflect a
              15–30 minute transmission lag from sensor nodes. For enquiries
              contact{" "}
              <span style={{ color: COLORS.navyDark }}>
                environmental@ourcitynews.co.za
              </span>
            </div>
          </article>

          {/* ── Right Sidebar ── */}
          <aside
            className="sidebar-col"
            style={{ flex: "0 0 28%", minWidth: 220 }}
          >
            {/* About this data */}
            <div
              style={{
                background: COLORS.white,
                borderRadius: 12,
                padding: 20,
                boxShadow: COLORS.widgetShadow,
                border: COLORS.widgetBorder,
                marginBottom: 20,
              }}
            >
              <div
                style={{
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                  color: COLORS.navyDark,
                  borderBottom: "2px solid #e2e8f0",
                  paddingBottom: 8,
                  marginBottom: 12,
                }}
              >
                About This Data
              </div>
              <p
                style={{
                  fontSize: "0.82rem",
                  color: COLORS.bodyText,
                  lineHeight: 1.65,
                  margin: 0,
                }}
              >
                This widget is powered by the SACAQM open API, integrating
                real-time sensor data from community-deployed IoT nodes across
                Gauteng. Widgets display hourly average values, and PM2.5/PM10
                colour thresholds follow South African DFFE (NAAQS) 1-hour
                guidelines.
              </p>
            </div>

            {/* Station info widget in sidebar */}
            <div style={{ marginBottom: 20 }}>
              <StationInfoWidget
                station={selectedStation}
                loading={loading}
                isDemo={isDemo}
              />
            </div>

            {/* Embed on your site */}
            <div
              style={{
                background: COLORS.navyDark,
                borderRadius: 12,
                padding: 20,
                marginBottom: 20,
              }}
            >
              <div
                style={{
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                  color: "#94a3b8",
                  marginBottom: 10,
                }}
              >
                Embed on Your Site
              </div>
              <p
                style={{
                  fontSize: "0.8rem",
                  color: "#cbd5e1",
                  lineHeight: 1.6,
                  marginBottom: 14,
                }}
              >
                Add live air quality data to your newsroom, community portal,
                or civic app. Free iFrame and JS widget.
              </p>
              <button
                onClick={() => setEmbedOpen(true)}
                style={{
                  width: "100%",
                  padding: "9px 0",
                  background: COLORS.red,
                  color: "#fff",
                  border: "none",
                  borderRadius: 7,
                  cursor: "pointer",
                  fontSize: "0.85rem",
                  fontWeight: 700,
                }}
              >
                📋 Get Embed Code
              </button>
            </div>

            {/* Related articles */}
            <div
              style={{
                background: COLORS.white,
                borderRadius: 12,
                padding: 20,
                boxShadow: COLORS.widgetShadow,
                border: COLORS.widgetBorder,
              }}
            >
              <div
                style={{
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                  color: COLORS.navyDark,
                  borderBottom: "2px solid #e2e8f0",
                  paddingBottom: 8,
                  marginBottom: 12,
                }}
              >
                Related Articles
              </div>
              {RELATED_ARTICLES.map((a, i) => (
                <div
                  key={i}
                  style={{
                    paddingBottom: 10,
                    marginBottom: 10,
                    borderBottom:
                      i < RELATED_ARTICLES.length - 1
                        ? "1px solid #f1f5f9"
                        : "none",
                  }}
                >
                  <span
                    style={{
                      display: "inline-block",
                      background: "#f1f5f9",
                      color: COLORS.mutedLabel,
                      fontSize: "0.65rem",
                      fontWeight: 700,
                      textTransform: "uppercase",
                      padding: "1px 6px",
                      borderRadius: 3,
                      marginBottom: 4,
                    }}
                  >
                    {a.tag}
                  </span>
                  <a
                    href="#"
                    style={{
                      display: "block",
                      fontSize: "0.82rem",
                      fontWeight: 600,
                      color: COLORS.navyDark,
                      lineHeight: 1.4,
                      textDecoration: "none",
                      marginBottom: 2,
                    }}
                  >
                    {a.title}
                  </a>
                  <div style={{ fontSize: "0.68rem", color: COLORS.mutedLabel }}>
                    {a.date}
                  </div>
                </div>
              ))}
            </div>
          </aside>
        </div>
      </main>

      {/* ── Footer ── */}
      <footer
        style={{
          background: COLORS.navyDark,
          color: "#94a3b8",
          textAlign: "center",
          padding: "20px",
          fontSize: "0.8rem",
        }}
      >
        <div style={{ marginBottom: 6 }}>
          <span style={{ color: "#fff", fontFamily: "Georgia, serif", fontWeight: 700 }}>
            Our City News
          </span>{" "}
          · Johannesburg's Independent Voice
        </div>
        <div>
          Powered by{" "}
          <span style={{ color: COLORS.red, fontWeight: 600 }}>SACAQM</span> ·
          Data from the South African Clean Air Quality Monitoring Network
        </div>
      </footer>

      <EmbedCodeModal
        open={embedOpen}
        onClose={() => setEmbedOpen(false)}
        stationId={selectedStation?.slug || selectedStation?._id}
        widgetType="current-aqi"
      />

    </div>
  );
}

// ─────────────────────────────────────────────
// Main exported component: OurCityNewsWidget
// ─────────────────────────────────────────────
export default function OurCityNewsWidget() {
  const location = useLocation();
  const config = useMemo(() => parseWidgetConfig(location.search), [location.search]);
  const [demoMode, setDemoMode] = useState(false);
  const [demoScenario, setDemoScenario] = useState("Good");
  const [demoValues, setDemoValues] = useState({});
  const [selectedStationId, setSelectedStationId] = useState(config.station);
  const [alertActive, setAlertActive] = useState(false);
  const [demoAgentAlert, setDemoAgentAlert] = useState(config.demoAlert);
  const [panelOpen, setPanelOpen] = useState(false);
  const [snackbar, setSnackbar] = useState({ open: false, message: "", severity: "info" });

  useEffect(() => {
    setSelectedStationId(config.station);
  }, [config.station]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return undefined;
    const stationChannel = new BroadcastChannel("sacaqm:widget-station");
    stationChannel.onmessage = (event) => {
      if (typeof event.data?.stationId === "string") setSelectedStationId(event.data.stationId);
    };
    return () => stationChannel.close();
  }, []);
  const handleDemoValueChange = useCallback((field, value) => {
    setDemoValues((prev) => ({ ...prev, [field]: value }));
  }, []);

  const handleScenarioChange = useCallback((scenario) => {
    setDemoScenario(scenario);
    setDemoValues({}); // reset custom overrides when scenario changes
    setAlertActive(false);
  }, []);

  const handleTriggerAlert = useCallback(() => {
    setAlertActive(true);
    setDemoValues((prev) => ({ ...prev, pm2p5: 228, pm10p0: 315, nox: 160 }));
    setSnackbar({ open: true, message: "⚠️ Pollution alert triggered!", severity: "warning" });
  }, []);

  const handleResetDemo = useCallback(() => {
    setDemoScenario("Good");
    setDemoValues({});
    setAlertActive(false);
    setDemoAgentAlert(false);
    setSnackbar({ open: true, message: "Demo reset to Good scenario", severity: "success" });
  }, []);

  const handleSwitchToDemo = useCallback(() => {
    setDemoMode(true);
    setSnackbar({ open: true, message: "Switched to demonstration mode", severity: "info" });
  }, []);

  const { stations, selectedStation, latestReading, historicalData, loading, error, refetch } =
    useAirQualityData(
      selectedStationId,
      demoMode,
      demoScenario,
      demoValues,
      config.timeRange
    );
  const networkAveragePm25 = useJohannesburgAverage(stations, config.refreshSeconds);
  const averagePm25 = demoMode ? Number(latestReading?.pm2p5) : networkAveragePm25;

  useEffect(() => {
    if (config.embed || !config.station || !stations.length) return;
    const resolvedStation = findStation(stations, config.station);
    if (resolvedStation && resolvedStation._id !== selectedStationId) {
      setSelectedStationId(resolvedStation._id);
    }
  }, [config.embed, config.station, selectedStationId, stations]);

  useEffect(() => {
    if (demoMode) return undefined;
    const intervalId = window.setInterval(refetch, config.refreshSeconds * 1000);
    return () => window.clearInterval(intervalId);
  }, [config.refreshSeconds, demoMode, refetch]);

  // Auto-select first station when stations load
  useEffect(() => {
    if (!selectedStationId && stations.length > 0) {
      setSelectedStationId(stations[0]._id);
    }
  }, [stations, selectedStationId]);

  // Auto-fallback to demo on API error
  useEffect(() => {
    if (error && !demoMode) {
      setSnackbar({
        open: true,
        message: "Live API unavailable. Click 'Switch to Demo Mode' below.",
        severity: "error",
      });
    }
  }, [error, demoMode]);

  if (config.embed) {
    return (
      <EmbeddedWidget
        widgetType={config.widgetType}
        theme={config.theme}
        pollutant={config.pollutant}
        timeRange={config.timeRange}
        latestReading={latestReading}
        historicalData={historicalData}
        loading={loading}
        error={error}
        selectedStation={selectedStation}
        stations={stations}
        stationId={selectedStation?._id || ""}
        onStationChange={setSelectedStationId}
        refreshSeconds={config.refreshSeconds}
        isDemo={demoMode || config.demoAlert}
        alertActive={alertActive || config.demoAlert}
        averagePm25={averagePm25}
        warnings={config.warnings}
      />
    );
  }

  return (
    <>
      <OurCityNewsLayout
        stations={stations}
        selectedStation={selectedStation}
        latestReading={latestReading}
        historicalData={historicalData}
        loading={loading}
        error={error}
        isDemo={demoMode}
        alertActive={alertActive}
        demoAgentAlert={demoAgentAlert}
        averagePm25={averagePm25}
        selectedStationId={selectedStationId}
        onStationChange={setSelectedStationId}
        onSwitchToDemo={handleSwitchToDemo}
        onLogout={() => {
          sessionStorage.removeItem("sacaqmWidgetAccess");
          window.location.hash = "/news-widget-login";
        }}
      />

      <DemoControlPanel
        demoMode={demoMode}
        onToggleDemo={setDemoMode}
        demoAgentAlert={demoAgentAlert}
        onToggleDemoAgentAlert={setDemoAgentAlert}
        demoScenario={demoScenario}
        onScenarioChange={handleScenarioChange}
        demoValues={demoValues}
        onDemoValueChange={handleDemoValueChange}
        stations={demoMode ? DEMO_STATIONS : stations}
        selectedStationId={selectedStationId}
        onStationChange={setSelectedStationId}
        onTriggerAlert={handleTriggerAlert}
        onResetDemo={handleResetDemo}
        open={panelOpen}
        onToggle={() => setPanelOpen((o) => !o)}
      />

      <Snackbar
        open={snackbar.open}
        autoHideDuration={4000}
        onClose={() => setSnackbar((s) => ({ ...s, open: false }))}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          onClose={() => setSnackbar((s) => ({ ...s, open: false }))}
          severity={snackbar.severity}
          sx={{ width: "100%" }}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>
    </>
  );
}

