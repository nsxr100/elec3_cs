const round=value=>Math.round(Number(value)*100)/100;
export function listingMoveIn(home){
  return {advance_amount:round(home.advance_amount??Number(home.price||0)*Number(home.advance_months||0)),deposit_amount:round(home.deposit_amount??Number(home.price||0)*Number(home.deposit_months||0))};
}
