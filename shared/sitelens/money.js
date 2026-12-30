// An amount as text: "$84", "$12.50", "₹1,200". Without a currency it's only the number.
export function moneyText(v, currency = '') {
  const digits = Math.abs(v) < 100 && Math.round(v * 100) % 100 ? 2 : 0;
  if (!currency) return v.toLocaleString('en-US', { maximumFractionDigits: digits });
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
  } catch { return `${v.toLocaleString('en-US', { maximumFractionDigits: digits })} ${currency}`; }
}

// An amount as coins: one each, or one for every 10, 100… past 40 of them. null for nothing, or less than one coin.
export function coins(v, currency) {
  if (!(v >= 1)) return null;
  let each = 1;
  while (v / each > 40) each *= 10;
  const n = Math.round(v / each);
  const one = moneyText(each, currency);
  // A coin has a dollar sign on it only when it is a dollar.
  return { art: { kind: 'thing', thing: 'coin', n, fill: 0, dark: false, ...(one.includes('$') ? {} : { plain: true }) }, say: `Each coin is ${each > 1 ? 'about ' : ''}${one}.` };
}

// What a number of your own can be counted in, the first ones first.
export const CURRENCIES = [['USD', 'US dollars'], ['EUR', 'Euros'], ['GBP', 'British pounds'], ['INR', 'Indian rupees'], ['AUD', 'Australian dollars'], ['CAD', 'Canadian dollars'], ['BRL', 'Brazilian reais'], ['CHF', 'Swiss francs'], ['JPY', 'Japanese yen'], ['SGD', 'Singapore dollars']];
