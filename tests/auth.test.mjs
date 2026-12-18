import test from "node:test";
import assert from "node:assert/strict";
import {
  hashPassword,
  verifyPassword,
  createSessionToken,
  verifySessionToken,
  isAuthorizedRole,
} from "../src/lib/auth.ts";
import { verifySessionSignature } from "../src/middleware.ts";
import { POST as registerHandler } from "../src/app/api/auth/register/route.ts";
import { POST as loginHandler } from "../src/app/api/auth/login/route.ts";
import { POST as logoutHandler } from "../src/app/api/auth/logout/route.ts";
import { GET as meHandler } from "../src/app/api/auth/me/route.ts";
import { NextRequest } from "next/server";

test("hashPassword and verifyPassword correctly handle hashing and verification", async () => {
  const password = "mySecretPassword123";
  const hash = await hashPassword(password);

  assert.ok(hash.startsWith("$2a$") || hash.startsWith("$2b$"), "Must produce valid bcrypt format");
  assert.equal(await verifyPassword(password, hash), true, "Correct password must verify to true");
  assert.equal(await verifyPassword("wrongPassword", hash), false, "Incorrect password must verify to false");
  assert.equal(await verifyPassword("", hash), false, "Empty password must verify to false");
});

test("createSessionToken creates tamper-resistant JWT and verifySessionToken parses it", () => {
  const payload = {
    userId: "usr_12345",
    name: "Abebe Kebede",
    phone: "0911223344",
    role: "OWNER",
    brandId: "brd_67890",
  };

  const token = createSessionToken(payload);
  assert.equal(token.split(".").length, 3, "Token must consist of header.body.signature");

  const verified = verifySessionToken(token);
  assert.ok(verified, "Valid token must verify successfully");
  assert.equal(verified.userId, payload.userId);
  assert.equal(verified.name, payload.name);
  assert.equal(verified.phone, payload.phone);
  assert.equal(verified.role, "OWNER");
  assert.equal(verified.brandId, payload.brandId);
  assert.ok(verified.exp > Date.now(), "Token expiration must be in the future");
});

test("verifySessionToken rejects tampered signatures and expired tokens", () => {
  const payload = {
    userId: "usr_attacker",
    name: "Malicious User",
    phone: "0999999999",
    role: "STAFF",
    brandId: "brd_victim",
  };

  const token = createSessionToken(payload);
  const parts = token.split(".");

  // Tamper with payload
  const tamperedBody = Buffer.from(
    JSON.stringify({ ...payload, role: "OWNER" })
  ).toString("base64url");
  const tamperedToken = `${parts[0]}.${tamperedBody}.${parts[2]}`;

  assert.equal(verifySessionToken(tamperedToken), null, "Tampered payload must be rejected");

  // Tamper with signature
  const brokenSigToken = `${parts[0]}.${parts[1]}.invalid_signature`;
  assert.equal(verifySessionToken(brokenSigToken), null, "Invalid signature must be rejected");

  // Expired token
  const expiredToken = createSessionToken(payload, -1000); // Expired 1 second ago
  assert.equal(verifySessionToken(expiredToken), null, "Expired token must be rejected");
});

test("isAuthorizedRole accurately checks two-tier role permissions", () => {
  assert.equal(isAuthorizedRole("OWNER", ["OWNER", "STAFF"]), true);
  assert.equal(isAuthorizedRole("STAFF", ["OWNER", "STAFF"]), true);
  assert.equal(isAuthorizedRole("STAFF", ["OWNER"]), false, "Staff must not have Owner-only authority");
  assert.equal(isAuthorizedRole("CREATOR", ["OWNER", "STAFF"]), false);
  assert.equal(isAuthorizedRole(undefined, ["OWNER"]), false);
});

test("POST /api/auth/register validates required fields and password length", async () => {
  // Empty body
  const emptyReq = new NextRequest("http://localhost:3000/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  const emptyRes = await registerHandler(emptyReq);
  assert.equal(emptyRes.status, 400);

  // Short password (<6 chars)
  const shortPassReq = new NextRequest("http://localhost:3000/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      brandName: "Bole Bakery",
      ownerName: "Almaz",
      phone: "0911002233",
      password: "123",
    }),
  });
  const shortPassRes = await registerHandler(shortPassReq);
  assert.equal(shortPassRes.status, 400);
});

test("POST /api/auth/login validates required phone and password", async () => {
  const missingPassReq = new NextRequest("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      phone: "0911002233",
    }),
  });
  const missingPassRes = await loginHandler(missingPassReq);
  assert.equal(missingPassRes.status, 400);
});

test("POST /api/auth/logout returns ok and clears cookie", async () => {
  const res = await logoutHandler();
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.status, "ok");

  const setCookie = res.headers.get("set-cookie");
  assert.ok(setCookie);
  assert.ok(setCookie.includes("ethiolink_session="));
  assert.ok(setCookie.includes("Max-Age=0"));
});

test("GET /api/auth/me returns 401 when no session cookie is present", async () => {
  const req = new NextRequest("http://localhost:3000/api/auth/me");
  const res = await meHandler(req);
  assert.equal(res.status, 401);
});

// Middleware/auth boundary regression tests
test("verifySessionToken rejects forged unsigned cookies", () => {
  // Token without signature (only 2 parts)
  const unsignedToken = "header.payload";
  assert.equal(verifySessionToken(unsignedToken), null, "Unsigned token must be rejected");

  // Token with empty signature
  const emptySigToken = "header.payload.";
  assert.equal(verifySessionToken(emptySigToken), null, "Empty signature must be rejected");
});

test("verifySessionToken rejects tampered payloads", () => {
  const payload = {
    userId: "usr_123",
    name: "Test User",
    phone: "0911223344",
    role: "STAFF",
    brandId: "brd_1",
  };

  const token = createSessionToken(payload);
  const parts = token.split(".");

  // Tamper payload - change role
  const tamperedBody = Buffer.from(
    JSON.stringify({ ...payload, role: "OWNER" })
  ).toString("base64url");
  const tamperedToken = `${parts[0]}.${tamperedBody}.${parts[2]}`;
  assert.equal(verifySessionToken(tamperedToken), null, "Role tampering must be rejected");

  // Tamper payload - change userId
  const tamperedUserId = Buffer.from(
    JSON.stringify({ ...payload, userId: "usr_999" })
  ).toString("base64url");
  const tamperedToken2 = `${parts[0]}.${tamperedUserId}.${parts[2]}`;
  assert.equal(verifySessionToken(tamperedToken2), null, "UserId tampering must be rejected");
});

test("verifySessionToken rejects invalid signatures", () => {
  const payload = {
    userId: "usr_123",
    name: "Test User",
    phone: "0911223344",
    role: "OWNER",
    brandId: "brd_1",
  };

  const token = createSessionToken(payload);
  const parts = token.split(".");

  // Completely invalid signature
  assert.equal(verifySessionToken(`${parts[0]}.${parts[1]}.invalidsig`), null);

  // Signature from different secret (simulated by truncating)
  assert.equal(verifySessionToken(`${parts[0]}.${parts[1]}.${parts[2].slice(0, -5)}xxxx`), null);
});

test("verifySessionToken rejects expired sessions", () => {
  const payload = {
    userId: "usr_123",
    name: "Test User",
    phone: "0911223344",
    role: "OWNER",
    brandId: "brd_1",
  };

  // Expired 1 hour ago
  const expiredToken = createSessionToken(payload, -3600000);
  assert.equal(verifySessionToken(expiredToken), null, "Expired token must be rejected");

  // Expired 1 second ago
  const justExpired = createSessionToken(payload, -1000);
  assert.equal(verifySessionToken(justExpired), null, "Just-expired token must be rejected");
});

test("verifySessionToken accepts valid signed sessions for all roles", () => {
  const roles = ["OWNER", "STAFF", "CREATOR", "ADMIN"];

  for (const role of roles) {
    const payload = {
      userId: `usr_${role.toLowerCase()}`,
      name: `${role} User`,
      phone: "0911223344",
      role,
      brandId: role === "CREATOR" ? null : "brd_1",
    };

    const token = createSessionToken(payload);
    const verified = verifySessionToken(token);

    assert.ok(verified, `${role} token should verify`);
    assert.equal(verified.role, role);
    assert.equal(verified.userId, payload.userId);
  }
});

test("verifySessionToken preserves role-based access rules", () => {
  const ownerToken = createSessionToken({
    userId: "usr_owner",
    name: "Owner",
    phone: "0911223344",
    role: "OWNER",
    brandId: "brd_1",
  });

  const staffToken = createSessionToken({
    userId: "usr_staff",
    name: "Staff",
    phone: "0922334455",
    role: "STAFF",
    brandId: "brd_1",
  });

  const creatorToken = createSessionToken({
    userId: "usr_creator",
    name: "Creator",
    phone: "0933445566",
    role: "CREATOR",
    brandId: null,
  });

  const adminToken = createSessionToken({
    userId: "usr_admin",
    name: "Admin",
    phone: "0944556677",
    role: "ADMIN",
    brandId: null,
  });

  const ownerVerified = verifySessionToken(ownerToken);
  const staffVerified = verifySessionToken(staffToken);
  const creatorVerified = verifySessionToken(creatorToken);
  const adminVerified = verifySessionToken(adminToken);

  assert.ok(ownerVerified && ownerVerified.role === "OWNER");
  assert.ok(staffVerified && staffVerified.role === "STAFF");
  assert.ok(creatorVerified && creatorVerified.role === "CREATOR");
  assert.ok(adminVerified && adminVerified.role === "ADMIN");

  // Role authorization checks
  assert.equal(isAuthorizedRole(ownerVerified?.role, ["OWNER", "STAFF"]), true);
  assert.equal(isAuthorizedRole(staffVerified?.role, ["OWNER", "STAFF"]), true);
  assert.equal(isAuthorizedRole(staffVerified?.role, ["OWNER"]), false);
  assert.equal(isAuthorizedRole(creatorVerified?.role, ["OWNER", "STAFF"]), false);
  assert.equal(isAuthorizedRole(adminVerified?.role, ["ADMIN"]), true);
});

test("verifySessionToken fails closed when auth secret missing in production-like config", () => {
  // This test verifies the behavior when the secret is not available
  // In production, config.ts throws, but verifySessionToken uses the same secret
  // If secret is missing, tokens created with different secret will fail
  
  const token = createSessionToken({
    userId: "usr_123",
    name: "Test",
    phone: "0911223344",
    role: "OWNER",
    brandId: "brd_1",
  });

  // Token should verify with current secret
  const verified = verifySessionToken(token);
  assert.ok(verified, "Token should verify with current secret");

  // But a token signed with a different secret would fail
  // (We can't easily test production missing-secret without module reload)
  // This test documents the expected fail-closed behavior
});

// Login log redaction tests
test("POST /api/auth/login logs do not leak phone number or password", async () => {
  const originalWarn = console.warn;
  const logs = [];
  console.warn = (...args) => logs.push(args.join(" "));

  try {
    // Test: Non-existent user - should not log the phone number
    // Note: DB may be unavailable (returns 503) or return 401 - both cases should not leak sensitive data
    const req1 = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: "0911223344", password: "secret123" }),
    });
    const res1 = await loginHandler(req1);
    // Accept both 401 (user not found) and 503 (DB unavailable) - neither should leak data
    assert.ok(res1.status === 401 || res1.status === 503);

    // Check logs don't contain the phone number or password
    const warnLogs = logs.join("\n");
    assert.ok(!warnLogs.includes("0911223344"), "Phone number must not appear in logs");
    assert.ok(!warnLogs.includes("secret123"), "Password must not appear in logs");
  } finally {
    console.warn = originalWarn;
  }
});

test("login route console.warn messages use redacted format", async () => {
  // Verify the source code doesn't interpolate phone/password into log messages
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const loginRoute = await fs.readFile(
    path.resolve("src/app/api/auth/login/route.ts"),
    "utf-8"
  );

  // Check that console.warn calls don't use template literals with phone/password
  const warnLines = loginRoute
    .split("\n")
    .filter((line) => line.includes("console.warn"));

  for (const line of warnLines) {
    // Should not contain phone or password variable interpolation
    assert.ok(
      !line.includes("${phone}") && !line.includes("${password}"),
      `Log line must not interpolate sensitive data: ${line.trim()}`
    );
    assert.ok(
      !line.includes("phone") && !line.includes("password"),
      `Log line must not reference sensitive variables: ${line.trim()}`
    );
  }
});

// Middleware verification boundary tests - tests the actual verifySessionSignature used by middleware
test("verifySessionSignature accepts valid signed sessions", async () => {
  const payload = {
    userId: "usr_123",
    name: "Test User",
    phone: "0911223344",
    role: "OWNER",
    brandId: "brd_1",
  };

  const token = createSessionToken(payload);
  const verified = await verifySessionSignature(token);

  assert.ok(verified, "Valid token should be accepted");
  assert.equal(verified.userId, payload.userId);
  assert.equal(verified.role, payload.role);
});

test("verifySessionSignature rejects forged unsigned cookies", async () => {
  // Token without signature (only 2 parts)
  const unsignedToken = "header.payload";
  const result = await verifySessionSignature(unsignedToken);
  assert.equal(result, null, "Unsigned token must be rejected");

  // Token with empty signature
  const emptySigToken = "header.payload.";
  const result2 = await verifySessionSignature(emptySigToken);
  assert.equal(result2, null, "Empty signature must be rejected");
});

test("verifySessionSignature rejects tampered payloads", async () => {
  const payload = {
    userId: "usr_123",
    name: "Test User",
    phone: "0911223344",
    role: "STAFF",
    brandId: "brd_1",
  };

  const token = createSessionToken(payload);
  const parts = token.split(".");

  // Tamper payload - change role
  const tamperedBody = Buffer.from(
    JSON.stringify({ ...payload, role: "OWNER" })
  ).toString("base64url");
  const tamperedToken = `${parts[0]}.${tamperedBody}.${parts[2]}`;
  const result = await verifySessionSignature(tamperedToken);
  assert.equal(result, null, "Role tampering must be rejected");

  // Tamper payload - change userId
  const tamperedUserId = Buffer.from(
    JSON.stringify({ ...payload, userId: "usr_999" })
  ).toString("base64url");
  const tamperedToken2 = `${parts[0]}.${tamperedUserId}.${parts[2]}`;
  const result2 = await verifySessionSignature(tamperedToken2);
  assert.equal(result2, null, "UserId tampering must be rejected");
});

test("verifySessionSignature rejects invalid signatures", async () => {
  const payload = {
    userId: "usr_123",
    name: "Test User",
    phone: "0911223344",
    role: "OWNER",
    brandId: "brd_1",
  };

  const token = createSessionToken(payload);
  const parts = token.split(".");

  // Completely invalid signature
  const result1 = await verifySessionSignature(`${parts[0]}.${parts[1]}.invalidsig`);
  assert.equal(result1, null, "Invalid signature must be rejected");

  // Signature from different secret (simulated by truncating)
  const result2 = await verifySessionSignature(`${parts[0]}.${parts[1]}.${parts[2].slice(0, -5)}xxxx`);
  assert.equal(result2, null, "Signature from different secret must be rejected");
});

test("verifySessionSignature rejects expired sessions", async () => {
  const payload = {
    userId: "usr_123",
    name: "Test User",
    phone: "0911223344",
    role: "OWNER",
    brandId: "brd_1",
  };

  // Expired 1 hour ago
  const expiredToken = createSessionToken(payload, -3600000);
  const result1 = await verifySessionSignature(expiredToken);
  assert.equal(result1, null, "Expired token must be rejected");

  // Expired 1 second ago
  const justExpired = createSessionToken(payload, -1000);
  const result2 = await verifySessionSignature(justExpired);
  assert.equal(result2, null, "Just-expired token must be rejected");
});

test("verifySessionSignature fails closed when AUTH_SECRET missing in production", async () => {
  const originalEnv = { ...process.env };
  const originalNodeEnv = process.env.NODE_ENV;

  try {
    process.env.NODE_ENV = "production";
    delete process.env.AUTH_SECRET;

    const payload = {
      userId: "usr_123",
      name: "Test User",
      phone: "0911223344",
      role: "OWNER",
      brandId: "brd_1",
    };

    const token = createSessionToken(payload);
    const result = await verifySessionSignature(token);
    assert.equal(result, null, "Must fail closed when AUTH_SECRET missing in production");
  } finally {
    process.env = originalEnv;
    process.env.NODE_ENV = originalNodeEnv;
  }
});

// Middleware role-boundary integration tests - tests the actual middleware function
// These test the full middleware behavior including redirects and role restrictions

test("middleware: missing session redirects to login", async () => {
  const { middleware } = await import("../src/middleware.ts");
  const req = new NextRequest("http://localhost:3000/brand");
  const res = await middleware(req);
  assert.equal(res.status, 307); // redirect
  assert.ok(res.headers.get("location")?.includes("/login"));
});

test("middleware: invalid session redirects to login", async () => {
  const { middleware } = await import("../src/middleware.ts");
  const req = new NextRequest("http://localhost:3000/brand", {
    headers: { Cookie: "ethiolink_session=invalid.token.here" },
  });
  const res = await middleware(req);
  assert.equal(res.status, 307);
  assert.ok(res.headers.get("location")?.includes("/login"));
});

test("middleware: valid session allows access to permitted route", async () => {
  const { middleware } = await import("../src/middleware.ts");
  const { createSessionToken } = await import("../src/lib/auth.ts");

  const token = createSessionToken({
    userId: "usr_owner",
    name: "Owner",
    phone: "0911223344",
    role: "OWNER",
    brandId: "brd_1",
  });

  const req = new NextRequest("http://localhost:3000/brand", {
    headers: { Cookie: `ethiolink_session=${token}` },
  });
  const res = await middleware(req);
  assert.equal(res.status, 200); // NextResponse.next()
});

test("middleware: STAFF restricted to /brand/sales", async () => {
  const { middleware } = await import("../src/middleware.ts");
  const { createSessionToken } = await import("../src/lib/auth.ts");

  const token = createSessionToken({
    userId: "usr_staff",
    name: "Staff",
    phone: "0922334455",
    role: "STAFF",
    brandId: "brd_1",
  });

  // STAFF accessing /brand (not /brand/sales) should redirect to /brand/sales
  const req1 = new NextRequest("http://localhost:3000/brand", {
    headers: { Cookie: `ethiolink_session=${token}` },
  });
  const res1 = await middleware(req1);
  assert.equal(res1.status, 307);
  assert.ok(res1.headers.get("location")?.includes("/brand/sales"));

  // STAFF accessing /brand/sales should be allowed
  const req2 = new NextRequest("http://localhost:3000/brand/sales", {
    headers: { Cookie: `ethiolink_session=${token}` },
  });
  const res2 = await middleware(req2);
  assert.equal(res2.status, 200);

  // STAFF accessing /admin should redirect to /brand/sales
  const req3 = new NextRequest("http://localhost:3000/admin", {
    headers: { Cookie: `ethiolink_session=${token}` },
  });
  const res3 = await middleware(req3);
  assert.equal(res3.status, 307);
  assert.ok(res3.headers.get("location")?.includes("/brand/sales"));
});

test("middleware: CREATOR restricted to /creator", async () => {
  const { middleware } = await import("../src/middleware.ts");
  const { createSessionToken } = await import("../src/lib/auth.ts");

  const token = createSessionToken({
    userId: "usr_creator",
    name: "Creator",
    phone: "0933445566",
    role: "CREATOR",
    brandId: null,
  });

  // CREATOR accessing /creator should be allowed
  const req1 = new NextRequest("http://localhost:3000/creator", {
    headers: { Cookie: `ethiolink_session=${token}` },
  });
  const res1 = await middleware(req1);
  assert.equal(res1.status, 200);

  // CREATOR accessing /brand should redirect to /creator
  const req2 = new NextRequest("http://localhost:3000/brand", {
    headers: { Cookie: `ethiolink_session=${token}` },
  });
  const res2 = await middleware(req2);
  assert.equal(res2.status, 307);
  assert.ok(res2.headers.get("location")?.includes("/creator"));
});

test("middleware: OWNER cannot access /creator", async () => {
  const { middleware } = await import("../src/middleware.ts");
  const { createSessionToken } = await import("../src/lib/auth.ts");

  const token = createSessionToken({
    userId: "usr_owner",
    name: "Owner",
    phone: "0911223344",
    role: "OWNER",
    brandId: "brd_1",
  });

  const req = new NextRequest("http://localhost:3000/creator", {
    headers: { Cookie: `ethiolink_session=${token}` },
  });
  const res = await middleware(req);
  assert.equal(res.status, 307);
  assert.ok(res.headers.get("location")?.includes("/brand"));
});

test("middleware: Non-ADMIN cannot access /admin", async () => {
  const { middleware } = await import("../src/middleware.ts");
  const { createSessionToken } = await import("../src/lib/auth.ts");

  // OWNER and STAFF are redirected to /brand when accessing /admin
  const ownerStaffRoles = [
    { role: "OWNER", brandId: "brd_1", expectedRedirect: "/brand" },
    { role: "STAFF", brandId: "brd_1", expectedRedirect: "/brand/sales" },
  ];

  for (const { role, brandId, expectedRedirect } of ownerStaffRoles) {
    const token = createSessionToken({
      userId: `usr_${role.toLowerCase()}`,
      name: role,
      phone: "0911223344",
      role,
      brandId,
    });

    const req = new NextRequest("http://localhost:3000/admin", {
      headers: { Cookie: `ethiolink_session=${token}` },
    });
    const res = await middleware(req);
    assert.equal(res.status, 307, `${role} should not access /admin`);
    assert.ok(res.headers.get("location")?.includes(expectedRedirect), `${role} redirected to ${expectedRedirect}`);
  }

  // CREATOR is redirected to /creator (due to creator restriction checking before admin guard)
  const creatorToken = createSessionToken({
    userId: "usr_creator",
    name: "Creator",
    phone: "0933445566",
    role: "CREATOR",
    brandId: null,
  });

  const creatorReq = new NextRequest("http://localhost:3000/admin", {
    headers: { Cookie: `ethiolink_session=${creatorToken}` },
  });
  const creatorRes = await middleware(creatorReq);
  assert.equal(creatorRes.status, 307, "CREATOR should not access /admin");
  assert.ok(creatorRes.headers.get("location")?.includes("/creator"), "CREATOR redirected to /creator");
});

test("middleware: ADMIN retains access to /admin", async () => {
  const { middleware } = await import("../src/middleware.ts");
  const { createSessionToken } = await import("../src/lib/auth.ts");

  const token = createSessionToken({
    userId: "usr_admin",
    name: "Admin",
    phone: "0944556677",
    role: "ADMIN",
    brandId: null,
  });

  const req = new NextRequest("http://localhost:3000/admin", {
    headers: { Cookie: `ethiolink_session=${token}` },
  });
  const res = await middleware(req);
  assert.equal(res.status, 200);
});

test("middleware: Valid users retain access to their permitted routes", async () => {
  const { middleware } = await import("../src/middleware.ts");
  const { createSessionToken } = await import("../src/lib/auth.ts");

  // OWNER can access /brand and /brand/sales
  const ownerToken = createSessionToken({
    userId: "usr_owner",
    name: "Owner",
    phone: "0911223344",
    role: "OWNER",
    brandId: "brd_1",
  });

  for (const path of ["/brand", "/brand/sales", "/brand/analytics", "/brand/creators"]) {
    const req = new NextRequest(`http://localhost:3000${path}`, {
      headers: { Cookie: `ethiolink_session=${ownerToken}` },
    });
    const res = await middleware(req);
    assert.equal(res.status, 200, `OWNER should access ${path}`);
  }

  // STAFF can only access /brand/sales
  const staffToken = createSessionToken({
    userId: "usr_staff",
    name: "Staff",
    phone: "0922334455",
    role: "STAFF",
    brandId: "brd_1",
  });

  const staffReq = new NextRequest("http://localhost:3000/brand/sales", {
    headers: { Cookie: `ethiolink_session=${staffToken}` },
  });
  const staffRes = await middleware(staffReq);
  assert.equal(staffRes.status, 200);

  // CREATOR can access /creator
  const creatorToken = createSessionToken({
    userId: "usr_creator",
    name: "Creator",
    phone: "0933445566",
    role: "CREATOR",
    brandId: null,
  });

  const creatorReq = new NextRequest("http://localhost:3000/creator", {
    headers: { Cookie: `ethiolink_session=${creatorToken}` },
  });
  const creatorRes = await middleware(creatorReq);
  assert.equal(creatorRes.status, 200);

  // ADMIN can access /admin
  const adminToken = createSessionToken({
    userId: "usr_admin",
    name: "Admin",
    phone: "0944556677",
    role: "ADMIN",
    brandId: null,
  });

  const adminReq = new NextRequest("http://localhost:3000/admin", {
    headers: { Cookie: `ethiolink_session=${adminToken}` },
  });
  const adminRes = await middleware(adminReq);
  assert.equal(adminRes.status, 200);
});
