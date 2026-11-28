export function purchaseEstimate({comparables, costs, margin, marketAdjustment = 0}) {
  if (!Array.isArray(comparables) || comparables.length < 3 ||
      !comparables.every(item => Number.isSafeInteger(item?.price) && item.price > 0 &&
        /^https?:\/\/\S+$/i.test(item.source ?? '') && /^\d{4}-\d{2}-\d{2}$/.test(item.date ?? '') &&
        Number.isFinite(Date.parse(item.date)) && new Date(item.date).toISOString().slice(0,10) === item.date) ||
      new Set(comparables.map(item=>item.source)).size !== comparables.length) {
    throw Error('Registra al menos tres comparables distintos con precio, fuente y fecha.');
  }
  if (![costs,margin].every(value=>Number.isSafeInteger(value)&&value>=0) || !Number.isSafeInteger(marketAdjustment)) {
    throw Error('Revisa los gastos, la utilidad objetivo y el ajuste de mercado.');
  }
  const prices=comparables.map(item=>item.price).sort((a,b)=>a-b);
  const middle=Math.floor(prices.length/2);
  const market=prices.length%2?prices[middle]:Math.round((prices[middle-1]+prices[middle])/2);
  const estimated=market+marketAdjustment-costs-margin;
  if (!Number.isSafeInteger(estimated) || estimated<=0) {
    throw Error('La referencia calculada no es positiva. Revisa comparables y gastos.');
  }
  return {market,estimated};
}
