import { NextRequest, NextResponse } from "next/server";

interface SimpleSession {
  userId: string;
  role: "OWNER" | "STAFF" | "CREATOR" | "ADMIN";
  brandId?: string | null;
  exp: number;
}

const SESSION_COOKIE_NAME = "ethiolink_session";

/**
 * Verifies a session token's HMAC signature and validates the payload.
 * This is the core verification boundary used by middleware.
 * Exported for testing the actual middleware verification logic.
 */
export async function verifySessionSignature(token: string): Promise<SimpleSession | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [header, body, signature] = parts;

    // Get the auth secret - in middleware we need to read from env
    const secret = process.env.AUTH_SECRET;
    if (!secret) {
      // In production, this should never happen (config.ts throws)
      // In development, we allow the dev fallback but still verify
      if (process.env.NODE_ENV === "production") {
        return null;
      }
    }

    // Verify HMAC signature using Web Crypto API (edge-compatible)
    const encoder = new TextEncoder();
    const keyData = encoder.encode(secret || "ethiolink-dev-auth-secret-not-for-production-use");
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      keyData,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const data = encoder.encode(`${header}.${body}`);
    const sigBuffer = base64UrlToBuffer(signature);

    const isValid = await crypto.subtle.verify(
      "HMAC",
      cryptoKey,
      sigBuffer,
      data
    );

    if (!isValid) return null;

    // Decode and validate payload
    const jsonPayload = base64UrlDecode(body);
    const payload = JSON.parse(jsonPayload) as SimpleSession;

    if (Date.now() > payload.exp) {
      return null; // Expired token
    }

    return payload;
  } catch {
    return null;
  }
}

function base64UrlToBuffer(base64url: string): ArrayBuffer {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const pad = base64.length % 4 === 0 ? "" : "=".repeat(4 - (base64.length % 4));
  const binary = atob(base64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function base64UrlDecode(base64url: string): string {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const pad = base64.length % 4 === 0 ? "" : "=".repeat(4 - (base64.length % 4));
  return decodeURIComponent(
    atob(base64 + pad)
      .split("")
      .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
      .join("")
  );
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Protect brand, admin, and creator routes
  if (
    pathname.startsWith("/brand") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/creator")
  ) {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const session = token ? await verifySessionSignature(token) : null;

    if (!session) {
      const loginUrl = new URL("/login", req.url);
      loginUrl.searchParams.set("from", pathname);
      return NextResponse.redirect(loginUrl);
    }

    // Role-based restrictions for Staff
    if (session.role === "STAFF") {
      // Staff are only permitted to access /brand/sales (in-store sales logging)
      if (!pathname.startsWith("/brand/sales")) {
        return NextResponse.redirect(new URL("/brand/sales", req.url));
      }
    }

    // Role-based restrictions for Creators
    if (session.role === "CREATOR") {
      if (!pathname.startsWith("/creator")) {
        return NextResponse.redirect(new URL("/creator", req.url));
      }
    }

    // Role-based restrictions for Brand Owners visiting creator routes
    if (session.role === "OWNER" && pathname.startsWith("/creator")) {
      return NextResponse.redirect(new URL("/brand", req.url));
    }

    // Admin-only route guard
    if (pathname.startsWith("/admin") && session.role !== "ADMIN") {
      return NextResponse.redirect(new URL("/brand", req.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/brand/:path*", "/admin/:path*", "/creator/:path*"],
};
