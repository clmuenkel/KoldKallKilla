export function safeWebUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

export function parseGoogleProspectDetails(content: string) {
  const reviews = content.match(/^Google reviews: (\d+); rating: ([^\n]+)/m);
  const rating = reviews ? Number(reviews[2]) : NaN;
  const checked = content.match(/^REAL MONEY GETTERS \| Google Maps via Outscraper \| Checked ([^\n]+)/m)?.[1];
  return {
    reviews: reviews ? Number(reviews[1]) : null,
    rating: Number.isFinite(rating) && rating > 0 && rating <= 5 ? rating : null,
    googleUrl: safeWebUrl(content.match(/^Google listing: ([^\n]+)/m)?.[1]),
    checked: checked && !Number.isNaN(Date.parse(checked)) ? new Date(checked).toLocaleDateString("en-US", { timeZone: "UTC" }) : null,
  };
}
