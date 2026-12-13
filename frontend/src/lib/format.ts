const RUPEE_INPUT_PATTERN = /^\d+(?:\.\d{1,2})?$/;

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Parses a Rupee string (non-negative, up to 2 decimal places) into integer paise.
 * Returns null if the input is invalid.
 */
export function parseRupeesToPaise(input: string): number | null {
  const trimmed = input.trim();
  if (!RUPEE_INPUT_PATTERN.test(trimmed)) {
    return null;
  }

  const rupees = Number(trimmed);
  if (!Number.isFinite(rupees) || rupees < 0) {
    return null;
  }

  return Math.round(rupees * 100);
}

/**
 * Formats integer paise for display (e.g. 0 -> "Free", 150000 -> "₹1,500.00").
 */
export function formatPaiseToRupees(paise: number): string {
  if (paise === 0) {
    return 'Free';
  }
  return inrFormatter.format(paise / 100);
}

export function formatEventDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
