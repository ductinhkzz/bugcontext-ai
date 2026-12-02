import { describe, expect, test } from "bun:test";
import {
  countRedactionTotal,
  mergeRedactionCounts,
  redactHeaders,
  redactJsonText,
  redactString,
  redactUrl,
} from "@/domain/redact";

function luhnGenerate(prefix15: string): string {
  const digits = prefix15.split("").map((ch) => Number(ch));
  let sum = 0;
  for (let i = digits.length - 1, alt = true; i >= 0; i--, alt = !alt) {
    let d = digits[i] ?? 0;
    if (alt) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  const check = (10 - (sum % 10)) % 10;
  return `${prefix15}${check}`;
}

describe("redactString & corpus (100% recall)", () => {
  const fakeJwt =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
  const fakeAws = "AKIAIOSFODNN7EXAMPLE";
  const fakeGh = "ghp_1234567890abcdef1234567890abcdef1234";
  const fakeStripe = "sk_live_51AbCdEfGhIjKlMnOpQrStUvWxYz";
  const fakeOpenAi = "sk-proj-abcdefghijklmnopqrstuvwxyz123456";
  const fakeAnthropic = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz123456";
  const fakeSlack = "xoxb-123456789012-123456789012-abcdefghijklmnop";
  const fakeGoogle = "AIzaSyDaGmWKa4JsXZ-HjGw7ISLn_3namBGt2a8";
  const fakePem =
    "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAtestkeydata123456\n-----END RSA PRIVATE KEY-----";
  const validCard = luhnGenerate("411111111111111");
  const invalidCard = "4111111111111119";

  test("redacts JWT, Bearer, and Basic tokens", () => {
    const tokens = redactString(`Bearer ${fakeJwt} and Basic dXNlcjpwYXNz`);
    expect(tokens.text).not.toContain(fakeJwt);
    expect(tokens.text).not.toContain("dXNlcjpwYXNz");
    expect(tokens.text).toContain("[REDACTED:jwt]");
    expect(tokens.text).toContain("[REDACTED:basic_auth]");
    expect(tokens.total).toBe(2);

    const headerLine = redactString(`Authorization: Bearer ${fakeJwt}\nCookie: sid=123`);
    expect(headerLine.text).toBe(
      "Authorization: [REDACTED:auth_header]\nCookie: [REDACTED:cookie]",
    );
    expect(headerLine.counts.auth_header).toBe(1);
    expect(headerLine.counts.cookie).toBe(1);
  });

  test("redacts cloud & SaaS API keys (AWS, GitHub, Stripe, OpenAI/Anthropic, Slack, Google, PEM)", () => {
    const input = [
      fakeAws,
      fakeGh,
      fakeStripe,
      fakeOpenAi,
      fakeAnthropic,
      fakeSlack,
      fakeGoogle,
      fakePem,
    ].join(" ");
    const res = redactString(input);

    for (const secret of [
      fakeAws,
      fakeGh,
      fakeStripe,
      fakeOpenAi,
      fakeAnthropic,
      fakeSlack,
      fakeGoogle,
      "MIIEowIBAAKCAQEAtestkeydata123456",
    ]) {
      expect(res.text).not.toContain(secret);
    }

    expect(res.counts.aws_key).toBe(1);
    expect(res.counts.github_token).toBe(1);
    expect(res.counts.stripe_key).toBe(1);
    expect(res.counts.ai_api_key).toBe(2);
    expect(res.counts.slack_token).toBe(1);
    expect(res.counts.google_api_key).toBe(1);
    expect(res.counts.private_key).toBe(1);
  });

  test("redacts Luhn-valid cards and ignores non-Luhn numbers and UUID substrings", () => {
    const res = redactString(`card=${validCard} ref=${invalidCard}`);
    expect(res.text).not.toContain(validCard);
    expect(res.text).toContain("[REDACTED:card_number]");
    expect(res.text).toContain(invalidCard);
    expect(res.counts.card_number).toBe(1);

    const formatted = `card=${validCard.slice(0, 4)}-${validCard.slice(4, 8)}-${validCard.slice(8, 12)}-${validCard.slice(12)} space=${validCard.slice(0, 4)} ${validCard.slice(4, 8)} ${validCard.slice(8, 12)} ${validCard.slice(12)}`;
    const fmtRes = redactString(formatted);
    expect(fmtRes.text).toBe("card=[REDACTED:card_number] space=[REDACTED:card_number]");
    expect(fmtRes.counts.card_number).toBe(2);

    const uuidMsg =
      "Payment gateway timeout for order 12345678-1234-4123-8123-123456789002 on attempt 2";
    const uuidRes = redactString(uuidMsg);
    expect(uuidRes.text).toBe(uuidMsg);
    expect(uuidRes.counts.card_number).toBeUndefined();
    expect(uuidRes.total).toBe(0);
  });

  test("masks emails when maskEmails=true and preserves when false", () => {
    const masked = redactString("User john.doe@example.com failed", { maskEmails: true });
    expect(masked.text).toBe("User j***@e***.com failed");
    expect(masked.counts.email).toBe(1);

    const unmasked = redactString("User john.doe@example.com failed", { maskEmails: false });
    expect(unmasked.text).toBe("User john.doe@example.com failed");
    expect(unmasked.counts.email).toBeUndefined();
  });

  test("redacts sensitive headers cleanly", () => {
    const res = redactHeaders({
      Authorization: `Bearer ${fakeJwt}`,
      Cookie: "session=abc123",
      "Set-Cookie": "sid=xyz; HttpOnly",
      "X-API-Key": "supersecret",
      "X-Request-Id": "req-42",
    });

    expect(res.headers.Authorization).toBe("[REDACTED:auth_header]");
    expect(res.headers.Cookie).toBe("[REDACTED:cookie]");
    expect(res.headers["Set-Cookie"]).toBe("[REDACTED:cookie]");
    expect(res.headers["X-API-Key"]).toBe("[REDACTED:auth_header]");
    expect(res.headers["X-Request-Id"]).toBe("req-42");
    expect(res.counts.auth_header).toBe(2);
    expect(res.counts.cookie).toBe(2);
  });

  test("redacts URL query parameters and handles malformed URLs safely", () => {
    const clean = redactUrl(
      "https://app.example.com/callback?access_token=abc&code=999&tab=billing&email=alice@acme.io",
      { maskEmails: true },
    );
    expect(clean.url).toContain("access_token=%5BREDACTED%3Asecret_field%5D");
    expect(clean.url).toContain("code=%5BREDACTED%3Asecret_field%5D");
    expect(clean.url).toContain("tab=billing");
    expect(clean.url).not.toContain("alice@acme.io");

    const malformed = redactUrl("not a valid://url?api_key=secret123&page=2");
    expect(malformed.url).not.toContain("secret123");
    expect(malformed.url).toContain("[REDACTED:secret_field]");
    expect(malformed.url).toContain("page=2");
  });

  test("redacts nested JSON secret keys and handles truncated JSON gracefully", () => {
    const json = JSON.stringify({
      user: {
        password: "my-password",
        client_secret: "sec-123",
        otp: "482910",
        ssn: "123-45-6789",
        displayName: "Jane",
      },
      statusCode: 500,
    });
    const res = redactJsonText(json);
    expect(res.text).not.toContain("my-password");
    expect(res.text).not.toContain("sec-123");
    expect(res.text).not.toContain("482910");
    expect(res.text).not.toContain("123-45-6789");
    expect(res.text).toContain("Jane");
    expect(res.text).toContain("500");
    expect(res.counts.secret_field).toBe(4);

    const truncated = '{"password":"leaked-pass","msg":"ok';
    const truncRes = redactJsonText(truncated);
    expect(truncRes.text).not.toContain("leaked-pass");
    expect(truncRes.text).toContain("[REDACTED:secret_field]");
  });

  test("mergeRedactionCounts and countRedactionTotal aggregate counts", () => {
    const merged = mergeRedactionCounts({ jwt: 1, email: 2 }, { jwt: 3, cookie: 1 });
    expect(merged).toEqual({ jwt: 4, email: 2, cookie: 1 });
    expect(countRedactionTotal(merged)).toBe(7);
  });
});
