export type ActionLabel = 'STRONG_BUY' | 'ACCUMULATE' | 'WATCH' | 'AVOID' | 'OVEREXTENDED';

export type PredictedDirection =
  | 'STRONG_UP'
  | 'LEAN_UP'
  | 'NEUTRAL'
  | 'LEAN_DOWN'
  | 'STRONG_DOWN';

export type RedditSentimentTrend =
  | 'IMPROVING'
  | 'STABLE'
  | 'COOLING'
  | 'HYPE_EXTREME'
  | 'NO_DATA';

export interface MovementPrediction {
  horizon: '20d';
  predictedDirection: PredictedDirection;
  expectedMovePct: number;
  confidencePct: number;
  quantBaseScore: number;
  qualitativeBiasPts: number;
  biasBreakdown: {
    ceoAndTechPts: number;
    userThesisPts: number;
    reddit7dPts: number;
    intraday6hPts: number;
  };
  summary: string;
}

export type OrderFlowLabel =
  | 'STRONG_INFLOW'
  | 'NET_INFLOW'
  | 'NEUTRAL'
  | 'NET_OUTFLOW'
  | 'STRONG_OUTFLOW';

export type OpportunitySortBy = 'score' | 'range52w' | 'inflow' | 'upside' | 'price';

export interface HorizonRangeMetrics {
  windowLabel: '30d' | '90d' | '52w' | '2y';
  barsUsed: number;
  high: number;
  low: number;
  rangePosition: number;
  pctFromHigh: number;
  pctAboveLow: number;
  upsideToHighPct: number;
  downsideToLowPct: number;
  upsideDownsideRatio: number;
}

export interface TechnicalContext {
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  priceVsSma20Pct: number | null;
  priceVsSma50Pct: number | null;
  priceVsSma200Pct: number | null;
  sma50Slope20dPct: number | null;
  rsi14: number | null;
  atr14Pct: number | null;
  volatility20d: number | null;
  momentum5dPct: number | null;
  momentum20dPct: number | null;
  momentum60dPct: number | null;
  relativeStrengthVsBenchmark20dPct: number | null;
}

export interface WindowOrderFlowMetrics {
  barsUsed: number;
  buyDollarFlowUsd: number;
  sellDollarFlowUsd: number;
  netInflowUsd: number;
  buySellRatio: number;
}

export interface OrderFlowSummary {
  source: string;
  cmf20: number | null;
  mfi14: number | null;
  rvol20: number | null;
  vwap20: number | null;
  vwapGapPct: number | null;
  flow5d: WindowOrderFlowMetrics;
  flow20d: WindowOrderFlowMetrics;
  intradayFlow: WindowOrderFlowMetrics | null;
  largeOrderNetInflowUsd: number | null;
  accumulationDivergence: boolean;
  flowLabel: OrderFlowLabel;
}

export interface ActiveThesisSignal {
  thesisId: string;
  symbol: string;
  direction: 'BULLISH' | 'NEUTRAL' | 'BEARISH';
  conviction: number;
  productGrowthScore: number;
  normalizedScore: number;
  targetPrice: number | null;
  expiresAt: string | null;
  thesisNotes: string;
  keyCatalysts: string[];
}

export interface PillarScoreDetail {
  score: number | null;
  baseWeight: number;
  effectiveWeight: number;
  available: boolean;
}

export interface OpportunityScoreResult {
  opportunityScore: number;
  actionLabel: ActionLabel;
  fallingKnifeFlag: boolean;
  dataCompleteness: number;
  pillars: {
    highLowValue: PillarScoreDetail;
    orderFlow: PillarScoreDetail;
    corporateEvents: PillarScoreDetail;
    reddit: PillarScoreDetail;
    userThesis: PillarScoreDetail;
  };
  prediction?: MovementPrediction;
  rationale: string[];
  riskFlags: string[];
}

export interface SignalEvidenceItem {
  id: string;
  sourceType: 'REDDIT' | 'NEWS' | 'EARNINGS_CALL' | 'CEO_MEETING' | 'SEC_FILING';
  publishedAt: string;
  title: string;
  summary: string | null;
  polarityScore: number | null;
  growthSignal: number | null;
  url: string | null;
  llmModel: string | null;
}

export interface TickerQualitativeSummary {
  redditScore: number | null;
  redditDocCount: number;
  reddit7dScore?: number | null;
  reddit7dDocCount?: number;
  redditTrend?: RedditSentimentTrend;
  corporateEventsScore: number | null;
  corporateDocCount: number;
  executiveTechScore?: number | null;
  executiveDocCount?: number;
  newsContrarianDamped?: boolean;
  topReddit: SignalEvidenceItem[];
  topCorporate: SignalEvidenceItem[];
}

export interface IntradayHorizonForecast {
  horizonHours: 1 | 4 | 6;
  direction: 'HIGH_CONVICTION_UP' | 'LEAN_UP' | 'NEUTRAL' | 'LEAN_DOWN' | 'HIGH_CONVICTION_DOWN';
  expectedMovePct: number;
  predictedAtrUnits: number;
  recommendedForTrading: boolean;
  confidenceTier: 'SNIPER_TOP5' | 'HIGH_TOP10' | 'MODERATE' | 'LOW_EDGE_NOISE';
  walkForwardProof: {
    top5AccuracyPct: number;
    top5ProfitFactor: number;
    top5AvgNetBps: number;
    profitableFolds: string;
  };
}

export interface IntradayForecastSummary {
  modelVersion: string;
  asOfTimestamp: number;
  hourlyBarsUsed: number;
  atr14Pct: number;
  bestHorizonHours: 6 | 4;
  horizons: {
    h1: IntradayHorizonForecast;
    h4: IntradayHorizonForecast;
    h6: IntradayHorizonForecast;
  };
}

export interface TickerOpportunitySnapshot {
  symbol: string;
  provider: string;
  asOfTimestamp: number;
  fetchedAt: number;
  barsCount: number;
  snapshotId?: string | null;
  policyVersion?: string;
  meta: {
    currency?: string;
    exchangeName?: string;
    instrumentType?: string;
    marketState: string;
    regularMarketVolume: number | null;
  };
  valuation: {
    currentPrice: number;
    previousClose: number | null;
    dayChangePct: number | null;
    ranges: {
      d30: HorizonRangeMetrics;
      d90: HorizonRangeMetrics;
      w52: HorizonRangeMetrics;
      y2: HorizonRangeMetrics;
    };
    technicals: TechnicalContext;
  };
  orderFlow: OrderFlowSummary;
  intradayForecast?: IntradayForecastSummary | null;
  activeThesis: ActiveThesisSignal | null;
  qualitative: TickerQualitativeSummary | null;
  scoring: OpportunityScoreResult;
}

export interface OpportunitiesResponse {
  timestamp: number;
  provider: string;
  benchmark: {
    symbol: string;
    momentum20dPct: number | null;
  };
  count: number;
  ranked: TickerOpportunitySnapshot[];
  failed: Array<{ symbol: string; reason: string }>;
}

export interface RecessionHorizonForecast {
  horizonMonths: 12 | 18 | 24;
  nberRecessionProbPct: number;
  historicalBaseRecPct: number;
  sp500Bear15ProbPct: number;
  historicalBaseBearPct: number;
  walkForwardRecAuc: number;
  riskLevel: 'NORMAL' | 'ELEVATED' | 'HIGH_ALERT';
}

export interface MacroRegimeResponse {
  timestamp: number;
  spy: {
    price: number | null;
    aboveSma200: boolean;
    priceVsSma200Pct: number | null;
    momentum20dPct: number | null;
  };
  gld: {
    price: number | null;
    aboveSma200: boolean;
    priceVsSma200Pct: number | null;
    momentum20dPct: number | null;
  };
  slv: {
    price: number | null;
    momentum20dPct: number | null;
  };
  crossAsset: {
    gldSlvRatio: number | null;
    slvVsGld20dPct: number | null;
    gldVsSpy20dPct: number | null;
    metalsRegime: string;
    rationale: string;
  };
  recommendedBearSleeve: {
    equityPct: number;
    gldPct: number;
    cashPct: number;
  };
  fredMacro: {
    available: boolean;
    source: 'FRED_LIVE' | 'UNAVAILABLE';
    asOf: string | null;
    inputs: {
      yc10y2y: number | null;
      yc10y2yMin12m: number | null;
      yc10y3m: number | null;
      baa10y: number | null;
      fedFunds: number | null;
      claimsYoYPct: number | null;
      sahm: number | null;
      indproYoYPct: number | null;
    };
    rules: {
      r12CurveInvAndTrendBreak: boolean;
      r3YieldCurveUninverting: boolean;
      r6ClaimsSurge: boolean;
      r11CurveAndRealEconomyStress: boolean;
      r8CreditSpreadStress: boolean;
    };
    bearPutGateActive: boolean;
    bearPutGateReason: string;
    recessionForecast: {
      m12: RecessionHorizonForecast;
      m18: RecessionHorizonForecast;
      m24: RecessionHorizonForecast;
    } | null;
  } | null;
}
