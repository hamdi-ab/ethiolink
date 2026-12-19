import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateWeeklyVelocity,
  calculateBranchHotspots,
  generateSalesCurvePaths,
} from "../src/app/(dashboard)/brand/brand-helpers.ts";

test("calculateWeeklyVelocity safely handles empty sales stream", () => {
  const buckets = calculateWeeklyVelocity([]);
  assert.equal(buckets.length, 5);
  assert.equal(buckets[0].label, "W1");
  assert.equal(buckets[4].label, "W5");
  assert.equal(buckets[0].amountETB, 0);
  assert.equal(buckets[4].amountETB, 0);
  assert.equal(buckets[4].isPeak, true);
});

test("calculateWeeklyVelocity aggregates sales into 7-day chronological buckets", () => {
  const now = new Date("2026-11-04T12:00:00Z");
  const sales = [
    // Current week (W5: past 7 days)
    { amountETB: 1000, createdAt: new Date("2026-11-02T10:00:00Z") },
    { amountETB: 2000, createdAt: new Date("2026-11-01T10:00:00Z") },
    // Previous week (W4: 8-14 days ago)
    { amountETB: 500, createdAt: new Date("2026-10-25T10:00:00Z") },
    // 3 weeks ago (W3: 15-21 days ago)
    { amountETB: 1500, createdAt: new Date("2026-10-18T10:00:00Z") },
  ];

  const buckets = calculateWeeklyVelocity(sales, now);
  assert.equal(buckets.length, 5);

  // W5 should have 1000 + 2000 = 3000 (peak)
  assert.equal(buckets[4].amountETB, 3000);
  assert.equal(buckets[4].count, 2);
  assert.equal(buckets[4].isPeak, true);
  assert.equal(buckets[4].percentage, 100);

  // W4 should have 500
  assert.equal(buckets[3].amountETB, 500);
  assert.equal(buckets[3].count, 1);
  assert.equal(buckets[3].isPeak, false);

  // W3 should have 1500
  assert.equal(buckets[2].amountETB, 1500);
  assert.equal(buckets[2].count, 1);
});

test("calculateBranchHotspots returns empty array — no structured branch/channel data stored", () => {
  const sales = [
    { amountETB: 1000, notes: "Piassa store POS" },
    { amountETB: 3000, notes: "Telegram bot checkout" },
    { amountETB: 500, notes: "Phone order" },
  ];

  const hotspots = calculateBranchHotspots(sales);
  assert.equal(hotspots.length, 0, "No structured branch/channel attribution inferred from free-text notes");
});

test("calculateBranchHotspots contains no hardcoded Bole or Piassa branch names", () => {
  const hotspots = calculateBranchHotspots([
    { amountETB: 1000, notes: "Piassa store POS" },
  ]);
  const names = hotspots.map((h) => h.name);
  assert.ok(!names.includes("Bole Flagship (Medhanialem)"), "No hardcoded Bole Flagship fallback");
  assert.ok(!names.includes("Piassa Roastery Hub"), "No hardcoded Piassa Roastery Hub fallback");
  assert.equal(names.length, 0, "No branch names at all when structured data unavailable");
});

test("calculateBranchHotspots contains no hardcoded 58% or 28% geographic shares", () => {
  const hotspots = calculateBranchHotspots([
    { amountETB: 1000, notes: "Piassa store POS" },
  ]);
  const shares = hotspots.map((h) => h.sharePercent);
  assert.ok(!shares.includes(58), "No hardcoded 58% share");
  assert.ok(!shares.includes(28), "No hardcoded 28% share");
  assert.equal(shares.length, 0, "No shares at all when structured data unavailable");
});

test("calculateBranchHotspots returns empty array when no sales have identifiable branches", () => {
  const hotspots = calculateBranchHotspots([
    { amountETB: 1000, notes: "Walk-in customer" },
    { amountETB: 500, notes: null },
  ]);
  assert.equal(hotspots.length, 0);
});

test("calculateBranchHotspots handles empty sales stream", () => {
  const hotspots = calculateBranchHotspots([]);
  assert.equal(hotspots.length, 0);
});

test("generateSalesCurvePaths produces valid SVG coordinates", () => {
  const sales = [
    { amountETB: 500, createdAt: "2026-10-01T10:00:00Z" },
    { amountETB: 1500, createdAt: "2026-10-15T10:00:00Z" },
    { amountETB: 2000, createdAt: "2026-10-25T10:00:00Z" },
  ];

  const res = generateSalesCurvePaths(sales, 540);
  assert.ok(res.salesStrokePath.startsWith("M"));
  assert.ok(res.salesStrokePath.includes("C"));
  assert.ok(res.salesAreaPath.includes("Z"));
  assert.equal(res.maxETB, 4000);
  assert.ok(res.peakPoint.x <= 540);
  assert.ok(res.peakPoint.y <= 160);
});
