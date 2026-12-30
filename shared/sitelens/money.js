// An amount as text: "$84", "$12.50", "₹1,200". Without a currency it's only the number.
export function moneyText(v, currency = '') {
  const digits = Math.abs(v) < 100 && Math.round(v * 100) % 100 ? 2 : 0;
  if (!currency) return v.toLocaleString('en-US', { maximumFractionDigits: digits });
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
  } catch { return `${v.toLocaleString('en-US', { maximumFractionDigits: digits })} ${currency}`; }
}

// What a number of your own can be counted in, the first ones first.
export const CURRENCIES = [['USD', 'US dollars'], ['EUR', 'Euros'], ['GBP', 'British pounds'], ['INR', 'Indian rupees'], ['AUD', 'Australian dollars'], ['CAD', 'Canadian dollars'], ['BRL', 'Brazilian reais'], ['CHF', 'Swiss francs'], ['JPY', 'Japanese yen'], ['SGD', 'Singapore dollars']];
