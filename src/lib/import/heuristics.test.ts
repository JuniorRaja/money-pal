import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyHeuristics, extractMerchant, extractNote, normalizeNoteKey } from "./heuristics.ts";

describe("merchant extraction", () => {
  it("keeps the whole name out of a hyphenated UPI narration", () => {
    // Regression: `[^/-@]` is the range / → @, which excludes every digit, so
    // this used to be cut at the "3" of the handle and read "J Amaliya Cool Bar-q".
    assert.equal(
      extractMerchant("UPI-J AMALIYA COOL BAR-Q356602405@YBL-HDFC0000123-PAYMENT"),
      "J Amaliya Cool Bar",
    );
  });

  it("still reads the common rails", () => {
    assert.equal(extractMerchant("UPI-SWIGGY-SWIGGY@YBL-HDFC0001234-111111-PAYMENT"), "Swiggy");
    assert.equal(extractMerchant("UPI-AMAZON-amazonpay@apl-0000-333-SHOP"), "Amazon");
    assert.equal(
      extractMerchant("NEFT CR-SBIN0000123-ACME INDIA PVT LTD-SALARY AUG"),
      "Acme India Pvt Ltd",
    );
  });

  it("returns nothing for narration that is only rails and reference numbers", () => {
    // "P2p 622157719873#09" is not a merchant — saying nothing is more honest.
    assert.equal(extractMerchant("IMPS P2P 622157719873#09"), "");
  });

  it("drops a merchantless row to low confidence and shows the raw narration", () => {
    const result = applyHeuristics({ narration: "IMPS P2P 622157719873#09", type: "expense" });
    assert.equal(result.confidence, 0.2);
    assert.equal(result.payee, "IMPS P2P 622157719873#09");
    assert.equal(result.suggested_category_name, null);
  });

  it("keeps categorising when a keyword matches", () => {
    const result = applyHeuristics({
      narration: "UPI-SWIGGY-SWIGGY@YBL-HDFC0001234-111111-PAYMENT",
      type: "expense",
    });
    assert.equal(result.suggested_category_name, "Dining");
    assert.equal(result.payee, "Swiggy");
  });
});

describe("payment note extraction", () => {
  it("reads the note you typed off the end of the narration", () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ["IMPS-615466074286-BALASUBRAMANIAM-TMBL-XXXXXXXXXXX0859-CONSTRUCTION", "CONSTRUCTION"],
      ["IMPS-616232121393-KRISHNA KUMAR-SBIN-XXXXXXX1893-RENT MAY", "RENT MAY"],
      ["UPI-M O COOL BAR-Q693365448@YBL-YESB0YBLUPI-192342317477-TEA", "TEA"],
      [
        "UPI-KAVITHA P-YESPAY.SFLSTERM.FB1J2OGR@YESBANKLTD-YESB0YESUPI-728746666638-CAFETERIA",
        "CAFETERIA",
      ],
      ["UPI-APURVASIGAMANI-Q441555410@YBL-YESB0YBLUPI-861873771914-FAGS", "FAGS"],
      ["UPI-J AMALIYA COOL BAR-Q356602405@YBL-YESB0YBLUPI-551426053310-FAGS", "FAGS"],
    ];
    for (const [narration, note] of cases) {
      assert.equal(extractNote(narration), note, narration);
    }
  });

  it("returns nothing when the narration just ends with its own structure", () => {
    // No note typed: the tail is the reference number, the masked account, the
    // IFSC or the VPA — none of which belong in a note field.
    const cases: readonly string[] = [
      "UPI-M O COOL BAR-Q693365448@YBL-YESB0YBLUPI-192342317477",
      "IMPS-615466074286-BALASUBRAMANIAM-TMBL-XXXXXXXXXXX0859",
      "UPI-APURVASIGAMANI-Q441555410@YBL-192342317477-YESB0YBLUPI",
      "UPI-SWIGGY-SWIGGY@YBL-HDFC0001234-swiggy@ybl",
      "UPI-SWIGGY",
      "IMPS P2P 622157719873#09",
      "",
    ];
    for (const narration of cases) {
      assert.equal(extractNote(narration), null, narration);
    }
  });

  it("keeps a note that merely contains digits", () => {
    // Only long digit runs are reference numbers; "RENT 2024" is a real note.
    assert.equal(
      extractNote("IMPS-616232121393-KRISHNA KUMAR-SBIN-XXXXXXX1893-RENT 2024"),
      "RENT 2024",
    );
  });

  it("rides along on applyHeuristics without disturbing the payee", () => {
    const result = applyHeuristics({
      narration: "UPI-M O COOL BAR-Q693365448@YBL-YESB0YBLUPI-192342317477-TEA",
      type: "expense",
    });
    assert.equal(result.note, "TEA");
    assert.equal(result.payee, "M O Cool Bar");
  });

  it("normalizes month names, digits, ordinals, and punctuation from note keys", () => {
    assert.equal(normalizeNoteKey("RENT MAY"), "RENT");
    assert.equal(normalizeNoteKey("RENT JUN"), "RENT");
    assert.equal(normalizeNoteKey("Rent July"), "RENT");
    assert.equal(normalizeNoteKey("RENT 2"), "RENT");
    assert.equal(normalizeNoteKey("RENT MAY 25"), "RENT");
    assert.equal(normalizeNoteKey("123"), "");
    assert.equal(normalizeNoteKey("--"), "");
    assert.equal(normalizeNoteKey(""), "");
  });

  it("matches the note before narration and gives note matches a confidence boost", () => {
    const result = applyHeuristics({
      narration: "UPI-SWIGGY-ORDER@YBL-HDFC0001234-123456-GROCERIES",
      type: "expense",
    });
    const narrationMatch = applyHeuristics({
      narration: "NEFT CR-SBIN0000123-GROCERY STORE",
      type: "expense",
    });
    assert.equal(result.suggested_category_name, "Groceries");
    assert.equal(result.note_key, "GROCERIES");
    assert.equal(result.matched_on, "note");
    assert.equal(narrationMatch.suggested_category_name, "Groceries");
    assert.ok(result.confidence > narrationMatch.confidence);
  });

  it("categorizes Rent and self transfers, but only income invoices as Freelance", () => {
    const rent = applyHeuristics({
      narration: "IMPS-616232121393-KRISHNA KUMAR-SBIN-XXXXXXX1893-RENT MAY",
      type: "expense",
    });
    const transfer = applyHeuristics({
      narration: "UPI-SELF-OWNACCOUNT@YBL-HDFC0001234-123456-TRANSFER",
      type: "expense",
    });
    const invoiceExpense = applyHeuristics({
      narration: "UPI-INVOICE@YBL-HDFC0001234-123456",
      type: "expense",
    });
    assert.equal(rent.suggested_category_name, "Rent");
    assert.equal(rent.matched_on, "note");
    assert.equal(transfer.suggested_category_name, "Transfer");
    assert.equal(invoiceExpense.suggested_category_name, null);
  });
});

describe("keyword token boundaries", () => {
  const run = (narration: string, type: "income" | "expense" = "expense") =>
    applyHeuristics({ narration, type });

  it("does not read RENT inside PARENTS", () => {
    const r = run("UPI-PARENTS-PARENTS@OKSBI-HDFC0001234-411111111111");
    assert.equal(r.suggested_category_name, null);
    assert.equal(r.matched_on, null);
    assert.equal(r.confidence, 0.4);
  });

  it("does not read RENT inside CURRENT BILL", () => {
    const r = run("UPI-CURRENT BILL-CESC@YBL-HDFC0001234-411111111111");
    assert.equal(r.suggested_category_name, null);
    assert.equal(r.matched_on, null);
    assert.equal(r.confidence, 0.4);
  });

  it("still matches RENT as a whole token in the note", () => {
    const r = run("UPI-RAJU-RAJU@OKSBI-HDFC0001234-411111111111-RENT");
    assert.equal(r.suggested_category_name, "Rent");
  });

  it("still matches HOUSE RENT in an NEFT narration", () => {
    assert.equal(run("NEFT DR-HDFC0001234-LANDLORD-HOUSE RENT").suggested_category_name, "Rent");
  });

  it("honours a keyword written with a trailing space", () => {
    assert.equal(run("ACH D- EMI 123456").suggested_category_name, "EMI");
    assert.equal(run("POS SEMICONDUCTOR").suggested_category_name, null);
  });

  it("keeps a keyword whose own edge is punctuation working", () => {
    // "PARK+" already ends on a boundary, so the character after the "+" is not
    // checked again. "/OLA/" is the same on both sides.
    assert.equal(run("POS 1234 PARK+HYD AIRPORT").suggested_category_name, "Transport");
    assert.equal(run("UPI-DRIVER-/OLA/RIDE-HDFC0001234").suggested_category_name, "Transport");
  });

  it("matches a trimmed OLA as a whole token but not inside a word", () => {
    assert.equal(run("POS 4321 OLA").suggested_category_name, "Transport");
    assert.equal(run("POS 4321 TOLAPUR STORES").suggested_category_name, null);
  });

  it("still matches an income keyword", () => {
    assert.equal(
      run("NEFT CR-SBIN0000123-ACME INDIA PVT LTD-SALARY AUG", "income").suggested_category_name,
      "Salary",
    );
  });
});
