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

test("calculateBranchHotspots derives percentage shares from sales notes only", () => {
  const sales = [
    { amountETB: 1000, notes: "Piassa store POS" },
    { amountETB: 3000, notes: "Telegram bot checkout" },
    { amountETB: 500, notes: "Phone order" },
  ];

  const hotspots = calculateBranchHotspots(sales);
  assert.ok(hotspots.length >= 1);

  const telegramHotspot = hotspots.find((h) => h.name === "Telegram Channel");
  const piassaHotspot = hotspots.find((h) => h.name === "Piassa Store");
  const phoneHotspot = hotspots.find((h) => h.name === "Phone Orders");

  assert.ok(telegramHotspot);
  assert.ok(piassaHotspot);
  assert.ok(phoneHotspot);
  assert.equal(telegramHotspot.sharePercent, 67); // 3000 / 4500 ≈ 67%
  assert.equal(piassaHotspot.sharePercent, 22); // 1000 / 4500 ≈ 22%
  assert.equal(phoneHotspot.sharePercent, 11); // 500 / 4500 ≈ 11%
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
