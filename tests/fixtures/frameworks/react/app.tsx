import { useState } from "react";
import { createRoot } from "react-dom/client";

function CouponApplyButton({
  couponCode,
  secretToken,
}: {
  readonly couponCode: string;
  readonly secretToken: string;
}) {
  return (
    <button
      id="target-btn"
      data-testid="btn-framework-react"
      data-coupon={couponCode}
      data-has-token={secretToken.length > 0 ? "yes" : "no"}
      type="button"
    >
      Apply Coupon
    </button>
  );
}

function CheckoutPanel() {
  const [isSubmitting] = useState(false);
  return (
    <section data-testid="checkout-panel" data-submitting={String(isSubmitting)}>
      <CouponApplyButton couponCode="SAVE20" secretToken="SENTINEL_REACT_SECRET_999" />
    </section>
  );
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(<CheckoutPanel />);
}
