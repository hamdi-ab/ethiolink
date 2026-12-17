import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// ---------------------------------------------------------------------------
// Terminology guardrails for Package A: Truthful Terminology and Reporting.
//
// These scans enforce that no product-facing copy in src/ implies that
// merchant-recorded sales, conversions, or revenue are independently verified
// by EthioLink, or that POS/payment integration exists where it does not.
//
// Banned phrases are marketing/verification claims that must not appear in
// product-facing UI, report copy, or documentation within src/.
//
// Narrowly scoped legitimate "verified" usages are documented below the test
// definitions as intentional exceptions (for transparency only); they are not
// used to bypass banned-phrase checks on any line.
// ---------------------------------------------------------------------------
const BANNED_PHRASES = [
  "Verified Sales",
  "Verified Conversions",
  "Total Verified Conversions",
  "verified POS redemptions",
  "Merchant-verified",
  "POS Gateway Verified",
  "Verified Attribution Guarantee",
  "98% Verified",
  "Verified at Cashier",
];

// Detect banned phrases on a single line. Returns the list of banned phrases
// found. No line-level allowlist bypass: any banned phrase on a line is a
// violation regardless of other text on the same line.
function findViolationsOnLine(line) {
  const violations = [];
  for (const phrase of BANNED_PHRASES) {
    if (line.includes(phrase)) {
      violations.push(phrase);
    }
  }
  return violations;
}

const SRC_DIR = path.join(process.cwd(), "src");

function walkDir(dir) {
  const results = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkDir(fullPath));
    } else if (entry.isFile() && /\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

test(
  "terminology guardrails: no banned product-facing verification claims in src/",
  () => {
    const files = walkDir(SRC_DIR);
    const violations = [];

    for (const file of files) {
      const relativePath = path.relative(process.cwd(), file);
      const content = fs.readFileSync(file, "utf8");
      const lines = content.split("\n");

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const lineNum = i + 1;

        for (const phrase of findViolationsOnLine(line)) {
          violations.push(
            `${relativePath}:${lineNum}: contains banned phrase "${phrase}"`
          );
        }
      }
    }

    assert.equal(
      violations.length,
      0,
      `Banned terminology found in src/\n${violations.join("\n")}`
    );
  }
);

test(
  "terminology guardrails: legitimate promo-code validation wording remains allowed",
  () => {
    const legitimateLines = [
      'toast.success(`Promo code ${customPromoCode} verified!`);',
      '<span>Verified</span>',
      'CODE VERIFIED: Summer Campaign',
      'Promo code ETHIO20 verified!',
    ];

    for (const line of legitimateLines) {
      const violations = findViolationsOnLine(line);
      assert.equal(
        violations.length,
        0,
        `Legitimate promo-code line should not be flagged: "${line}"`
      );
    }
  }
);

test(
  "terminology guardrails: promo-code wording does not exempt banned sales-verification claims",
  () => {
    // A line containing both legitimate promo-code wording and a prohibited
    // sales-verification claim must still be flagged for the banned phrase.
    const taintedLine = 'Verified Sales: Promo code ETHIO20 verified!';
    const violations = findViolationsOnLine(taintedLine);

    assert.ok(
      violations.includes("Verified Sales"),
      `Tainted line should be flagged for "Verified Sales", got: ${JSON.stringify(violations)}`
    );
  }
);

test(
  "terminology guardrails: legitimate technical verified uses remain intact in src/",
  () => {
    // These are representative legitimate uses that exist in src/ and must
    // not be affected by the banned-phrase scan. Checked by inclusion.
    const expectedLegitimate = [
      "SHA-256 backup integrity verified",
      "cryptographically verified",
      "not independently verified",
      "Verified",
      "Verification Hold",
      "verified!",
      "CODE VERIFIED",
    ];

    const files = walkDir(SRC_DIR);
    let allContent = "";
    for (const file of files) {
      allContent += fs.readFileSync(file, "utf8") + "\n";
    }

    for (const snippet of expectedLegitimate) {
      assert.ok(
        allContent.includes(snippet),
        `Legitimate technical use missing from src/: "${snippet}"`
      );
    }
  }
);

// Intentional exceptions: legitimate "verified" usages in src/ that are
// NOT covered by the allowlist above because they do not contain any
// allowlisted substring. These are documented here for transparency and
// must be reviewed before any new "verified" copy is added.
//
// - src/app/(dashboard)/admin/AdminDashboardView.tsx:3286
//     "(Verified 14s ago)"  — timestamp freshness, not sales verification
// - src/app/privacy/page.tsx:162
//     "cryptographically verified using SHA-256 integrity checksums" — covered by allowlist
// - src/app/(dashboard)/brand/BrandPrivacyAuditView.tsx:209
//     "cryptographically verified using SHA-256 integrity checksums" — covered by allowlist
// - src/app/(dashboard)/brand/BrandPrivacyAuditView.tsx:213
//     "SHA-256 Manifest Verification &bull; Automated Cold Storage Snapshots" — covered by allowlist
// - src/app/(dashboard)/brand/sales/SalesTerminal.tsx:696
//     `Promo code ${customPromoCode} verified!` — covered by "verified!" allowlist
// - src/app/(dashboard)/brand/sales/SalesTerminal.tsx:702
//     <span>Verified</span> — promo-code validation button, not a sales claim
// - src/app/api/events/route.ts:117
//     "Record verified event in database" — technical event recording
// - src/app/(auth)/login/page.tsx:340
//     "99.98% successful verification" — auth magic-link success rate
// - src/app/(dashboard)/creator/CreatorView.tsx:62,231
//     "Verification Hold" — payout status label, covered by allowlist
// - src/lib/translations.ts:39-40
//     "verifiedGuarantee: string" — TypeScript interface field name
