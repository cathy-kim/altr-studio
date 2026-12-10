import type { Plan } from './types.ts';

/** 실행 계획들의 예상 비용 합계(원). 크레딧으로 낼 몫은 따로 센다. 계획 화면과 실행 기록이 같이 쓴다(공개). */
export function planCosts(plans: readonly Plan[]): { krw: number; credits?: number } {
  let totalMilli = 0, creditMilli = 0, hasCredits = false;
  for (const plan of plans) {
    totalMilli += Math.round(plan.estimateTotalKrw * 1000);
    for (const step of plan.steps) {
      if (step.cost === 'credit') {
        hasCredits = true;
        creditMilli += Math.round(step.estimateKrw * 1000);
      }
    }
  }
  return { krw: (totalMilli - creditMilli) / 1000, ...(hasCredits && { credits: creditMilli / 1000 }) };
}
