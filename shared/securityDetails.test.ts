import { describe, expect, it } from "vitest";
import { findSecurityDetails, withholdSecurityDetails } from "./securityDetails";

const one = (text: string) => findSecurityDetails([{ text }]);
const value = (text: string) => {
  const f = one(text)[0];
  return f ? text.slice(f.textStart, f.textEnd) : null;
};

describe("findSecurityDetails", () => {
  it("flags a PIN read out in figures or words", () => {
    expect(one("My PIN is 4921, I think.")[0]?.kind).toBe("pin_or_code");
    expect(value("My PIN is 4921, I think.")).toBe("4921");
    expect(value("the pin number is four nine two one")).toBe("four nine two one");
  });

  it("flags security and one-time codes", () => {
    expect(one("They texted a one-time code, 553 201")[0]?.kind).toBe("pin_or_code");
    expect(one("the CVV on the back is 381")[0]?.kind).toBe("pin_or_code");
  });

  it("flags sort codes and account numbers", () => {
    expect(value("sort code 20-45-77 and")).toBe("20-45-77");
    expect(one("account number is 41234567")[0]?.kind).toBe("account_number");
  });

  it("flags a card number that passes the checksum, not any long number", () => {
    expect(one("card is 4539 1488 0343 6467 okay")[0]?.kind).toBe("card");
    expect(one("reference 1234 5678 9012 3456")).toHaveLength(0);
  });

  it("flags a password only when it is given", () => {
    expect(one("the password is Bluebell77")[0]?.kind).toBe("password");
    expect(one("I reset my password yesterday")).toHaveLength(0);
  });

  it("flags a National Insurance number", () => {
    expect(one("NI number AB 12 34 56 C")[0]?.kind).toBe("ni_number");
  });

  it("does not flag ordinary numbers, amounts or matter references", () => {
    expect(one("The settlement was 25,000 pounds on 14 March 2026")).toHaveLength(0);
    expect(one("Ref HART_FAM/2024/0391, call me on 07700 900123")).toHaveLength(0);
  });

  it("skips details already redacted", () => {
    const text = "My PIN is 4921.";
    const f = one(text)[0]!;
    expect(findSecurityDetails([{ text }], [{ utteranceIndex: 0, textStart: f.textStart, textEnd: f.textEnd }])).toHaveLength(0);
    expect(findSecurityDetails([{ text }], [{ utteranceIndex: 0 }])).toHaveLength(0);
  });
});

describe("withholdSecurityDetails", () => {
  it("leaves an ordinary attendance note exactly as it was", () => {
    const note = [
      "**ATTENDANCE NOTE**",
      "Date: 12 March 2026. Matter reference: ABC/1234/56. Duration: 45 minutes.",
      "The client confirmed the completion monies of £250,000 would be sent on 14 April 2026.",
      "The client explained she had changed her online banking PIN after the incident and reset her password last week.",
      "The client will call on 020 7946 0958 if anything changes. Account details to be confirmed by phone.",
    ].join("\n");
    const result = withholdSecurityDetails(note);
    expect(result.content).toBe(note);
    expect(result.withheld).toEqual([]);
  });

  it("replaces a sort code and account number with a marker", () => {
    const result = withholdSecurityDetails("The client gave her sort code 20-45-77 and account number 41239876 for the refund.");
    expect(result.content).toBe(
      "The client gave her sort code [sort code not recorded] and account number [account number not recorded] for the refund.",
    );
    expect(result.withheld).toEqual(["sort_code", "account_number"]);
  });

  it("replaces a PIN, a card number and a password", () => {
    const result = withholdSecurityDetails(
      "He read out his PIN 4921, his card 4111 1111 1111 1111 and said the password is Bluebell77.",
    );
    expect(result.content).not.toMatch(/4921|4111|Bluebell77/);
    expect(result.withheld).toEqual(["pin_or_code", "card", "password"]);
  });

  it("handles empty content", () => {
    expect(withholdSecurityDetails("")).toEqual({ content: "", withheld: [] });
  });
});
