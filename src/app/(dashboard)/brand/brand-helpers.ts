export interface WeeklyVelocityBucket {
  label: string;
  dateRange: string;
  amountETB: number;
  count: number;
  percentage: number;
  isPeak: boolean;
}

export interface BranchHotspotItem {
  name: string;
  channelName: string;
  type: "store" | "telegram" | "phone";
  sharePercent: number;
  amountETB: number;
  salesCount: number;
}

export interface CreatorRosterItem {
  id: string;
  name: string;
  phone: string;
  telegramUsername: string | null;
  campaignsCount: number;
  campaignNames: string[];
}

export interface PeriodTrends {
  revenueTrendPercent: number | null;
  visitsTrendPercent: number | null;
  salesCountTrendPercent: number | null;
  weeklyVelocityPercent: number | null;
}

export interface SalesTimelinePoint {
  date: string;
  amountETB: number;
  cumulativeETB: number;
}

/**
 * Calculates 5 sequential 7-day velocity buckets ending at baseDate (W1 to W5).
 */
export function calculateWeeklyVelocity(
  sales: Array<{ amountETB: number | string; createdAt: string | Date }>,
  baseDate: Date = new Date()
): WeeklyVelocityBucket[] {
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  const ONE_WEEK_MS = 7 * ONE_DAY_MS;
  const baseTime = baseDate.getTime();

  // Create 5 buckets: W1 (35-28d ago), W2 (28-21d ago), W3 (21-14d ago), W4 (14-7d ago), W5 (7d ago to now)
  const buckets: WeeklyVelocityBucket[] = [];

  for (let i = 4; i >= 0; i--) {
    const weekIndex = 4 - i; // 0 for W1, 4 for W5
    const weekStartMs = baseTime - (i + 1) * ONE_WEEK_MS;
    const weekEndMs = baseTime - i * ONE_WEEK_MS;

    const startDate = new Date(weekStartMs);
    const endDate = new Date(weekEndMs);

    const fmt = (d: Date) =>
      d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const dateRange = `${fmt(startDate)} - ${fmt(endDate)}`;

    buckets.push({
      label: `W${weekIndex + 1}`,
      dateRange,
      amountETB: 0,
      count: 0,
      percentage: 0,
      isPeak: false,
    });
  }

  // Aggregate sales into buckets
  for (const sale of sales) {
    const saleTime = new Date(sale.createdAt).getTime();
    const amount = Number(sale.amountETB) || 0;

    for (let i = 0; i < 5; i++) {
      const weekIndexFromEnd = 4 - i;
      const weekStartMs = baseTime - (weekIndexFromEnd + 1) * ONE_WEEK_MS;
      const weekEndMs = baseTime - weekIndexFromEnd * ONE_WEEK_MS;

      if (saleTime >= weekStartMs && saleTime < weekEndMs) {
        buckets[i].amountETB += amount;
        buckets[i].count += 1;
        break;
      }
    }
  }

  const maxAmount = Math.max(...buckets.map((b) => b.amountETB), 0);

  for (const bucket of buckets) {
    if (maxAmount > 0) {
      bucket.percentage = Math.max(12, Math.round((bucket.amountETB / maxAmount) * 100));
      bucket.isPeak = bucket.amountETB === maxAmount && bucket.amountETB > 0;
    } else {
      bucket.percentage = 12; // Baseline stub so bars remain visually balanced
      bucket.isPeak = false;
    }
  }

  // If no single peak was found because all were 0, mark the last one as current
  if (maxAmount === 0 && buckets.length > 0) {
    buckets[buckets.length - 1].isPeak = true;
  }

  return buckets;
}

/**
 * Derives operational branch hotspots from recorded sales notes.
 *
 * NOTE: The database does not store structured branch or channel information
 * on sales records. Sale notes are free-text merchant-entered fields, so any
 * branch/channel attribution derived from them would be a guess, not structured
 * data. This function intentionally returns an empty array until structured
 * branch/channel fields are added to the schema (out of scope for Package D).
 *
 * No schema changes or migrations are made in this PR.
 */
export function calculateBranchHotspots(
  _sales: Array<{ amountETB: number | string; notes?: string | null }>
): BranchHotspotItem[] {
  // No structured branch/channel data is stored on sales records.
  // Returning empty results rather than inferring from free-text notes.
  return [];
}

/**
 * Builds SVG smooth Bezier curve coordinates for the Ad Spend vs Attributed Revenue chart.
 */
export function generateSalesCurvePaths(
  sales: Array<{ amountETB: number | string; createdAt: string | Date }>,
  width = 540
): {
  salesAreaPath: string;
  salesStrokePath: string;
  peakPoint: { x: number; y: number };
  maxETB: number;
} {
  const topPadding = 20;
  const bottomBaseline = 145;
  const availableHeight = bottomBaseline - topPadding;

  if (!sales || sales.length === 0) {
    // Gentle default curves for zero state
    return {
      salesAreaPath: `M 0 ${bottomBaseline} L ${width} ${bottomBaseline} L 0 ${bottomBaseline} Z`,
      salesStrokePath: `M 0 ${bottomBaseline} L ${width} ${bottomBaseline}`,
      peakPoint: { x: width, y: bottomBaseline },
      maxETB: 0,
    };
  }

  // Sort sales chronologically
  const sorted = [...sales].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  let cumulative = 0;
  const points: Array<{ x: number; y: number; amount: number }> = [];

  const firstTime = new Date(sorted[0].createdAt).getTime();
  const lastTime = new Date(sorted[sorted.length - 1].createdAt).getTime();
  const timeSpan = Math.max(lastTime - firstTime, 1);

  const totalAmount = sorted.reduce((sum, s) => sum + (Number(s.amountETB) || 0), 0);

  // Initial origin point
  points.push({ x: 0, y: bottomBaseline, amount: 0 });

  for (let i = 0; i < sorted.length; i++) {
    const sale = sorted[i];
    cumulative += Number(sale.amountETB) || 0;
    const saleTime = new Date(sale.createdAt).getTime();

    // Map time to X coordinate (margin 20 to width - 10)
    const normX = sorted.length === 1
      ? width * 0.75
      : 20 + ((saleTime - firstTime) / timeSpan) * (width - 40);

    // Map cumulative to Y coordinate (bottomBaseline down to topPadding)
    const normY = bottomBaseline - (cumulative / (totalAmount || 1)) * availableHeight;

    points.push({
      x: Math.round(normX),
      y: Math.round(Math.max(topPadding, normY)),
      amount: cumulative,
    });
  }

  // Ensure end point reaches right edge
  const lastP = points[points.length - 1];
  if (lastP.x < width) {
    points.push({ x: width, y: lastP.y, amount: totalAmount });
  }

  // Build SVG path with cubic bezier smoothing
  let strokePath = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const cpX1 = prev.x + (curr.x - prev.x) / 2;
    const cpY1 = prev.y;
    const cpX2 = prev.x + (curr.x - prev.x) / 2;
    const cpY2 = curr.y;
    strokePath += ` C ${cpX1} ${cpY1}, ${cpX2} ${cpY2}, ${curr.x} ${curr.y}`;
  }

  const areaPath = `${strokePath} L ${width} 160 L 0 160 Z`;

  const peakPoint = {
    x: points[points.length - 1].x,
    y: points[points.length - 1].y,
  };

  return {
    salesAreaPath: areaPath,
    salesStrokePath: strokePath,
    peakPoint,
    maxETB: totalAmount,
  };
}
