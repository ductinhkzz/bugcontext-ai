const statusOut = document.getElementById("status-out");
const checkoutBtn = document.querySelector('[data-testid="btn-checkout"]');
const consoleErrBtn = document.querySelector('[data-testid="btn-console-err"]');
const crossOriginLink = document.querySelector('[data-testid="link-cross-origin"]');

const params = new URLSearchParams(window.location.search);
const crossOriginTarget = params.get("crossOrigin");
if (crossOriginLink instanceof HTMLAnchorElement && crossOriginTarget) {
  crossOriginLink.href = crossOriginTarget;
}

if (checkoutBtn) {
  checkoutBtn.addEventListener("click", async () => {
    try {
      const res = await fetch(
        "/api/checkout?access_token=tok_secret_query_999&email=buyer@example.com",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyMSJ9.signature123",
          },
          body: JSON.stringify({
            password: "FixturePassword!99",
            coupon: "SAVE20",
          }),
        },
      );
      if (statusOut) {
        statusOut.textContent = `HTTP ${res.status}`;
      }
    } catch (err) {
      if (statusOut) {
        statusOut.textContent = err instanceof Error ? err.message : String(err);
      }
    }
  });
}

if (consoleErrBtn) {
  let errSeq = 0;
  consoleErrBtn.addEventListener("click", () => {
    errSeq += 1;
    const fakeUuid = `12345678-1234-4123-8123-12345678900${errSeq}`;
    console.error(`Payment gateway timeout for order ${fakeUuid} on attempt ${errSeq}`);
  });
}
