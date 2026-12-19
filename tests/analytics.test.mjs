import test from "node:test";
import assert from "node:assert/strict";
import { calculateFunnelMetrics } from "../src/lib/analytics.ts";
import { createSessionToken } from "../src/lib/auth.ts";
import { GET as getAnalytics } from "../src/app/api/analytics/route.ts";
import { NextRequest } from "next/server";

test("calculateFunnelMetrics handles empty event and sale streams safely", () => {
  const result = calculateFunnelMetrics([], []);

  assert.equal(result.pageViews, 0);
  assert.equal(result.uniqueVisitors, 0);
  assert.equal(result.totalClicks, 0);
  assert.equal(result.salesCount, 0);
  assert.equal(result.totalRevenueETB, 0);
  assert.equal(result.clickThroughRate, 0);
  assert.equal(result.salesConversionRate, 0);
  assert.equal(result.aovETB, 0);
});

test("calculateFunnelMetrics accurately counts unique visitors and action taps", () => {
  const mockEvents = [
    { eventType: "PAGE_VIEW", visitorId: "visitor-A" },
    { eventType: "PAGE_VIEW", visitorId: "visitor-B" },
    { eventType: "PAGE_VIEW", visitorId: "visitor-A" }, // Repeat visit
    { eventType: "PAGE_VIEW", visitorId: "visitor-C" },
    { eventType: "TELEGRAM_CLICK", visitorId: "visitor-A" },
    { eventType: "CALL_CLICK", visitorId: "visitor-B" },
    { eventType: "MAP_CLICK", visitorId: "visitor-B" },
    { eventType: "COPY_CODE", visitorId: "visitor-C" },
  ];

  const mockSales = [
    { amountETB: 450.5 },
    { amountETB: 549.5 },
  ];

  const result = calculateFunnelMetrics(mockEvents, mockSales);

  assert.equal(result.pageViews, 4, "Must have 4 page view events");
  assert.equal(result.uniqueVisitors, 3, "Must have 3 unique visitors (A, B, C)");
  assert.equal(result.telegramClicks, 1);
  assert.equal(result.callClicks, 1);
  assert.equal(result.mapClicks, 1);
  assert.equal(result.copyCodeClicks, 1);
  assert.equal(result.totalClicks, 4);
  assert.equal(result.salesCount, 2);
  assert.equal(result.totalRevenueETB, 1000.0, "Sum of 450.50 + 549.50 must be exactly 1000.00");
  assert.equal(result.aovETB, 500.0, "AOV must be 1000 / 2 = 500.00");
  assert.equal(result.clickThroughRate, 100.0, "4 clicks / 4 views = 100.0%");
  assert.equal(result.salesConversionRate, 66.7, "2 sales / 3 unique visitors = 66.7%");
});

test("calculateFunnelMetrics eliminates floating-point drift on decimal currency additions", () => {
  // Test standard JavaScript float error case: 0.1 + 0.2 !== 0.3
  const sales = [
    { amountETB: 0.1 },
    { amountETB: 0.2 },
    { amountETB: 199.99 },
    { amountETB: 0.01 },
  ];

  const result = calculateFunnelMetrics([], sales);
  assert.equal(result.totalRevenueETB, 200.3, "Must equal exactly 200.30 ETB without float rounding bugs");
});

test("GET /api/analytics requires authentication", async () => {
  const req = new NextRequest("http://localhost:3000/api/analytics");
  const res = await getAnalytics(req);
  assert.equal(res.status, 401);
});

test("GET /api/analytics rejects Staff members with 403 Forbidden", async () => {
  const staffToken = createSessionToken({
    userId: "usr_staff",
    name: "Cashier",
    phone: "0911000000",
    role: "STAFF",
    brandId: "brd_1",
  });

  const req = new NextRequest("http://localhost:3000/api/analytics", {
    headers: {
      Cookie: `ethiolink_session=${staffToken}`,
    },
  });

  const res = await getAnalytics(req);
  assert.equal(res.status, 403, "Staff must be strictly forbidden from business financial analytics");
});

// Package D: Unique visitors count distinct visitor IDs across all event types
test("calculateFunnelMetrics counts distinct visitor IDs across all event types (not only PAGE_VIEW)", () => {
  const events = [
    { eventType: "PAGE_VIEW", visitorId: "visitor-1" },
    { eventType: "TELEGRAM_CLICK", visitorId: "visitor-2" },
    { eventType: "CALL_CLICK", visitorId: "visitor-3" },
    { eventType: "MAP_CLICK", visitorId: "visitor-2" }, // repeat visitor, different event type
    { eventType: "COPY_CODE", visitorId: "visitor-1" }, // repeat visitor, different event type
  ];

  const result = calculateFunnelMetrics(events, []);

  assert.equal(result.uniqueVisitors, 3, "Must count 3 distinct visitors across all event types");
  assert.equal(result.pageViews, 1, "Only 1 PAGE_VIEW event");
  assert.equal(result.telegramClicks, 1);
  assert.equal(result.callClicks, 1);
  assert.equal(result.mapClicks, 1);
  assert.equal(result.copyCodeClicks, 1);
  assert.equal(result.totalClicks, 4);
});

// Package D: Repeated events from same visitor do not inflate unique visitor count
test("calculateFunnelMetrics does not inflate unique visitors from repeated events", () => {
  const events = [
    { eventType: "PAGE_VIEW", visitorId: "visitor-1" },
    { eventType: "PAGE_VIEW", visitorId: "visitor-1" },
    { eventType: "PAGE_VIEW", visitorId: "visitor-1" },
    { eventType: "TELEGRAM_CLICK", visitorId: "visitor-1" },
    { eventType: "TELEGRAM_CLICK", visitorId: "visitor-1" },
  ];

  const result = calculateFunnelMetrics(events, []);

  assert.equal(result.uniqueVisitors, 1, "Repeated events from same visitor count as 1 unique visitor");
  assert.equal(result.pageViews, 3);
  assert.equal(result.telegramClicks, 2);
});

// Package D: Missing or invalid visitor IDs do not become a shared visitor
test("calculateFunnelMetrics ignores missing or invalid visitor IDs", () => {
  const events = [
    { eventType: "PAGE_VIEW", visitorId: "visitor-1" },
    { eventType: "PAGE_VIEW", visitorId: "" }, // empty string
    { eventType: "PAGE_VIEW", visitorId: null }, // null
    { eventType: "PAGE_VIEW", visitorId: undefined }, // undefined
    { eventType: "PAGE_VIEW", visitorId: "visitor-2" },
  ];

  const result = calculateFunnelMetrics(events, []);

  assert.equal(result.uniqueVisitors, 2, "Only valid visitor IDs count");
  assert.equal(result.pageViews, 5);
});

// Package D: Zero visitors handled safely (no NaN, Infinity, or misleading percentages)
test("calculateFunnelMetrics handles zero visitors safely", () => {
  const events = [
    { eventType: "PAGE_VIEW", visitorId: "" },
    { eventType: "PAGE_VIEW", visitorId: null },
  ];

  const result = calculateFunnelMetrics(events, []);

  assert.equal(result.uniqueVisitors, 0);
  assert.equal(result.salesConversionRate, 0, "Zero visitors → 0% conversion, not NaN");
  assert.equal(result.clickThroughRate, 0);
  assert.equal(result.aovETB, 0);
});

// Package D: Sales conversion uses recorded sales divided by estimated unique visitors
test("calculateFunnelMetrics computes sales conversion as sales / unique visitors", () => {
  const events = [
    { eventType: "PAGE_VIEW", visitorId: "v1" },
    { eventType: "PAGE_VIEW", visitorId: "v2" },
    { eventType: "PAGE_VIEW", visitorId: "v3" },
    { eventType: "PAGE_VIEW", visitorId: "v4" },
    { eventType: "PAGE_VIEW", visitorId: "v5" },
  ];
  const sales = [
    { amountETB: 100 },
    { amountETB: 200 },
  ];

  const result = calculateFunnelMetrics(events, sales);

  assert.equal(result.salesCount, 2);
  assert.equal(result.uniqueVisitors, 5);
  assert.equal(result.salesConversionRate, 40.0, "2 sales / 5 unique visitors = 40.0%");
});

// Package D: Voided sales excluded from conversion rate
test("calculateFunnelMetrics excludes voided sales from conversion rate", () => {
  const events = [
    { eventType: "PAGE_VIEW", visitorId: "v1" },
    { eventType: "PAGE_VIEW", visitorId: "v2" },
  ];
  const sales = [
    { amountETB: 100, isVoided: false },
    { amountETB: 200, isVoided: true },
  ];

  const result = calculateFunnelMetrics(events, sales);

  assert.equal(result.salesCount, 1, "Voided sale excluded");
  assert.equal(result.salesConversionRate, 50.0, "1 sale / 2 unique visitors = 50.0%");
});

// Package D: Action taps are aggregate metrics, not distinct leads or verified conversions
test("calculateFunnelMetrics reports action taps as aggregate counts only", () => {
  const events = [
    { eventType: "TELEGRAM_CLICK", visitorId: "v1" },
    { eventType: "TELEGRAM_CLICK", visitorId: "v1" },
    { eventType: "CALL_CLICK", visitorId: "v2" },
    { eventType: "MAP_CLICK", visitorId: "v3" },
    { eventType: "COPY_CODE", visitorId: "v4" },
  ];

  const result = calculateFunnelMetrics(events, []);

  assert.equal(result.totalClicks, 5);
  assert.equal(result.telegramClicks, 2, "Same visitor tapping twice = 2 taps");
  assert.equal(result.uniqueVisitors, 4, "But only 4 unique visitors");
  assert.notEqual(result.totalClicks, result.uniqueVisitors, "Total clicks != unique visitors (taps are not distinct leads)");
});

// Package D: Estimated unique visitors may exceed page views (visitors can tap
// Telegram/call/map without ever generating a PAGE_VIEW event). No funnel
// percentage may be derived between these non-nested populations.
test("calculateFunnelMetrics allows unique visitors to exceed page views", () => {
  const events = [
    { eventType: "TELEGRAM_CLICK", visitorId: "v1" },
    { eventType: "TELEGRAM_CLICK", visitorId: "v2" },
    { eventType: "CALL_CLICK", visitorId: "v3" },
    { eventType: "MAP_CLICK", visitorId: "v4" },
    { eventType: "PAGE_VIEW", visitorId: "v1" },
  ];

  const result = calculateFunnelMetrics(events, []);

  assert.equal(result.pageViews, 1, "Only 1 page view");
  assert.equal(result.uniqueVisitors, 4, "4 distinct visitors across all event types");
  assert.ok(result.uniqueVisitors > result.pageViews, "Unique visitors can exceed page views");
  assert.equal(result.salesConversionRate, 0, "No sales → 0% conversion, no misleading funnel percentage");
});

// Package D: Copy-code events and recorded sales are counted independently;
// they are never combined into a single pipeline stage.
test("calculateFunnelMetrics keeps copy-code events and sales separate", () => {
  const events = [
    { eventType: "COPY_CODE", visitorId: "v1" },
    { eventType: "COPY_CODE", visitorId: "v2" },
  ];
  const sales = [
    { amountETB: 100 },
  ];

  const result = calculateFunnelMetrics(events, sales);

  assert.equal(result.copyCodeClicks, 2, "2 copy-code events");
  assert.equal(result.salesCount, 1, "1 recorded sale");
  assert.notEqual(result.copyCodeClicks, result.salesCount, "Copy-code clicks != sales count");
});

// Package D: Zero action taps are handled safely without NaN or misleading values
test("calculateFunnelMetrics handles zero action taps safely", () => {
  const events = [
    { eventType: "PAGE_VIEW", visitorId: "v1" },
  ];

  const result = calculateFunnelMetrics(events, []);

  assert.equal(result.totalClicks, 0);
  assert.equal(result.telegramClicks, 0);
  assert.equal(result.callClicks, 0);
  assert.equal(result.mapClicks, 0);
  assert.equal(result.copyCodeClicks, 0);
  assert.equal(result.clickThroughRate, 0);
  assert.equal(result.salesConversionRate, 0);
});

// Package D: MAP_CLICK events are counted as map-link taps, not as in-store sales or POS conversions.
// Map clicks are action taps only — they never contribute to salesCount or revenue.
test("calculateFunnelMetrics treats map clicks as taps, not in-store sales", () => {
  const events = [
    { eventType: "MAP_CLICK", visitorId: "v1" },
    { eventType: "MAP_CLICK", visitorId: "v2" },
    { eventType: "MAP_CLICK", visitorId: "v3" },
  ];
  const sales = [{ amountETB: 100 }];

  const result = calculateFunnelMetrics(events, sales);

  assert.equal(result.mapClicks, 3, "3 map-link taps recorded");
  assert.equal(result.salesCount, 1, "1 sale recorded separately");
  assert.equal(result.totalClicks, 3, "Total taps equals map clicks only");
  assert.notEqual(result.mapClicks, result.salesCount, "Map taps != sales count (taps are not sales)");
});

// Package D: Action tap percentages are shares of total taps with safe zero handling
test("calculateFunnelMetrics computes tap percentages as shares of total taps", () => {
  const events = [
    { eventType: "TELEGRAM_CLICK", visitorId: "v1" },
    { eventType: "TELEGRAM_CLICK", visitorId: "v2" },
    { eventType: "MAP_CLICK", visitorId: "v3" },
    { eventType: "CALL_CLICK", visitorId: "v4" },
  ];

  const result = calculateFunnelMetrics(events, []);

  assert.equal(result.totalClicks, 4);
  const tgPct = Math.round((result.telegramClicks / result.totalClicks) * 100);
  const mapPct = Math.round((result.mapClicks / result.totalClicks) * 100);
  const callPct = Math.round((result.callClicks / result.totalClicks) * 100);
  assert.equal(tgPct, 50, "Telegram taps are 50% of total taps");
  assert.equal(mapPct, 25, "Map taps are 25% of total taps");
  assert.equal(callPct, 25, "Call taps are 25% of total taps");
  assert.equal(tgPct + mapPct + callPct, 100, "Tap shares sum to 100%");
});
