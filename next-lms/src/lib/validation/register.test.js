import { checkPasswordPolicy, sanitizeRegisterInput, validateRegisterInput } from "./register";

describe("register validation", () => {
  it("sanitizes input values", () => {
    const input = {
      username: "  demo_user  ",
      email: "  USER@EXAMPLE.COM ",
      password: "Pass1234",
      fullName: "  Demo User ",
      phone: " 0812345678 ",
    };

    expect(sanitizeRegisterInput(input)).toEqual({
      username: "demo_user",
      email: "user@example.com",
      password: "Pass1234",
      fullName: "Demo User",
      phone: "0812345678",
    });
  });

  it("accepts valid registration input", () => {
    expect(
      validateRegisterInput({
        username: "demo_user",
        email: "demo@example.com",
        password: "Pass1234",
        fullName: "Demo User",
        phone: "0812345678",
      }),
    ).toEqual({ valid: true, error: "" });
  });

  it("rejects invalid password", () => {
    expect(
      validateRegisterInput({
        username: "demo_user",
        email: "demo@example.com",
        password: "password",
      }),
    ).toEqual({
      valid: false,
      error: "Password must contain both letters and numbers",
      code: "INVALID_PASSWORD",
      field: "password",
      message: "รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข",
    });
  });

  it("makes username optional but still validates one that is sent", () => {
    expect(validateRegisterInput({ email: "demo@example.com", password: "Pass1234" })).toEqual({ valid: true, error: "" });
    expect(validateRegisterInput({ username: "a b", email: "demo@example.com", password: "Pass1234" })).toMatchObject({
      valid: false,
      code: "INVALID_USERNAME",
      field: "username",
    });
  });

  it("every failure is coded, names its field and carries a Thai message", () => {
    const cases = [
      [{ email: "", password: "Pass1234" }, "INVALID_EMAIL", "email"],
      [{ email: "nope", password: "Pass1234" }, "INVALID_EMAIL", "email"],
      [{ email: `${"a".repeat(250)}@b.com`, password: "Pass1234" }, "INVALID_EMAIL", "email"],
      [{ email: "a@b.co", password: "" }, "INVALID_PASSWORD", "password"],
      [{ email: "a@b.co", password: "Ab1" }, "INVALID_PASSWORD", "password"],
      [{ email: "a@b.co", password: "Abcd 1234" }, "INVALID_PASSWORD", "password"],
      [{ email: "a@b.co", password: "Pass1234", fullName: "a" }, "INVALID_FULL_NAME", "fullName"],
      [{ email: "a@b.co", password: "Pass1234", phone: "12ab" }, "INVALID_PHONE", "phone"],
    ];
    for (const [input, code, field] of cases) {
      const result = validateRegisterInput(input);
      expect(result).toMatchObject({ valid: false, code, field });
      expect(result.message).toMatch(/[\u0E00-\u0E7F]/);
    }
  });

  it("checkPasswordPolicy is the shared policy and names the requested field", () => {
    expect(checkPasswordPolicy("Pass1234")).toBeNull();
    expect(checkPasswordPolicy("x".repeat(73) + "1", "newPassword")).toMatchObject({ code: "INVALID_PASSWORD", field: "newPassword" });
  });
});
