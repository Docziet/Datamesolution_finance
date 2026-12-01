export function makeFormatter(currency = "NGN") {
  let nf;
  try { nf = new Intl.NumberFormat("en-NG", { style: "currency", currency, maximumFractionDigits: 0 }); }
  catch { nf = new Intl.NumberFormat("en-NG", { maximumFractionDigits: 0 }); }
  return (n) => nf.format(Math.round(n || 0));
}
