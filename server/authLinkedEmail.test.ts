import { describe, expect, it } from "vitest";
import { describeAuthFailure, linkedUserEmailUpdate } from "./authLinkedEmail";

describe("linkedUserEmailUpdate", () => {
  it("updates when nobody holds the email", () => {
    expect(linkedUserEmailUpdate({ userId: "a", canonicalEmail: "x@y.com", emailOwnerId: null }))
      .toEqual({ email: "x@y.com", clash: false });
  });

  it("updates when the same user already holds it", () => {
    expect(linkedUserEmailUpdate({ userId: "a", canonicalEmail: "x@y.com", emailOwnerId: "a" }))
      .toEqual({ email: "x@y.com", clash: false });
  });

  it("keeps the stored email when another user holds it", () => {
    expect(linkedUserEmailUpdate({ userId: "a", canonicalEmail: "x@y.com", emailOwnerId: "b" }))
      .toEqual({ email: undefined, clash: true });
  });

  it("leaves email alone when the provider sent none", () => {
    expect(linkedUserEmailUpdate({ userId: "a", canonicalEmail: null, emailOwnerId: null }))
      .toEqual({ email: undefined, clash: false });
  });
});

describe("describeAuthFailure", () => {
  it("keeps the database code and constraint but drops query parameters", () => {
    const err = new Error('Failed query: insert into "users" ... params: secret@example.com');
    (err as any).cause = { code: "23505", constraint: "users_email_unique", message: "duplicate key" };
    const out = describeAuthFailure(err);
    expect(out).toMatchObject({ message: "Failed query", dbCode: "23505", dbConstraint: "users_email_unique" });
    expect(JSON.stringify(out)).not.toContain("secret@example.com");
  });

  it("summarises a plain error", () => {
    expect(describeAuthFailure(new Error("invalid_grant"))).toMatchObject({ name: "Error", message: "invalid_grant" });
  });
});
