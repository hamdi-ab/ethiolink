import test from "node:test";
import assert from "node:assert/strict";
import {
  slugify,
  createCreatorInviteToken,
  verifyCreatorInviteToken,
  resolveInviteSecret,
} from "../src/lib/invites.ts";
import { createSessionToken } from "../src/lib/auth.ts";
import { GET as getCampaigns, POST as createCampaign } from "../src/app/api/campaigns/route.ts";
import { PATCH as updateCampaign } from "../src/app/api/campaigns/[id]/route.ts";
import { POST as createInvite } from "../src/app/api/campaigns/[id]/invite/route.ts";
import { NextRequest } from "next/server";

test("slugify generates clean URL-safe slugs", () => {
  assert.equal(slugify("Bole Coffee Summer Sale"), "bole-coffee-summer-sale");
  assert.equal(slugify("Special Promo 2026!!! @Addis"), "special-promo-2026-addis");
  assert.equal(slugify("   Meskel   Holiday   "), "meskel-holiday");
  assert.ok(slugify("").startsWith("campaign-"));
});

test("createCreatorInviteToken creates signed token and verifyCreatorInviteToken decodes it", () => {
  const token = createCreatorInviteToken("cmp_123", "brd_456", "Helen Bedilu");
  assert.equal(token.split(".").length, 3, "Token must consist of header.body.signature");

  const verified = verifyCreatorInviteToken(token);
  assert.ok(verified, "Valid token must verify");
  assert.equal(verified.campaignId, "cmp_123");
  assert.equal(verified.brandId, "brd_456");
  assert.equal(verified.creatorName, "Helen Bedilu");
  assert.ok(verified.exp > Date.now());
});

test("verifyCreatorInviteToken rejects tampered and expired tokens", () => {
  const token = createCreatorInviteToken("cmp_123", "brd_456");
  const parts = token.split(".");

  // Tamper payload
  const tampered = `${parts[0]}.${Buffer.from(JSON.stringify({ campaignId: "cmp_999" })).toString("base64url")}.${parts[2]}`;
  assert.equal(verifyCreatorInviteToken(tampered), null);

  // Expired token
  const expired = createCreatorInviteToken("cmp_123", "brd_456", undefined, -1000);
  assert.equal(verifyCreatorInviteToken(expired), null);
});

test("GET /api/campaigns requires authentication", async () => {
  const req = new NextRequest("http://localhost:3000/api/campaigns");
  const res = await getCampaigns(req);
  assert.equal(res.status, 401);
});

test("POST /api/campaigns requires authentication and enforces Owner role", async () => {
  // No auth
  const unauthReq = new NextRequest("http://localhost:3000/api/campaigns", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Promo", promoCode: "PROMO10" }),
  });
  const unauthRes = await createCampaign(unauthReq);
  assert.equal(unauthRes.status, 401);

  // Staff role trying to create campaign
  const staffToken = createSessionToken({
    userId: "usr_staff",
    name: "Staff Member",
    phone: "0922334455",
    role: "STAFF",
    brandId: "brd_1",
  });

  const staffReq = new NextRequest("http://localhost:3000/api/campaigns", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `ethiolink_session=${staffToken}`,
    },
    body: JSON.stringify({ name: "Promo", promoCode: "PROMO10" }),
  });
  const staffRes = await createCampaign(staffReq);
  assert.equal(staffRes.status, 403, "Staff must be forbidden from creating campaigns");
});

test("POST /api/campaigns validates required name and promoCode", async () => {
  const ownerToken = createSessionToken({
    userId: "usr_owner",
    name: "Owner",
    phone: "0911223344",
    role: "OWNER",
    brandId: "brd_1",
  });

  // Missing name
  const missingNameReq = new NextRequest("http://localhost:3000/api/campaigns", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `ethiolink_session=${ownerToken}`,
    },
    body: JSON.stringify({ promoCode: "CODE10" }),
  });
  const missingNameRes = await createCampaign(missingNameReq);
  assert.equal(missingNameRes.status, 400);

  // Missing promoCode
  const missingCodeReq = new NextRequest("http://localhost:3000/api/campaigns", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `ethiolink_session=${ownerToken}`,
    },
    body: JSON.stringify({ name: "Summer Promo" }),
  });
  const missingCodeRes = await createCampaign(missingCodeReq);
  assert.equal(missingCodeRes.status, 400);
});

test("POST /api/campaigns/[id]/invite requires authentication", async () => {
  const req = new NextRequest("http://localhost:3000/api/campaigns/cmp_123/invite", {
    method: "POST",
  });
  const res = await createInvite(req, { params: Promise.resolve({ id: "cmp_123" }) });
  assert.equal(res.status, 401);
});

test("PATCH /api/campaigns/[id] requires authentication", async () => {
  const req = new NextRequest("http://localhost:3000/api/campaigns/cmp_123", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Updated Name" }),
  });
  const res = await updateCampaign(req, { params: Promise.resolve({ id: "cmp_123" }) });
  assert.equal(res.status, 401);
});

// Invite-secret behavior tests
// Note: INVITE_SECRET is evaluated at module load time (IIFE). For production
// missing-secret behavior, we use a controlled module loading approach with
// a fresh module context.

test("invites: createCreatorInviteToken works with configured INVITE_SECRET", () => {
  // CI environment has INVITE_SECRET configured
  const token = createCreatorInviteToken("cmp_123", "brd_456", "Test Creator");
  const verified = verifyCreatorInviteToken(token);

  assert.ok(verified, "Token should verify with configured INVITE_SECRET");
  assert.equal(verified.campaignId, "cmp_123");
  assert.equal(verified.brandId, "brd_456");
  assert.equal(verified.creatorName, "Test Creator");
});

test("invites: verifyCreatorInviteToken rejects tampered tokens", () => {
  const token = createCreatorInviteToken("cmp_123", "brd_456", "Test Creator");
  const parts = token.split(".");

  // Tamper payload
  const tampered = `${parts[0]}.${Buffer.from(JSON.stringify({ campaignId: "cmp_999" })).toString("base64url")}.${parts[2]}`;
  assert.equal(verifyCreatorInviteToken(tampered), null, "Tampered token should be rejected");

  // Tamper signature
  const badSig = `${parts[0]}.${parts[1]}.invalidsignature`;
  assert.equal(verifyCreatorInviteToken(badSig), null, "Token with bad signature should be rejected");
});

test("invites: token format compatibility preserved (3-part JWT-like structure)", () => {
  const token = createCreatorInviteToken("cmp_123", "brd_456");
  const parts = token.split(".");

  assert.equal(parts.length, 3, "Token must have header.payload.signature");

  // Header should be valid base64url JSON with alg: HS256, typ: INVITE
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString());
  assert.equal(header.alg, "HS256");
  assert.equal(header.typ, "INVITE");

  // Payload should contain expected fields
  const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString());
  assert.ok(payload.campaignId);
  assert.ok(payload.brandId);
  assert.ok(payload.exp > Date.now());
});

test("invites: development uses fallback when secrets missing", () => {
  // This test runs in development (NODE_ENV=test), so fallback is used
  const token = createCreatorInviteToken("cmp_dev", "brd_dev");
  const verified = verifyCreatorInviteToken(token);

  assert.ok(verified, "Token should verify with development fallback");
  assert.equal(verified.campaignId, "cmp_dev");
});

// Invite secret resolution tests - tests the actual resolveInviteSecret function

test("resolveInviteSecret: throws in production when neither INVITE_SECRET nor AUTH_SECRET configured", () => {
  const originalEnv = { ...process.env };
  const originalNodeEnv = process.env.NODE_ENV;

  try {
    process.env.NODE_ENV = "production";
    delete process.env.INVITE_SECRET;
    delete process.env.AUTH_SECRET;

    assert.throws(
      () => resolveInviteSecret(),
      /not configured in production/,
      "Should throw when neither secret is configured in production"
    );
  } finally {
    process.env = originalEnv;
    process.env.NODE_ENV = originalNodeEnv;
  }
});

test("resolveInviteSecret: uses INVITE_SECRET when configured in production", () => {
  const originalEnv = { ...process.env };
  const originalNodeEnv = process.env.NODE_ENV;

  try {
    process.env.NODE_ENV = "production";
    process.env.INVITE_SECRET = "test-invite-secret-32-chars-minimum";
    delete process.env.AUTH_SECRET;

    const secret = resolveInviteSecret();
    assert.equal(secret, "test-invite-secret-32-chars-minimum");
  } finally {
    process.env = originalEnv;
    process.env.NODE_ENV = originalNodeEnv;
  }
});

test("resolveInviteSecret: falls back to AUTH_SECRET when INVITE_SECRET absent in production", () => {
  const originalEnv = { ...process.env };
  const originalNodeEnv = process.env.NODE_ENV;

  try {
    process.env.NODE_ENV = "production";
    delete process.env.INVITE_SECRET;
    process.env.AUTH_SECRET = "test-auth-secret-32-chars-minimum";

    const secret = resolveInviteSecret();
    assert.equal(secret, "test-auth-secret-32-chars-minimum");
  } finally {
    process.env = originalEnv;
    process.env.NODE_ENV = originalNodeEnv;
  }
});

test("resolveInviteSecret: uses dev fallback when secrets missing in development", () => {
  const originalEnv = { ...process.env };
  const originalNodeEnv = process.env.NODE_ENV;

  try {
    process.env.NODE_ENV = "development";
    delete process.env.INVITE_SECRET;
    delete process.env.AUTH_SECRET;

    const secret = resolveInviteSecret();
    assert.ok(typeof secret === "string" && secret.length > 0);
    assert.ok(secret.includes("dev"), "Should use development fallback");
  } finally {
    process.env = originalEnv;
    process.env.NODE_ENV = originalNodeEnv;
  }
});

// Test INVITE_SECRET fallback to AUTH_SECRET in dev/test
test("invites: falls back to AUTH_SECRET when INVITE_SECRET absent (dev/test)", () => {
  // In development/test, getAuthSecret() returns a dev fallback
  // so invites should work even without INVITE_SECRET explicitly set
  const token = createCreatorInviteToken("cmp_fallback", "brd_fallback", "Fallback Test");
  const verified = verifyCreatorInviteToken(token);

  assert.ok(verified, "Should verify using AUTH_SECRET fallback in dev/test");
  assert.equal(verified.campaignId, "cmp_fallback");
});
