import { LEAGUE_MINIMUM } from "../core/types";
import type { capOutlook } from "./capOutlook";

type Outlook = ReturnType<typeof capOutlook>;

// Price a three-season retention scenario, with no assumed new savings.
// Each replacement occupies one of the minimum slots already held.
export function retentionTest(outlook: Outlook) {
  let bank = outlook.projections[0].carryIn;
  const salaries: number[] = [];
  return outlook.projections.slice(0,3).map(r => {
    salaries.push(...r.starters.map(x=>Math.max(LEAGUE_MINIMUM,x.cost)));
    const floor = Math.min(salaries.length,r.vacancies)*LEAGUE_MINIMUM;
    const premium = salaries.reduce((sum,x)=>sum+x,0)-floor;
    const base = r.baseRoom-premium;
    bank = Math.min(bank,r.carryIn);
    const left = base+bank+outlook.credit;
    bank = Math.max(0,bank+Math.min(0,base));
    return {season:r.season,premium,left,base,excess:Math.max(0,salaries.length-r.vacancies)};
  });
}

export function spendingPace(outlook: Outlook) {
  const base = outlook.current.cap-outlook.allCharges-outlook.pending-outlook.fill;
  const draw = Math.min(outlook.current.carryover,Math.max(0,-base));
  return {base,draw};
}
