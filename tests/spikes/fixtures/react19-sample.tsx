import { useState } from "react";
import { createRoot } from "react-dom/client";

function SubmitButton({ disabled }: { readonly disabled: boolean }) {
  return (
    <button id="target-btn" type="button" disabled={disabled}>
      Pay now
    </button>
  );
}

function CheckoutCard({ currency }: { readonly currency: string }) {
  const [isSubmitting] = useState(false);
  return (
    <section data-currency={currency}>
      <SubmitButton disabled={isSubmitting} />
    </section>
  );
}

function AppShell() {
  return (
    <main>
      <CheckoutCard currency="USD" />
    </main>
  );
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(<AppShell />);
}
